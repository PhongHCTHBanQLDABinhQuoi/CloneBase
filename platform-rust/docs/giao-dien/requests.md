# Giao diện `requests` — Đề xuất – Tờ trình : đối chiếu cũ ↔ `/ui` ↔ API

> Tệp cũ: public/js/modules/requests.js (2168 dòng) · Tệp mới: platform-rust/web/src/views/RequestsView.vue (517 dòng) · Ngày lập: 24/12/2026

## 1. Tóm tắt
- Số chức năng (dòng bảng mục 2): 92 · `/ui` đã Có: 11 · Một phần: 16 · Thiếu: 65  → mức phủ ≈ 21% (Có = 1, Một phần = 0,5)
- **Biểu mẫu lập đề xuất chỉ dựng được 5 kiểu trường** (chữ, đoạn văn, số, ngày, danh sách chọn). Các kiểu còn lại — số tiền kèm bằng chữ, **bảng nhiều dòng**, công thức, văn bản định dạng, chọn người, ô đánh dấu, tệp, lấy từ bảng dữ liệu — rơi về ô chữ thường hoặc không dùng được. Không có Khẩn, người theo dõi, **tệp đính kèm**, không chọn được người duyệt cho bước "người đề xuất tự chọn" (loại nào có bước bắt buộc kiểu này thì **không gửi được**), không có **xem trước luồng duyệt**.
- **Chi tiết đề xuất chỉ là ngăn kéo tóm tắt**: dữ liệu hiển thị dạng chuỗi thô (bảng thành `[object Object]`, người thành mã số), không có ý kiến từng người duyệt, không bình luận, không tệp, không lịch sử, không in.
- **Người duyệt thiếu công cụ**: bấm Duyệt không nhập được ý kiến và không điền được "trường dành cho người duyệt"; không chuyển tiếp, không bổ sung người duyệt, không giao bước, không **duyệt hàng loạt**, không ký và chấp thuận; không có tab Quá hạn / Tôi đã xử lý / Đã đánh dấu / Phòng tôi.
- **Hoàn toàn chưa có 3 màn**: Quản lý loại đề xuất (thiết kế biểu mẫu + luồng duyệt + mẫu in Word + nhãn + thay người duyệt), Thống kê (kể cả SLA), và mọi chức năng xuất Excel.
- Bộ lọc gần như không có: thiếu lọc theo danh mục, loại, khoảng ngày, nhãn, khẩn; tìm kiếm và lọc trạng thái làm phía trình duyệt trên dữ liệu đã tải.
- Điểm tốt: toàn bộ 47 tuyến `/api/requests/*` mà giao diện cũ dùng **đều đã có trong Rust** (không tuyến nào phải nhờ Node) — chỉ thiếu giao diện.

## 2. Bảng chức năng (theo giao diện cũ)

### A. Danh sách đề xuất (`/requests`)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 1 | Đầu trang | Tiêu đề, mô tả; nút **Thống kê**, **Loại đề xuất**, **Tạo đề xuất** | — | **Một phần** (chỉ có Tạo đề xuất + Tải lại) | Hai nút kia dẫn sang màn chưa có. |
| 2 | Tab | **Cần tôi duyệt** kèm số đếm | GET /api/requests?scope=todo · GET /api/requests/counts | **Có** | `counts` trả `todo, mine, follow, dept, overdue, starred, draft`. Gồm cả phiếu được ủy quyền duyệt thay. |
| 3 | Tab | **Quá hạn** kèm số đếm | GET /api/requests?scope=overdue | **Thiếu** | |
| 4 | Tab | **Tôi tạo** kèm số đếm | GET /api/requests?scope=mine | **Có** | |
| 5 | Tab | **Tôi theo dõi** kèm số đếm | GET /api/requests?scope=follow | **Có** | |
| 6 | Tab | **Tôi đã xử lý** | GET /api/requests?scope=done | **Thiếu** | |
| 7 | Tab | **Đã đánh dấu** (sao) kèm số đếm | GET /api/requests?scope=starred | **Thiếu** | |
| 8 | Tab | **Đã lưu nháp** kèm số đếm | GET /api/requests?scope=draft | **Có** | |
| 9 | Tab | **Phòng tôi** — chỉ hiện với người quản lý phòng | GET /api/requests?scope=dept | **Thiếu** | Hiện khi người dùng có phòng quản lý (thông tin phiên: danh sách phòng đang quản lý). |
| 10 | Tab | **Tất cả** — chỉ hiện với người được xem toàn bộ | GET /api/requests?scope=all | **Một phần** (hiện cho mọi người và gọi không kèm `scope`) | Hiện theo `meta.canViewAll` (GET /api/requests/meta). Không có quyền mà gọi `scope=all` → 403. |
| 11 | Tab | Tự mở tab "Cần tôi duyệt" khi có phiếu chờ, ngược lại mở "Tôi tạo" | GET /api/requests/counts | **Thiếu** | |
| 12 | Bộ lọc | Tìm theo mã, số bộ đếm, tiêu đề, nội dung | GET /api/requests?q= | **Một phần** (lọc phía trình duyệt theo mã/tiêu đề/người lập) | |
| 13 | Bộ lọc | Lọc theo **danh mục** (nhóm loại đề xuất) | GET /api/requests?category= | **Thiếu** | Danh mục = `group_name` của loại; loại không có nhóm xếp vào "Khác". Đổi danh mục thì bỏ lọc loại không thuộc danh mục đó. |
| 14 | Bộ lọc | Lọc theo **loại đề xuất** (gom theo danh mục) | GET /api/requests?type_id= · GET /api/requests/types | **Thiếu** | |
| 15 | Bộ lọc | Lọc **trạng thái**: Đang xử lý (`open` = nháp, chờ, trả lại) + 7 trạng thái | GET /api/requests?status= | **Một phần** (phía trình duyệt, chỉ 4 trạng thái) | `draft` Nháp · `pending` Chờ duyệt · `approved` Đã duyệt · `rejected` Từ chối · `returned` Trả lại bổ sung · `cancelled` Đã hủy · `invalidated` Đã vô hiệu. |
| 16 | Bộ lọc | Lọc khoảng ngày Từ – Đến | GET /api/requests?from=&to= | **Thiếu** | So theo ngày gửi (chưa gửi thì ngày lập). |
| 17 | Bộ lọc | Lọc theo **nhãn** | GET /api/requests?label_id= · GET /api/requests/labels | **Thiếu** | Chỉ hiện ô lọc khi có nhãn. |
| 18 | Bộ lọc | Ô "Chỉ đề xuất khẩn" | GET /api/requests?urgent=1 | **Thiếu** | |
| 19 | Bảng | Mỗi dòng: sao · cờ khẩn + tiêu đề · mã, số bộ đếm, loại, số bình luận · dòng "Duyệt thay <tên> (ủy quyền)" · các nhãn màu · người đề xuất + phòng · **bước hiện tại n/m + ảnh người đang duyệt + hạn xử lý / quá hạn từ** · ngày gửi + "chờ từ …" · trạng thái + huy hiệu Quá hạn | GET /api/requests | **Một phần** (tiêu đề, mã, loại, người lập, ngày lập, trạng thái) | Trường: `urgent`, `code`, `counter_label`, `type_name`, `comment_count`, `on_behalf_ids[]`, `label_ids[]`, `requester_id`, `department_name`, `step_no`, `step_total`, `step_name`, `current_approver_ids[]`, `step_due_at`, `overdue`, `submitted_at`, `step_activated_at`, `status`, `starred`, `can_act`. |
| 20 | Bảng | Bật/tắt **đánh dấu sao** ngay trên dòng | POST /api/requests/{id}/star `{ starred }` | **Thiếu** | Ở tab Đã đánh dấu, bỏ sao thì gỡ dòng. |
| 21 | Bảng | **Duyệt hàng loạt**: ô chọn từng dòng + chọn tất cả, nhập một ý kiến chung, xem bảng kết quả từng phiếu (đạt / không thực hiện + lý do, "thay mặt …") | POST /api/requests/bulk-approve `{ ids, note }` | **Thiếu** | Chỉ ở tab Cần tôi duyệt / Quá hạn và chỉ dòng có `can_act`. Trả `{ approved, failed, results[{ id, code, title, ok, final, on_behalf_name, error }] }`. |
| 22 | Xuất | **Xuất Excel** danh sách đang lọc | GET /api/requests?format=xlsx&…(bộ lọc) | **Thiếu** | Máy chủ trả tệp CSV cho cả `csv` lẫn `xlsx` (giữ như bản cũ). |
| 23 | Xuất | **Excel theo nhóm** — mỗi trạng thái một trang tính | GET /api/requests/export-group?scope=&category=&from=&to=&label_id= | **Thiếu** | Tệp `.xlsx` thật. |
| 24 | Trạng thái rỗng | Thông điệp rỗng riêng theo tab | — | **Có** | |
| 25 | Điều hướng | Tab + bộ lọc nằm trên địa chỉ; `?new=1&type=<id>` mở sẵn form lập (các phân hệ khác và thông báo dẫn vào `/requests/{id}`) | — | **Thiếu** | Cần tuyến con `/requests/:id`, `/requests/types`, `/requests/types/:id`, `/requests/report`. |

### B. Lập / sửa đề xuất

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 26 | Chọn loại | Hộp thoại chọn loại: thẻ gom theo danh mục, ô tìm, mô tả, chuỗi bước duyệt tóm tắt, dấu "có bộ đếm"; **chỉ hiện loại người dùng được phép dùng** | GET /api/requests/types?usable=1 | **Một phần** (ô chọn phẳng, không lọc `usable`) | Loại có phạm vi sử dụng giới hạn theo người/phòng/vai trò. |
| 27 | Form | **Tiêu đề** (mặc định "<Tên loại> – <tên người lập>", ≤500 ký tự) và ô **Khẩn** | POST /api/requests `{ title, urgent }` | **Một phần** (có tiêu đề, không có Khẩn, không mặc định) | |
| 28 | Form – trường | Kiểu cơ bản: chữ ngắn, đoạn văn, số, ngày, danh sách chọn | (thuộc `data`) | **Có** | Định nghĩa trường: `type.fields[] = { key, label, type, required, help, options, … }`. Giá trị gửi trong `data[key]`. |
| 29 | Form – trường | Ngày giờ, ô đánh dấu, chọn một người, chọn nhiều người | (thuộc `data`) | **Thiếu** | Người: gửi mã người dùng (số / mảng số). Danh bạ: GET /api/directory/users (Node proxy). |
| 30 | Form – trường | **Số tiền**: tự chấm phân cách nghìn khi rời ô, hiện **số tiền bằng chữ** ngay dưới | (thuộc `data`) | **Thiếu** | Gửi số nguyên đồng. Cần hàm đọc số thành chữ tiếng Việt. |
| 31 | Form – trường | **Bảng nhiều dòng**: thêm/xóa dòng, cột theo kiểu (chữ/số/tiền/ngày/chọn), dòng **Tổng**, **nhập từ Excel/CSV** (thêm cuối hoặc thay toàn bộ) | POST /api/requests/table-parse `{ name, data(base64), columns }` | **Thiếu** | `field.columns[] = { key, label, type, required, total, options }`, `field.max_rows` (mặc định 200). Tệp ≤ 3 MB. Trả `{ rows[], warnings[] }`. Giá trị: mảng đối tượng theo `key` cột. |
| 32 | Form – trường | **Công thức** tự tính, cập nhật ngay khi gõ (số hoặc số tiền) | (máy chủ tính lại khi lưu) | **Thiếu** | `field.formula`, `field.format` (`number`/`money`). Cú pháp: + − × ÷ ( ), tham chiếu mã trường và `bảng.cột`, hàm ROUND, MIN, MAX, SUM, AVG, ABS, CEIL, FLOOR, COUNT, IF. Không gửi giá trị công thức lên. |
| 33 | Form – trường | **Văn bản có định dạng** (đậm, nghiêng, gạch chân, danh sách) | (thuộc `data`) | **Thiếu** | Gửi HTML đã làm sạch; dán vào chỉ lấy chữ thuần. |
| 34 | Form – trường | **Từ bảng dữ liệu**: ô tìm-chọn một bản ghi của bảng nguồn | GET /api/requests/table-options?table_id=&q= | **Thiếu** | Giá trị `{ id, label }`. `field.table_id`, `field.table_name`. |
| 35 | Form – trường | **Nhiều tệp** (trường kiểu tệp trong biểu mẫu) | POST /api/files (Node proxy) | **Thiếu** | Giá trị là mảng mã tệp; tên tệp tra trong `files_meta` của phiếu. |
| 36 | Form – trường | Tiêu đề nhóm (chia mục), dòng hướng dẫn nhập, dấu bắt buộc, báo lỗi từng trường | — | **Thiếu** | Kiểu `title` chỉ để chia nhóm. Trường có `approver_step` **không** hiện cho người lập. |
| 37 | Form | **Chọn người duyệt** cho các bước "người đề xuất tự chọn": 1 hoặc nhiều người, trong danh sách cho trước hoặc toàn bộ nhân sự, bắt buộc/tùy chọn | POST /api/requests `{ approver_choices: { <khóa bước>: [mã người] } }` | **Thiếu** | Bước có `approver_type === 'flexible'`; dùng `key`, `max`, `required`, `candidates_all`, `candidates[]`, `mode`. Không cho chọn chính người lập. Ẩn ô khi xem trước luồng báo bước bị bỏ theo điều kiện. |
| 38 | Form | Đặt lại **SLA (giờ)** từng bước khi loại cho phép | POST /api/requests `{ sla_overrides: { <khóa bước>: giờ } }` | **Thiếu** | Chỉ khi `type.sla_editable`. 0–2000 giờ làm việc. |
| 39 | Form | Chọn **người theo dõi** (mặc định theo loại) | POST /api/requests `{ followers[] }` | **Thiếu** | Mặc định `type.default_followers`. |
| 40 | Form | **Tài liệu đính kèm** (nhãn theo loại; có loại bắt buộc khi gửi) | POST /api/files (Node proxy) → `{ file_ids[] }` | **Thiếu** | `type.attach_label`, `type.attach_required`. |
| 41 | Form | **Luồng phê duyệt dự kiến** cập nhật theo dữ liệu đang nhập: tên bước, người duyệt, chế độ, SLA, điều kiện, bước bị bỏ (gạch ngang + lý do), bước thiếu người duyệt (đỏ) | POST /api/requests/flow-preview `{ type_id, request_id?, data, approver_choices, sla_overrides }` | **Thiếu** | Trả mảng bước: `name, key, status, skip_reason, missing, note, approvers[], approver_names[], mode, sla_hours, condition_text, cond_skipped`. Có bước `missing` thì chặn gửi. Gọi có trễ (~400 ms). |
| 42 | Form | **Lưu nháp** hoặc **Gửi duyệt** (hỏi xác nhận); báo mã phiếu + số bộ đếm; báo "được duyệt tự động" khi không có bước nào áp dụng | POST /api/requests `{ …, type_id, submit }` → `{ id, code, counter_label, status }` | **Một phần** (có hai nút; gửi bằng hai lời gọi rời, không xác nhận, không báo mã) | Gửi `submit: true` ngay trong một lời gọi. Xong thì chuyển tới chi tiết phiếu. |
| 43 | Form | **Sửa** đề xuất nháp / bị trả lại: hiện yêu cầu bổ sung ở đầu form, bổ sung tệp, nút **Gửi lại** (duyệt lại từ bước đầu) | PUT /api/requests/{id} · GET /api/requests/types/{tid} | **Một phần** (sửa được tiêu đề và trường cơ bản) | Chỉ khi `perm.edit`. `decided_note` là nội dung yêu cầu bổ sung. |
| 44 | Form | **Tạo đề xuất tương tự** (sao dữ liệu, bỏ tệp và trường của người duyệt) | GET /api/requests/types/{tid} → POST /api/requests | **Thiếu** | Loại đã ngừng (`is_active` = 0) thì báo không tạo được. |

### C. Chi tiết đề xuất (`/requests/:id`)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 45 | Chi tiết | Trang riêng: cờ khẩn + tiêu đề, mã, số bộ đếm, loại, trạng thái, huy hiệu Quá hạn, "lập cách đây …" | GET /api/requests/{id} | **Một phần** (ngăn kéo; không có địa chỉ riêng) | 403/404 khi không có quyền xem — hiện màn báo lỗi rõ ràng, không rơi về dữ liệu dòng. |
| 46 | Chi tiết | **Dải thông báo** theo tình huống: bị trả lại (+ hướng dẫn sửa rồi Gửi lại) · bị từ chối · đã duyệt lúc … · đã hủy · đã vô hiệu (ai, lúc nào, lý do) · **đang chờ bạn duyệt** · **bạn được ủy quyền duyệt thay <tên>** · bước hiện tại **quá hạn** | GET /api/requests/{id} | **Một phần** (chỉ hiện dòng "Ý kiến xử lý") | `status`, `decided_note`, `decided_at`, `invalidated_by_name`, `invalidated_at`, `invalidate_reason`, `perm.approve`, `perm.on_behalf_name`, `overdue`, bước hiện tại (`current_step_id`) có `due_at`, `sla_hours`. |
| 47 | Chi tiết | **Thanh tiến trình** các bước của vòng hiện tại | GET /api/requests/{id} | **Thiếu** | Lọc `steps[].round === round`. |
| 48 | Chi tiết | **Nội dung đề xuất** theo biểu mẫu, định dạng đúng kiểu: tiền + bằng chữ, bảng có dòng tổng, người (ảnh + tên), tệp (liên kết tải), văn bản định dạng, ngày; tiêu đề nhóm; ô "Bảo mật — bạn không được xem"; huy hiệu "người duyệt" | GET /api/requests/{id} | **Một phần** (in giá trị dạng chuỗi thô) | `fields[]`, `data{}`, `files_meta{}`. Tải tệp: GET /api/files/{id} (Node proxy). |
| 49 | Chi tiết | **Luồng phê duyệt**: mỗi bước có số, tên, trạng thái, chế độ (tuần tự/song song/một người bất kỳ), điều kiện, SLA + hạn, "chờ từ…", Quá hạn / Duyệt trễ hạn, lý do bỏ qua; **mỗi người duyệt** có ảnh, tên, kết quả, ý kiến, thời điểm, ghi chú "được … chuyển tiếp / bổ sung / thay …", "… xử lý thay (ủy quyền)"; mục gập **các vòng duyệt trước** | GET /api/requests/{id} | **Một phần** (tên bước, trạng thái, tên người) | `steps[]`: `step_no, name, status, round, mode, condition_text, sla_hours, due_at, activated_at, overdue, overdue_at, skip_reason, approvers[]`. `approvers[]`: `user_id, user_name, status, note, acted_at, kind (auto/forwarded/added), added_by_name, replaced_from_name, acted_by, acted_by_name`. Trạng thái người duyệt: `pending, queued, approved, rejected, returned, forwarded, skipped`. `/ui` đang trộn mọi vòng vào một danh sách. |
| 50 | Chi tiết | **Khối thông tin**: mã, bộ đếm, loại, người đề xuất, phòng, ngày lập, ngày gửi, kết thúc, mức độ, nhãn, người theo dõi | GET /api/requests/{id} | **Một phần** (loại, người đề xuất, ngày) | `counter_enabled`, `labels[]`, `followers[]`. |
| 51 | Xử lý | **Duyệt** kèm ý kiến và **điền các trường dành cho người duyệt** ở bước này; thông báo kết quả khác nhau (đã phê duyệt xong / chuyển bước / chuyển người kế trong bước / chờ người cùng bước) | POST /api/requests/{id}/approve `{ note, data }` → `{ final, stepDone, nextApprover }` | **Một phần** (duyệt một chạm, không ý kiến, không trường người duyệt) | Trường cần điền: `fields` có `key` nằm trong `approver_fields[]`. Hiện theo `perm.approve`. |
| 52 | Xử lý | **Trả lại** để bổ sung (bắt buộc nội dung) | POST /api/requests/{id}/return `{ note }` | **Có** | |
| 53 | Xử lý | **Từ chối** (bắt buộc lý do) | POST /api/requests/{id}/reject `{ note }` | **Có** | |
| 54 | Xử lý | **Gửi duyệt / Gửi lại** từ trang chi tiết (hỏi xác nhận) | POST /api/requests/{id}/submit → `{ status, code, counter_label }` | **Có** | Theo `perm.submit`. |
| 55 | Xử lý | **Hủy đề xuất** (lý do không bắt buộc) | POST /api/requests/{id}/cancel `{ reason }` | **Có** | Theo `perm.cancel`. |
| 56 | Xử lý | **Xóa đề xuất nháp** | DELETE /api/requests/{id} | **Có** | Theo `perm.remove` (`/ui` đang suy từ `perm.edit` + trạng thái). |
| 57 | Xử lý | **Đánh dấu sao** | POST /api/requests/{id}/star | **Thiếu** | |
| 58 | Xử lý | **Chuyển tiếp** cho người khác duyệt thay mình ở bước này | POST /api/requests/{id}/forward `{ user_id, note }` | **Thiếu** | Theo `perm.approve`. Không chọn người lập, không chọn chính mình. |
| 59 | Xử lý | **Bổ sung người duyệt** cùng bước | POST /api/requests/{id}/add-approvers `{ user_ids[], note }` | **Thiếu** | Theo `perm.approve`. |
| 60 | Xử lý | **Giao hẳn bước** cho một người khác | POST /api/requests/{id}/transfer-step `{ user_id, note }` | **Thiếu** | Theo `perm.transfer_step`. |
| 61 | Xử lý | Sửa danh sách **người theo dõi** | PUT /api/requests/{id}/followers `{ user_ids[] }` | **Một phần** (chỉ tự bật/tắt theo dõi cho mình) | Sửa danh sách: theo `perm.followers`. Tự theo dõi: POST / DELETE /api/requests/{id}/follow, trạng thái ở `perm.following`. |
| 62 | Xử lý | **Gắn nhãn** (nhãn của nhóm loại + nhãn dùng chung) | GET /api/requests/labels?group= · PUT /api/requests/{id}/labels `{ label_ids[] }` | **Thiếu** | Theo `perm.labels`. |
| 63 | Trao đổi | **Bình luận** trong phiếu (mở sau khi gửi) | /api/comments (Node proxy), thực thể `request` | **Thiếu** | Phiếu nháp: hiện dòng "Trao đổi được mở sau khi gửi". |
| 64 | Tệp | Khối **tệp đính kèm**: xem, tải về, tải thêm | /api/files?entity=request&entity_id= (Node proxy) | **Thiếu** | Cho tải lên theo `perm.attach`. Tệp đã khóa không xóa được. |
| 65 | Liên kết | Khối **Liên kết**: danh sách liên kết tới đề xuất / công việc / phiếu quy trình (cả chiều ngược), thêm bằng hộp tìm-chọn + ghi chú, bỏ liên kết | GET /api/requests/link-search?type=&q= · POST /api/requests/{id}/links `{ target_type, target_id, note }` · DELETE /api/requests/{id}/links/{lid} | **Thiếu** | Theo `perm.link`. `links[]`: `target{ type, code, title, link, hidden }, dir, note, created_by, created_by_name, created_at`. Mục không được xem hiện mờ, không có liên kết. |
| 66 | Ký điện tử | Khối **Ký điện tử**: hồ sơ ký đã tạo (mã, trạng thái, người ký), danh sách tệp với **Khóa / Mở khóa**, nút **Trình ký** cho tệp PDF đã khóa (tiêu đề, người ký, thứ tự, hạn, người theo dõi) | POST /api/requests/{id}/files/{fid}/lock `{ locked }` · POST /api/requests/{id}/esign | **Thiếu** | Hiện khi `perm.esign` hoặc đã có `esign_docs[]`. Khóa theo `perm.lock_files`. `locked_files[]`. |
| 67 | Ký điện tử | **Ký và chấp thuận**: người duyệt đang đến lượt ký hồ sơ và duyệt bước trong một thao tác (nhập mật khẩu xác thực) | POST /api/requests/{id}/sign-approve `{ esign_doc_id, password, note, data }` | **Thiếu** | Hiện khi hồ sơ ký có `my_turn` và `perm.approve`. Ô mật khẩu do **người dùng tự gõ**. |
| 68 | Công việc | Khối **Công việc thực hiện đề xuất**: danh sách + **Tạo công việc** (tên, người chủ trì, hạn, phối hợp, nội dung) | POST /api/requests/{id}/tasks | **Thiếu** | Theo `perm.task` (chỉ khi đã duyệt). `tasks[]`: `id, title, assignee_id, assignee_name, due_date, status, hidden`. |
| 69 | Lịch sử | **Lịch sử xử lý** dạng dòng thời gian | GET /api/requests/{id} → `history[]` | **Thiếu** | |
| 70 | In | **In phiếu đề xuất** (bản in có quốc hiệu, nội dung, bảng ý kiến phê duyệt, chỗ ký) | — (in từ trình duyệt) | **Thiếu** | Theo `perm.print` và trạng thái khác nháp. Tên người duyệt thay ghi "B (thay mặt A)". |
| 71 | In | **In theo mẫu Word** của loại (chọn mẫu → tải tệp) | GET /api/requests/{id}/print/{pid} | **Thiếu** | Danh sách mẫu ở `print_templates[]`. |
| 72 | Khác | **Chuyển sang loại khác**: chọn loại đích → màn ghép trường (có gợi ý) → chuyển tại chỗ (nháp/trả lại) hoặc tạo nháp mới có liên kết | GET /api/requests/{id}/convert-preview?type_id= · POST /api/requests/{id}/convert `{ type_id, title, mapping }` | **Thiếu** | Theo `perm.convert`. Xem trước trả `{ mode, target{ id, name, fields }, source_fields[], mapping{} }`. |
| 73 | Khác | **Vô hiệu hóa** đề xuất đã duyệt (bắt buộc lý do) | POST /api/requests/{id}/invalidate `{ reason }` | **Thiếu** | Theo `perm.invalidate`. |
| 74 | Khác | Sao chép liên kết tới phiếu | — | **Thiếu** | |

### D. Quản lý loại đề xuất (`/requests/types`, `/requests/types/:id`)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 75 | Danh sách loại | Bảng loại gom theo danh mục: tên, mô tả, phạm vi sử dụng, bộ đếm, số trường (bắt buộc), yêu cầu tệp, **tóm tắt luồng duyệt từng bước**, số phiếu đã gửi, trạng thái | GET /api/requests/types?all=1 | **Thiếu** | Người không có `meta.canManageTypes` vẫn xem được danh sách (không có nút sửa). Trường: `restricted, scope_text, can_use, counter_enabled, counter_pattern, counter_value, request_count, is_active, steps[]`. |
| 76 | Sửa loại | **Thông tin chung**: tên, danh mục (gợi ý từ danh mục đã có), mô tả, người theo dõi mặc định, đang sử dụng | POST /api/requests/types · PUT /api/requests/types/{tid} | **Thiếu** | Không có quyền → màn "không có quyền quản lý loại đề xuất". |
| 77 | Sửa loại | **Bộ đếm số phiếu**: bật/tắt, mẫu số (`{counter}`, `{day}`, `{month}`, `{year}`), số bắt đầu | (thuộc thân loại) | **Thiếu** | Mẫu phải chứa `{counter}`. Mặc định `meta.counterDefault`. |
| 78 | Sửa loại | Nhãn mục tệp đính kèm + bắt buộc; cho người lập đặt lại SLA; chỉ cho in sau khi duyệt | (thuộc thân loại: `attach_label, attach_required, sla_editable, print_approved_only`) | **Thiếu** | |
| 79 | Sửa loại | **Phạm vi sử dụng**: giới hạn theo người, phòng/tổ, vai trò | (thuộc thân loại: `allow_users[], allow_depts[], allow_roles[]`) | **Thiếu** | Để trống cả ba = mọi người. |
| 80 | Sửa loại | **Trình thiết kế biểu mẫu**: thêm/xóa/sắp xếp trường, 16 kiểu, bắt buộc, mã trường tự sinh từ tên, hướng dẫn nhập, lựa chọn, cột bảng (kiểu, cộng tổng, bắt buộc), công thức (báo lỗi cú pháp ngay), bảng dữ liệu nguồn, **"người nhập" = người đề xuất hoặc người duyệt ở bước X** | (thuộc thân loại: `fields[]`) | **Thiếu** | Kiểu trường: `meta.fieldTypes`; kiểu cột: `meta.colTypes`; bảng nguồn: `meta.tables`. Mã trường: chữ thường không dấu, số, gạch dưới, không trùng. |
| 81 | Sửa loại | **Xem trước biểu mẫu** (nhập thử, không lưu) | — | **Thiếu** | Dùng lại thành phần form lập đề xuất. |
| 82 | Sửa loại | **Trình thiết kế luồng duyệt**: thêm/xóa/sắp xếp bước; 8 kiểu người duyệt (quản lý trực tiếp, trưởng phòng, lãnh đạo phụ trách, giám đốc, người cụ thể, nhiều người, vai trò, người đề xuất tự chọn); chế độ nhiều người; SLA giờ; điều kiện theo trường; điều kiện theo phòng/tổ người lập; **điều kiện nâng cao VÀ/HOẶC theo nhóm** (trường, công thức, phòng); ghi chú cấu hình | (thuộc thân loại: `steps[]`) | **Thiếu** | Danh mục: `meta.approverTypes`, `meta.stepModes`, `meta.deptOps`, `meta.roles`, `meta.condTypes`, `meta.condOps`. Bước: `{ key, name, approver_type, mode, user_id, user_ids, role, candidates_all, candidates, required, max, sla_hours, condition{ field, op, value }, dept_condition{ op, ids }, cond{ match, groups }, note }`. |
| 83 | Sửa loại | **Người theo dõi theo điều kiện**: các quy tắc "khi <điều kiện> thì thêm <người>" | (thuộc thân loại: `cond_followers[]`) | **Thiếu** | |
| 84 | Danh sách loại | Menu ⋯: **Nhân bản**, **Ngừng / Sử dụng lại**, **Xóa** loại | PUT /api/requests/types/{tid} `{ is_active }` · DELETE /api/requests/types/{tid} | **Thiếu** | Nhân bản = mở trang thêm mới với dữ liệu loại gốc. |
| 85 | Mẫu in | **Mẫu in Word** của loại: danh sách, tải mẫu gợi ý, tải lên mẫu mới (đặt tên), tạm ngừng/dùng lại, xóa, **bảng tra biến** theo nhóm | GET/POST /api/requests/types/{tid}/print-templates · GET …/print-templates/sample · PUT/DELETE /api/requests/print-templates/{pid} | **Thiếu** | Tải tệp lên trước qua /api/files rồi gửi `{ name, file_id }`; phản hồi có `unknown[]` (biến chưa nhận diện) → cảnh báo. |
| 86 | Công cụ | **Nạp bộ loại đề xuất mẫu** (tùy chọn ngừng loại mẫu cũ) + bảng kết quả (đã thêm / giữ nguyên / ngừng / lưu ý) | POST /api/requests/types/load-base `{ deactivate_old }` | **Thiếu** | Trả `{ created[], skipped[], deactivated[], warnings[] }`. |
| 87 | Công cụ | **Kiểm tra quá hạn** ngay (đánh dấu và nhắc người duyệt) | POST /api/requests/sla/check → `{ overdue, marked, reminded }` | **Thiếu** | |
| 88 | Công cụ | **Thay thế người duyệt hàng loạt**: chọn người cũ → xem trước phiếu và loại bị ảnh hưởng → chọn người mới, tùy chọn sửa luôn cấu hình loại → bảng kết quả | GET /api/requests/replace-approver/preview?from_user_id= · POST /api/requests/replace-approver | **Thiếu** | Thân: `{ from_user_id, to_user_id, include_types, note }`. Kết quả `{ requests[], skipped[], types[] }`. |
| 89 | Công cụ | **Nhãn theo nhóm**: xem nhãn từng nhóm + dùng chung (kèm số lần dùng), thêm (tên, màu), xóa | GET/POST /api/requests/labels · DELETE /api/requests/labels/{lid} | **Thiếu** | 7 màu. Máy chủ có cả PUT /api/requests/labels/{lid} (sửa nhãn) — giao diện cũ chưa dùng. |

### E. Thống kê (`/requests/report`)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 90 | Thống kê | Lọc kỳ (từ–đến, mặc định từ đầu năm) + phòng; 4 ô số (tổng đã gửi, đang chờ, đã duyệt %, từ chối/trả lại); bảng **theo loại** (tổng, chờ, duyệt, từ chối, trả lại, hủy, tỷ lệ duyệt, thời gian xử lý TB — bấm dòng mở danh sách đã lọc); thanh **theo trạng thái** | GET /api/requests/report?from=&to=&department_id= | **Thiếu** | Trả `{ totals{}, by_type[] }`. Phạm vi số liệu theo quyền (toàn cơ quan / phòng quản lý / liên quan). |
| 91 | Thống kê | **Tỷ lệ đúng hạn theo SLA**: theo nhóm đề xuất, theo loại, **theo người duyệt** (lượt xử lý, đúng/trễ hạn, SLA TB, phản hồi TB, trễ TB, số lượt ủy quyền xử lý thay, đang chờ, đang quá hạn) | GET /api/requests/report/sla?from=&to=&department_id= | **Thiếu** | Trả `{ totals{ on_time, late, rate, pending_overdue }, by_group[], by_type[], by_approver[] }`. |
| 92 | Thống kê | **Xuất Excel**: thống kê chung; SLA theo nhóm / theo loại / theo người duyệt; nút **In** | GET /api/requests/report?format=xlsx · GET /api/requests/report/sla?format=xlsx&by=group\|approver | **Thiếu** | |

**Điều cần biết thêm về máy chủ**
- Quyền riêng của phân hệ: `requests.types.manage` (quản lý loại, nhãn, thay người duyệt), `requests.view_all` (tab Tất cả), `requests.invalidate` (vô hiệu hóa). Giao diện đọc qua `GET /api/requests/meta`: `canManageTypes`, `canViewAll`, `canInvalidate`, `canCreateTask`, `hasEsign`, `delegatedFrom` (danh sách người đang ủy quyền cho mình), cùng mọi danh mục nhãn.
- **Mọi nút trong chi tiết phải ẩn/hiện theo `perm.*`** do máy chủ trả trong `GET /api/requests/{id}`: `edit, submit, remove, cancel, approve, following, on_behalf_name, followers, attach, invalidate, task, transfer_step, link, convert, labels, lock_files, esign, print`. Không tự suy quyền từ trạng thái.
- Tài liệu `docs/song-song/doi-chieu-base-B-work.md` ghi một số tuyến (mẫu in, ký điện tử, tạo công việc, từ bảng dữ liệu, nạp mẫu, xuất theo nhóm, meta, xem trước luồng) còn "Proxy" — **mã hiện tại đã có đủ tuyến Rust** cho tất cả.
- Các thành phần sau được phân hệ Quy trình dùng lại, nên dựng thành thành phần chung: bộ dựng form theo định nghĩa trường (mục 28–36), lưới hiển thị dữ liệu (mục 48), trình thiết kế biểu mẫu (mục 80), trình soạn điều kiện VÀ/HOẶC (mục 82), khối ký điện tử (mục 66), hộp quản lý mẫu in (mục 85), hộp tìm-chọn liên kết (mục 65).
- `/ui` hiện có dữ liệu mẫu cứng cho chế độ xem thử — bỏ khi dựng lại.

## 3. Màn hình và bố cục nên có

1. **Hộp thư đề xuất** (`/requests`) — đầu trang (Thống kê · Loại đề xuất · Tạo đề xuất) → hàng tab có số đếm (Cần tôi duyệt · Quá hạn · Tôi tạo · Tôi theo dõi · Tôi đã xử lý · Đã đánh dấu · Nháp · Phòng tôi · Tất cả) → thanh lọc (tìm, danh mục, loại, trạng thái, từ–đến, nhãn, khẩn, số kết quả, hai nút xuất) → thanh duyệt hàng loạt (khi ở tab cần duyệt) → bảng. Kiểu Lark: bố cục hai cột (danh sách trái, chi tiết phải) trên màn rộng.
2. **Hộp chọn loại đề xuất** — thẻ theo danh mục, có tìm.
3. **Form lập / sửa đề xuất** (hộp thoại lớn hoặc trang) — mô tả loại → dải "yêu cầu bổ sung" (nếu bị trả lại) → Tiêu đề + Khẩn → các trường động theo nhóm → Người duyệt do bạn chọn → SLA từng bước (nếu cho phép) → Người theo dõi + Tệp → **Luồng phê duyệt dự kiến** (cột phải hoặc cuối form, luôn nhìn thấy) → Hủy · Lưu nháp · Gửi duyệt.
4. **Chi tiết đề xuất** (`/requests/:id`) — đầu trang với cụm nút chính (Sao · Duyệt · Trả lại · Từ chối · Sửa · Gửi · In · In mẫu Word · ⋯) → dải cảnh báo → thanh tiến trình → hai cột: trái (Nội dung đề xuất, Luồng phê duyệt, Trao đổi), phải (Thông tin, Tệp đính kèm, Liên kết, Ký điện tử, Công việc, Lịch sử).
5. **Các hộp thoại xử lý** — Duyệt (ý kiến + trường người duyệt [+ mật khẩu khi ký]), Trả lại, Từ chối, Chuyển tiếp, Bổ sung người duyệt, Giao bước, Người theo dõi, Gắn nhãn, Thêm liên kết, Trình ký, Tạo công việc, Chuyển loại (2 bước), Vô hiệu hóa, Hủy, Kết quả duyệt hàng loạt.
6. **Danh sách loại đề xuất** (`/requests/types`) — bảng gom theo danh mục + cụm công cụ (Nạp mẫu · Kiểm tra quá hạn · Thay thế người duyệt · Nhãn theo nhóm · Thêm loại).
7. **Thiết kế loại đề xuất** (`/requests/types/:id`) — 4 thẻ xếp dọc: Thông tin chung · Biểu mẫu nhập liệu · Luồng phê duyệt · Người theo dõi theo điều kiện; nút Xem trước · Mẫu in Word · Lưu.
8. **Thống kê** (`/requests/report`) — lọc kỳ/phòng → 4 ô số → bảng theo loại → thanh theo trạng thái → khối SLA (3 bảng) → nút xuất, in.
9. **Điện thoại (≤ 768px)** — danh sách dạng thẻ; chi tiết một cột; thanh dính đáy **Trả lại / Phê duyệt** vùng chạm ≥ 44px.

## 4. Base / Lark có mà hệ thống CHƯA có (cả máy chủ lẫn giao diện)

Tài liệu đối chiếu Base (nhóm B) cho thấy các nhóm chức năng của ứng dụng đề xuất bên Base đều đã có ở máy chủ. Khoảng trống còn lại chủ yếu đến từ đặc tả kiểu Lark (`docs/lark/requests-approval.md`):

| Chức năng | Nguồn (Base app / Lark) | Mức cần | Ghi chú |
|---|---|---|---|
| **Duyệt nhanh ngay trong thông báo / thẻ tin nhắn** (Duyệt · Từ chối · Xem), tóm tắt 3–5 trường chính | Lark Approval | Cao | Lãnh đạo hay duyệt trên điện thoại. Máy chủ chưa có tuyến duyệt nhanh riêng; có thể tạm dùng tuyến duyệt hiện có từ bảng thông báo. |
| **Nhắc duyệt thủ công** từ người lập / người theo dõi (có giới hạn tần suất) | Lark Approval | Cao | Hiện chỉ có nhắc tự động khi quá hạn và nút "Kiểm tra quá hạn" của quản trị. |
| Nhắc **sắp đến hạn** (trước khi quá SLA) và **leo thang** lên cấp trên khi quá hạn lâu | Lark Approval | Vừa | Hiện mới đánh dấu và nhắc khi đã quá hạn. |
| SLA tính theo **lịch làm việc cơ quan** có ngày lễ nửa ngày, ngày làm bù | Lark Approval | Vừa | Hiện tính theo giờ làm việc; cần kiểm lại mức hỗ trợ ngày lễ (cần kiểm). |
| **Xin ý kiến** ngoài luồng (người được hỏi chỉ góp ý, không quyết định); chèn người duyệt **trước / sau** mình | Lark Approval | Vừa | Hiện có chuyển tiếp, bổ sung người cùng bước, giao hẳn bước — chưa có "xin ý kiến" và chèn trước/sau. |
| Người nhận bản sao (đồng kính gửi) **theo mốc**: khi gửi / khi tới bước X / khi duyệt xong; ghi nhận đã xem | Lark Approval | Thấp | Hiện có người theo dõi mặc định, do người lập chọn, và theo điều kiện — đều nhận từ lúc gửi. |
| Trình dựng luồng dạng **cây rẽ nhánh** Nếu / Ngược lại, khối song song lồng nhau | Lark Approval | Thấp | Hiện là chuỗi bước tuyến tính có điều kiện bỏ qua — đủ cho cơ quan nhỏ. |
| **Bước ký điện tử nằm trong luồng** (tự đẩy tệp sang ký, tự khóa tệp, hiện tiến độ ký trong dòng thời gian) | Lark Approval | Vừa | Hiện ký điện tử là khối riêng thao tác tay + "Ký và chấp thuận". |
| Hộp thư hợp nhất 4 góc nhìn kèm cờ "duyệt thay ai", trạng thái SLA trong một lời gọi | Lark Approval | Thấp | Giao diện tự ghép được từ các `scope` hiện có. |

## 5. Thứ tự làm đề nghị

1. **Chi tiết đề xuất cho người duyệt**: trang `/requests/:id` với dải cảnh báo, nội dung định dạng đúng kiểu, luồng phê duyệt đầy đủ (ý kiến từng người), hộp Duyệt có ý kiến + trường người duyệt, Trả lại, Từ chối — ẩn/hiện theo `perm.*`.
2. **Hộp thư đầy đủ**: đủ 9 tab có số đếm, bảng đủ cột (bước hiện tại, người đang duyệt, hạn, quá hạn, khẩn, duyệt thay), bộ lọc gửi lên máy chủ, tab/bộ lọc trên địa chỉ.
3. **Form lập đề xuất đúng nghĩa**: bộ dựng form đủ 16 kiểu trường (trước hết: tiền + bằng chữ, bảng có tổng, chọn người, ô đánh dấu, tệp), Khẩn, người theo dõi, tệp đính kèm, chọn người duyệt cho bước tự chọn, **luồng duyệt dự kiến**, gửi trong một lời gọi.
4. **Trao đổi, tệp, lịch sử** trong chi tiết; đánh dấu sao; in phiếu và in mẫu Word.
5. **Duyệt hàng loạt**; chuyển tiếp, bổ sung người duyệt, giao bước; sửa người theo dõi; gắn nhãn.
6. **Danh sách loại + thiết kế loại**: thông tin chung, trình thiết kế biểu mẫu, trình thiết kế luồng duyệt (điều kiện nâng cao làm sau), xem trước biểu mẫu.
7. **Xuất Excel** (danh sách, theo nhóm) và trang **Thống kê** + SLA.
8. Liên kết, tạo công việc từ đề xuất, chuyển loại, vô hiệu hóa, tạo đề xuất tương tự.
9. Ký điện tử (khóa tệp, trình ký, ký và chấp thuận); mẫu in Word; nhãn theo nhóm; thay thế người duyệt; nạp mẫu loại; kiểm tra quá hạn.
10. Bố cục điện thoại với thanh duyệt nhanh; bố cục hai cột kiểu Lark trên màn rộng.
