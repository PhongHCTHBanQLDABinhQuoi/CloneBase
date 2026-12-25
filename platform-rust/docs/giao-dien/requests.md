# Giao diện `requests` — Đề xuất – Tờ trình : đối chiếu cũ ↔ `/ui` ↔ API

> Tệp cũ: public/js/modules/requests.js (2168 dòng) · Tệp mới: platform-rust/web/src/views/RequestsView.vue (506 dòng) + views/requests/ (10 tệp .vue ≈ 3322 dòng: RequestDetailView, RequestDetailSide, RequestActionModals, RequestFormModal, RequestTypePickerModal, RequestTypesView, RequestTypeEditorView, RequestReportView, DynamicFormFields, DynamicFieldDisplay + requestsShared.js 126 dòng) + api/requests.js (66 dòng) — tổng ≈ 4020 dòng · Ngày lập: 24/12/2026 · chấm lại 25/12/2026 trên giao diện đã làm lại

## 1. Tóm tắt
- Số chức năng (dòng bảng mục 2): 92 · `/ui` đã Có: 68 · Một phần: 23 · Thiếu: 1 → mức phủ ≈ **86%** (Có = 1, Một phần = 0,5) — chấm lại 25/12/2026
- **Phần người dùng thường dùng đã gần như trọn vẹn.** Cả 5 màn đều có địa chỉ riêng (`/requests`, `/requests/:id`, `/requests/types`, `/requests/types/:id`, `/requests/report`); 9 tab theo `scope` kèm số đếm và tự mở tab "Cần tôi duyệt"; đủ 7 bộ lọc chạy phía máy chủ; đủ **16 kiểu trường** (kể cả số tiền kèm bằng chữ, bảng nhiều dòng có dòng Tổng và nhập Excel/CSV, công thức tự tính, văn bản định dạng, lấy từ bảng dữ liệu); **xem trước luồng duyệt** cập nhật theo dữ liệu đang nhập và chặn gửi khi bước thiếu người duyệt; duyệt hàng loạt; đủ 12 thao tác xử lý (duyệt kèm ý kiến + trường dành cho người duyệt, trả lại, từ chối, hủy, vô hiệu, chuyển tiếp, bổ sung người duyệt, giao bước, nhãn, theo dõi, chuyển loại, ký và chấp thuận).
- **Trình thiết kế loại đề xuất mới là khoảng trống lớn nhất còn lại.** Biểu mẫu thiếu cấu hình **cột cho trường bảng**, chọn **bảng dữ liệu nguồn** và chọn **"người nhập = người duyệt ở bước X"**; luồng duyệt thiếu toàn bộ **điều kiện** (theo trường, theo phòng/tổ, điều kiện nâng cao VÀ/HOẶC) và danh sách ứng viên cho bước "người đề xuất tự chọn"; phạm vi sử dụng thiếu **giới hạn theo vai trò**; **"người theo dõi theo điều kiện" (`cond_followers`) chưa có màn nào** — đây là dòng `Thiếu` duy nhất của cả tệp. Hệ quả: loại đề xuất có điều kiện rẽ nhánh vẫn phải sửa bằng tay ở cơ sở dữ liệu.
- **Hai lỗi chặn chức năng đã sửa** (trình ký tệp đã khóa, số bắt đầu của bộ đếm). Hộp trình ký còn thiếu thứ tự ký, hạn, người theo dõi (dòng 66); **Gửi duyệt** chưa hỏi xác nhận ở cả form lẫn trang chi tiết (dòng 42, 54).
- **Bản in phiếu chưa đạt yêu cầu hành chính**: nút In mới chỉ gọi `window.print()` trên bố cục màn hình — chưa có quốc hiệu, bảng ý kiến phê duyệt và chỗ ký (in theo **mẫu Word** của loại thì đã chạy). Mẫu in Word cũng còn thiếu tạm ngừng/dùng lại và bảng tra biến.
- **Thống kê mới dựng một nửa**: có đủ bộ lọc kỳ + phòng, 4 ô số, bảng theo loại bấm xem được danh sách đã lọc và xuất Excel; nhưng thiếu **thanh theo trạng thái**, và SLA mới có bảng **theo người duyệt** — chưa có theo nhóm và theo loại trên màn hình (xuất Excel thì có).
- Các thiếu sót nhỏ còn lại chủ yếu là **chi tiết hiển thị**: chưa có ảnh đại diện người duyệt và chip nhãn màu trên dòng danh sách, thiếu dải thông báo "đã duyệt lúc…" / "đã hủy" / "đang chờ bạn duyệt", các vòng duyệt trước chỉ liệt kê một dòng mỗi bước.
- Điểm tốt giữ nguyên từ bản 24/12: toàn bộ 47 tuyến `/api/requests/*` đều có sẵn trong Rust (không tuyến nào nhờ Node), và giao diện mới đã gọi gần hết — kể cả `link-search`, `convert-preview`, `sla/check`, `replace-approver`, `print-templates`, `report/sla`.

## 2. Bảng chức năng (theo giao diện cũ)

### A. Danh sách đề xuất (`/requests`)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 1 | Đầu trang | Tiêu đề, mô tả; nút **Thống kê**, **Loại đề xuất**, **Tạo đề xuất** | — | **Có** | |
| 2 | Tab | **Cần tôi duyệt** kèm số đếm | GET /api/requests?scope=todo · GET /api/requests/counts | **Có** | `counts` trả `todo, mine, follow, dept, overdue, starred, draft`. Gồm cả phiếu được ủy quyền duyệt thay. |
| 3 | Tab | **Quá hạn** kèm số đếm | GET /api/requests?scope=overdue | **Có** | |
| 4 | Tab | **Tôi tạo** kèm số đếm | GET /api/requests?scope=mine | **Có** | |
| 5 | Tab | **Tôi theo dõi** kèm số đếm | GET /api/requests?scope=follow | **Có** | |
| 6 | Tab | **Tôi đã xử lý** | GET /api/requests?scope=done | **Có** | |
| 7 | Tab | **Đã đánh dấu** (sao) kèm số đếm | GET /api/requests?scope=starred | **Có** | |
| 8 | Tab | **Đã lưu nháp** kèm số đếm | GET /api/requests?scope=draft | **Có** | |
| 9 | Tab | **Phòng tôi** — chỉ hiện với người quản lý phòng | GET /api/requests?scope=dept | **Có** | Hiện khi người dùng có phòng quản lý (thông tin phiên: danh sách phòng đang quản lý). |
| 10 | Tab | **Tất cả** — chỉ hiện với người được xem toàn bộ | GET /api/requests?scope=all | **Có** | Hiện theo `meta.canViewAll` (GET /api/requests/meta). Không có quyền mà gọi `scope=all` → 403. |
| 11 | Tab | Tự mở tab "Cần tôi duyệt" khi có phiếu chờ, ngược lại mở "Tôi tạo" | GET /api/requests/counts | **Có** | |
| 12 | Bộ lọc | Tìm theo mã, số bộ đếm, tiêu đề, nội dung | GET /api/requests?q= | **Có** | |
| 13 | Bộ lọc | Lọc theo **danh mục** (nhóm loại đề xuất) | GET /api/requests?category= | **Có** | Danh mục = `group_name` của loại; loại không có nhóm xếp vào "Khác". Đổi danh mục thì bỏ lọc loại không thuộc danh mục đó. |
| 14 | Bộ lọc | Lọc theo **loại đề xuất** (gom theo danh mục) | GET /api/requests?type_id= · GET /api/requests/types | **Có** | |
| 15 | Bộ lọc | Lọc **trạng thái**: Đang xử lý (`open` = nháp, chờ, trả lại) + 7 trạng thái | GET /api/requests?status= | **Có** | `draft` Nháp · `pending` Chờ duyệt · `approved` Đã duyệt · `rejected` Từ chối · `returned` Trả lại bổ sung · `cancelled` Đã hủy · `invalidated` Đã vô hiệu. |
| 16 | Bộ lọc | Lọc khoảng ngày Từ – Đến | GET /api/requests?from=&to= | **Có** | So theo ngày gửi (chưa gửi thì ngày lập). |
| 17 | Bộ lọc | Lọc theo **nhãn** | GET /api/requests?label_id= · GET /api/requests/labels | **Có** | Chỉ hiện ô lọc khi có nhãn. |
| 18 | Bộ lọc | Ô "Chỉ đề xuất khẩn" | GET /api/requests?urgent=1 | **Có** | |
| 19 | Bảng | Mỗi dòng: sao · cờ khẩn + tiêu đề · mã, số bộ đếm, loại, số bình luận · dòng "Duyệt thay <tên> (ủy quyền)" · các nhãn màu · người đề xuất + phòng · **bước hiện tại n/m + ảnh người đang duyệt + hạn xử lý / quá hạn từ** · ngày gửi + "chờ từ …" · trạng thái + huy hiệu Quá hạn | GET /api/requests | **Một phần** (thiếu chip nhãn màu trên dòng và ảnh đại diện người đang duyệt) | Trường: `urgent`, `code`, `counter_label`, `type_name`, `comment_count`, `on_behalf_ids[]`, `label_ids[]`, `requester_id`, `department_name`, `step_no`, `step_total`, `step_name`, `current_approver_ids[]`, `step_due_at`, `overdue`, `submitted_at`, `step_activated_at`, `status`, `starred`, `can_act`. |
| 20 | Bảng | Bật/tắt **đánh dấu sao** ngay trên dòng | POST /api/requests/{id}/star `{ starred }` | **Có** | Ở tab Đã đánh dấu, bỏ sao thì gỡ dòng. |
| 21 | Bảng | **Duyệt hàng loạt**: ô chọn từng dòng + chọn tất cả, nhập một ý kiến chung, xem bảng kết quả từng phiếu (đạt / không thực hiện + lý do, "thay mặt …") | POST /api/requests/bulk-approve `{ ids, note }` | **Một phần** (bảng kết quả chưa ghi "thay mặt …") | Chỉ ở tab Cần tôi duyệt / Quá hạn và chỉ dòng có `can_act`. Trả `{ approved, failed, results[{ id, code, title, ok, final, on_behalf_name, error }] }`. |
| 22 | Xuất | **Xuất Excel** danh sách đang lọc | GET /api/requests?format=xlsx&…(bộ lọc) | **Có** | Máy chủ trả tệp CSV cho cả `csv` lẫn `xlsx` (giữ như bản cũ). |
| 23 | Xuất | **Excel theo nhóm** — mỗi trạng thái một trang tính | GET /api/requests/export-group?scope=&category=&from=&to=&label_id= | **Có** | Tệp `.xlsx` thật. |
| 24 | Trạng thái rỗng | Thông điệp rỗng riêng theo tab | — | **Có** | |
| 25 | Điều hướng | Tab + bộ lọc nằm trên địa chỉ; `?new=1&type=<id>` mở sẵn form lập (các phân hệ khác và thông báo dẫn vào `/requests/{id}`) | — | **Có** | Cần tuyến con `/requests/:id`, `/requests/types`, `/requests/types/:id`, `/requests/report`. |

### B. Lập / sửa đề xuất

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 26 | Chọn loại | Hộp thoại chọn loại: thẻ gom theo danh mục, ô tìm, mô tả, chuỗi bước duyệt tóm tắt, dấu "có bộ đếm"; **chỉ hiện loại người dùng được phép dùng** | GET /api/requests/types?usable=1 | **Có** | Loại có phạm vi sử dụng giới hạn theo người/phòng/vai trò. |
| 27 | Form | **Tiêu đề** (mặc định "<Tên loại> – <tên người lập>", ≤500 ký tự) và ô **Khẩn** | POST /api/requests `{ title, urgent }` | **Có** | |
| 28 | Form – trường | Kiểu cơ bản: chữ ngắn, đoạn văn, số, ngày, danh sách chọn | (thuộc `data`) | **Có** | Định nghĩa trường: `type.fields[] = { key, label, type, required, help, options, … }`. Giá trị gửi trong `data[key]`. |
| 29 | Form – trường | Ngày giờ, ô đánh dấu, chọn một người, chọn nhiều người | (thuộc `data`) | **Có** | Người: gửi mã người dùng (số / mảng số). Danh bạ: GET /api/directory/users (Node proxy). |
| 30 | Form – trường | **Số tiền**: tự chấm phân cách nghìn khi rời ô, hiện **số tiền bằng chữ** ngay dưới | (thuộc `data`) | **Có** | Gửi số nguyên đồng. Cần hàm đọc số thành chữ tiếng Việt. |
| 31 | Form – trường | **Bảng nhiều dòng**: thêm/xóa dòng, cột theo kiểu (chữ/số/tiền/ngày/chọn), dòng **Tổng**, **nhập từ Excel/CSV** (thêm cuối hoặc thay toàn bộ) | POST /api/requests/table-parse `{ name, data(base64), columns }` | **Một phần** (nhập Excel/CSV chỉ thêm vào cuối, chưa có lựa chọn thay toàn bộ) | `field.columns[] = { key, label, type, required, total, options }`, `field.max_rows` (mặc định 200). Tệp ≤ 3 MB. Trả `{ rows[], warnings[] }`. Giá trị: mảng đối tượng theo `key` cột. |
| 32 | Form – trường | **Công thức** tự tính, cập nhật ngay khi gõ (số hoặc số tiền) | (máy chủ tính lại khi lưu) | **Có** | `field.formula`, `field.format` (`number`/`money`). Cú pháp: + − × ÷ ( ), tham chiếu mã trường và `bảng.cột`, hàm ROUND, MIN, MAX, SUM, AVG, ABS, CEIL, FLOOR, COUNT, IF. Không gửi giá trị công thức lên. |
| 33 | Form – trường | **Văn bản có định dạng** (đậm, nghiêng, gạch chân, danh sách) | (thuộc `data`) | **Có** | Gửi HTML đã làm sạch; dán vào chỉ lấy chữ thuần. |
| 34 | Form – trường | **Từ bảng dữ liệu**: ô tìm-chọn một bản ghi của bảng nguồn | GET /api/requests/table-options?table_id=&q= | **Có** | Giá trị `{ id, label }`. `field.table_id`, `field.table_name`. |
| 35 | Form – trường | **Nhiều tệp** (trường kiểu tệp trong biểu mẫu) | POST /api/files (Node proxy) | **Có** | Giá trị là mảng mã tệp; tên tệp tra trong `files_meta` của phiếu. |
| 36 | Form – trường | Tiêu đề nhóm (chia mục), dòng hướng dẫn nhập, dấu bắt buộc, báo lỗi từng trường | — | **Có** | Kiểu `title` chỉ để chia nhóm. Trường có `approver_step` **không** hiện cho người lập. |
| 37 | Form | **Chọn người duyệt** cho các bước "người đề xuất tự chọn": 1 hoặc nhiều người, trong danh sách cho trước hoặc toàn bộ nhân sự, bắt buộc/tùy chọn | POST /api/requests `{ approver_choices: { <khóa bước>: [mã người] } }` | **Có** | Bước có `approver_type === 'flexible'`; dùng `key`, `max`, `required`, `candidates_all`, `candidates[]`, `mode`. Không cho chọn chính người lập. Ẩn ô khi xem trước luồng báo bước bị bỏ theo điều kiện. |
| 38 | Form | Đặt lại **SLA (giờ)** từng bước khi loại cho phép | POST /api/requests `{ sla_overrides: { <khóa bước>: giờ } }` | **Có** | Chỉ khi `type.sla_editable`. 0–2000 giờ làm việc. |
| 39 | Form | Chọn **người theo dõi** (mặc định theo loại) | POST /api/requests `{ followers[] }` | **Có** | Mặc định `type.default_followers`. |
| 40 | Form | **Tài liệu đính kèm** (nhãn theo loại; có loại bắt buộc khi gửi) | POST /api/files (Node proxy) → `{ file_ids[] }` | **Có** | `type.attach_label`, `type.attach_required`. |
| 41 | Form | **Luồng phê duyệt dự kiến** cập nhật theo dữ liệu đang nhập: tên bước, người duyệt, chế độ, SLA, điều kiện, bước bị bỏ (gạch ngang + lý do), bước thiếu người duyệt (đỏ) | POST /api/requests/flow-preview `{ type_id, request_id?, data, approver_choices, sla_overrides }` | **Một phần** (thiếu chế độ duyệt và điều kiện của từng bước) | Trả mảng bước: `name, key, status, skip_reason, missing, note, approvers[], approver_names[], mode, sla_hours, condition_text, cond_skipped`. Có bước `missing` thì chặn gửi. Gọi có trễ (~400 ms). |
| 42 | Form | **Lưu nháp** hoặc **Gửi duyệt** (hỏi xác nhận); báo mã phiếu + số bộ đếm; báo "được duyệt tự động" khi không có bước nào áp dụng | POST /api/requests `{ …, type_id, submit }` → `{ id, code, counter_label, status }` | **Một phần** (chưa hỏi xác nhận trước khi gửi) | Gửi `submit: true` ngay trong một lời gọi. Xong thì chuyển tới chi tiết phiếu. |
| 43 | Form | **Sửa** đề xuất nháp / bị trả lại: hiện yêu cầu bổ sung ở đầu form, bổ sung tệp, nút **Gửi lại** (duyệt lại từ bước đầu) | PUT /api/requests/{id} · GET /api/requests/types/{tid} | **Có** | Chỉ khi `perm.edit`. `decided_note` là nội dung yêu cầu bổ sung. |
| 44 | Form | **Tạo đề xuất tương tự** (sao dữ liệu, bỏ tệp và trường của người duyệt) | GET /api/requests/types/{tid} → POST /api/requests | **Có** | Loại đã ngừng (`is_active` = 0) thì báo không tạo được. |

### C. Chi tiết đề xuất (`/requests/:id`)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 45 | Chi tiết | Trang riêng: cờ khẩn + tiêu đề, mã, số bộ đếm, loại, trạng thái, huy hiệu Quá hạn, "lập cách đây …" | GET /api/requests/{id} | **Có** | 403/404 khi không có quyền xem — hiện màn báo lỗi rõ ràng, không rơi về dữ liệu dòng. |
| 46 | Chi tiết | **Dải thông báo** theo tình huống: bị trả lại (+ hướng dẫn sửa rồi Gửi lại) · bị từ chối · đã duyệt lúc … · đã hủy · đã vô hiệu (ai, lúc nào, lý do) · **đang chờ bạn duyệt** · **bạn được ủy quyền duyệt thay <tên>** · bước hiện tại **quá hạn** | GET /api/requests/{id} | **Một phần** (thiếu dải "đã duyệt lúc…", "đã hủy" và "đang chờ bạn duyệt") | `status`, `decided_note`, `decided_at`, `invalidated_by_name`, `invalidated_at`, `invalidate_reason`, `perm.approve`, `perm.on_behalf_name`, `overdue`, bước hiện tại (`current_step_id`) có `due_at`, `sla_hours`. |
| 47 | Chi tiết | **Thanh tiến trình** các bước của vòng hiện tại | GET /api/requests/{id} | **Có** | Lọc `steps[].round === round`. |
| 48 | Chi tiết | **Nội dung đề xuất** theo biểu mẫu, định dạng đúng kiểu: tiền + bằng chữ, bảng có dòng tổng, người (ảnh + tên), tệp (liên kết tải), văn bản định dạng, ngày; tiêu đề nhóm; ô "Bảo mật — bạn không được xem"; huy hiệu "người duyệt" | GET /api/requests/{id} | **Một phần** (trường chọn người chỉ hiện tên, chưa có ảnh) | `fields[]`, `data{}`, `files_meta{}`. Tải tệp: GET /api/files/{id} (Node proxy). |
| 49 | Chi tiết | **Luồng phê duyệt**: mỗi bước có số, tên, trạng thái, chế độ (tuần tự/song song/một người bất kỳ), điều kiện, SLA + hạn, "chờ từ…", Quá hạn / Duyệt trễ hạn, lý do bỏ qua; **mỗi người duyệt** có ảnh, tên, kết quả, ý kiến, thời điểm, ghi chú "được … chuyển tiếp / bổ sung / thay …", "… xử lý thay (ủy quyền)"; mục gập **các vòng duyệt trước** | GET /api/requests/{id} | **Một phần** (thiếu ảnh người duyệt, "chờ từ…", nhãn "Duyệt trễ hạn"; vòng trước chỉ liệt kê một dòng mỗi bước) | `steps[]`: `step_no, name, status, round, mode, condition_text, sla_hours, due_at, activated_at, overdue, overdue_at, skip_reason, approvers[]`. `approvers[]`: `user_id, user_name, status, note, acted_at, kind (auto/forwarded/added), added_by_name, replaced_from_name, acted_by, acted_by_name`. Trạng thái người duyệt: `pending, queued, approved, rejected, returned, forwarded, skipped`. |
| 50 | Chi tiết | **Khối thông tin**: mã, bộ đếm, loại, người đề xuất, phòng, ngày lập, ngày gửi, kết thúc, mức độ, nhãn, người theo dõi | GET /api/requests/{id} | **Có** | `counter_enabled`, `labels[]`, `followers[]`. |
| 51 | Xử lý | **Duyệt** kèm ý kiến và **điền các trường dành cho người duyệt** ở bước này; thông báo kết quả khác nhau (đã phê duyệt xong / chuyển bước / chuyển người kế trong bước / chờ người cùng bước) | POST /api/requests/{id}/approve `{ note, data }` → `{ final, stepDone, nextApprover }` | **Có** | Trường cần điền: `fields` có `key` nằm trong `approver_fields[]`. Hiện theo `perm.approve`. |
| 52 | Xử lý | **Trả lại** để bổ sung (bắt buộc nội dung) | POST /api/requests/{id}/return `{ note }` | **Có** | |
| 53 | Xử lý | **Từ chối** (bắt buộc lý do) | POST /api/requests/{id}/reject `{ note }` | **Có** | |
| 54 | Xử lý | **Gửi duyệt / Gửi lại** từ trang chi tiết (hỏi xác nhận) | POST /api/requests/{id}/submit → `{ status, code, counter_label }` | **Một phần** (`RequestDetailView.vue`: `submitDraft` gửi ngay, chưa hỏi xác nhận) | Theo `perm.submit`. |
| 55 | Xử lý | **Hủy đề xuất** (lý do không bắt buộc) | POST /api/requests/{id}/cancel `{ reason }` | **Có** | Theo `perm.cancel`. |
| 56 | Xử lý | **Xóa đề xuất nháp** | DELETE /api/requests/{id} | **Có** | Theo `perm.remove` (`/ui` đang suy từ `perm.edit` + trạng thái). |
| 57 | Xử lý | **Đánh dấu sao** | POST /api/requests/{id}/star | **Có** | |
| 58 | Xử lý | **Chuyển tiếp** cho người khác duyệt thay mình ở bước này | POST /api/requests/{id}/forward `{ user_id, note }` | **Có** | Theo `perm.approve`. Không chọn người lập, không chọn chính mình. |
| 59 | Xử lý | **Bổ sung người duyệt** cùng bước | POST /api/requests/{id}/add-approvers `{ user_ids[], note }` | **Có** | Theo `perm.approve`. |
| 60 | Xử lý | **Giao hẳn bước** cho một người khác | POST /api/requests/{id}/transfer-step `{ user_id, note }` | **Có** | Theo `perm.transfer_step`. |
| 61 | Xử lý | Sửa danh sách **người theo dõi** | PUT /api/requests/{id}/followers `{ user_ids[] }` | **Có** | Sửa danh sách: theo `perm.followers`. Tự theo dõi: POST / DELETE /api/requests/{id}/follow, trạng thái ở `perm.following`. |
| 62 | Xử lý | **Gắn nhãn** (nhãn của nhóm loại + nhãn dùng chung) | GET /api/requests/labels?group= · PUT /api/requests/{id}/labels `{ label_ids[] }` | **Có** | Theo `perm.labels`. |
| 63 | Trao đổi | **Bình luận** trong phiếu (mở sau khi gửi) | /api/comments (Node proxy), thực thể `request` | **Có** | Phiếu nháp: hiện dòng "Trao đổi được mở sau khi gửi". |
| 64 | Tệp | Khối **tệp đính kèm**: xem, tải về, tải thêm | /api/files?entity=request&entity_id= (Node proxy) | **Có** | Cho tải lên theo `perm.attach`. Tệp đã khóa không xóa được. |
| 65 | Liên kết | Khối **Liên kết**: danh sách liên kết tới đề xuất / công việc / phiếu quy trình (cả chiều ngược), thêm bằng hộp tìm-chọn + ghi chú, bỏ liên kết | GET /api/requests/link-search?type=&q= · POST /api/requests/{id}/links `{ target_type, target_id, note }` · DELETE /api/requests/{id}/links/{lid} | **Có** | Theo `perm.link`. `links[]`: `target{ type, code, title, link, hidden }, dir, note, created_by, created_by_name, created_at`. Mục không được xem hiện mờ, không có liên kết. |
| 66 | Ký điện tử | Khối **Ký điện tử**: hồ sơ ký đã tạo (mã, trạng thái, người ký), danh sách tệp với **Khóa / Mở khóa**, nút **Trình ký** cho tệp PDF đã khóa (tiêu đề, người ký, thứ tự, hạn, người theo dõi) | POST /api/requests/{id}/files/{fid}/lock `{ locked }` · POST /api/requests/{id}/esign | **Một phần** (`RequestDetailSide.vue`: khóa / mở khóa, Trình ký tệp PDF đã khóa, khối hồ sơ ký đã chạy; hộp trình ký chỉ có tiêu đề + người ký, thiếu thứ tự ký, hạn, người theo dõi) | Hiện khi `perm.esign` hoặc đã có `esign_docs[]`. Khóa theo `perm.lock_files`. `locked_files[]`. Người ký gửi ở khóa `signers`. |
| 67 | Ký điện tử | **Ký và chấp thuận**: người duyệt đang đến lượt ký hồ sơ và duyệt bước trong một thao tác (nhập mật khẩu xác thực) | POST /api/requests/{id}/sign-approve `{ esign_doc_id, password, note, data }` | **Có** | Hiện khi hồ sơ ký có `my_turn` và `perm.approve`. Ô mật khẩu do **người dùng tự gõ**. |
| 68 | Công việc | Khối **Công việc thực hiện đề xuất**: danh sách + **Tạo công việc** (tên, người chủ trì, hạn, phối hợp, nội dung) | POST /api/requests/{id}/tasks | **Có** | Theo `perm.task` (chỉ khi đã duyệt). `tasks[]`: `id, title, assignee_id, assignee_name, due_date, status, hidden`. |
| 69 | Lịch sử | **Lịch sử xử lý** dạng dòng thời gian | GET /api/requests/{id} → `history[]` | **Có** | |
| 70 | In | **In phiếu đề xuất** (bản in có quốc hiệu, nội dung, bảng ý kiến phê duyệt, chỗ ký) | — (in từ trình duyệt) | **Một phần** (gọi `window.print()` và ẩn phần `no-print`; bản in chưa có quốc hiệu, bảng ý kiến phê duyệt và chỗ ký) | Theo `perm.print` và trạng thái khác nháp. Tên người duyệt thay ghi "B (thay mặt A)". |
| 71 | In | **In theo mẫu Word** của loại (chọn mẫu → tải tệp) | GET /api/requests/{id}/print/{pid} | **Có** | Danh sách mẫu ở `print_templates[]`. |
| 72 | Khác | **Chuyển sang loại khác**: chọn loại đích → màn ghép trường (có gợi ý) → chuyển tại chỗ (nháp/trả lại) hoặc tạo nháp mới có liên kết | GET /api/requests/{id}/convert-preview?type_id= · POST /api/requests/{id}/convert `{ type_id, title, mapping }` | **Có** | Theo `perm.convert`. Xem trước trả `{ mode, target{ id, name, fields }, source_fields[], mapping{} }`. |
| 73 | Khác | **Vô hiệu hóa** đề xuất đã duyệt (bắt buộc lý do) | POST /api/requests/{id}/invalidate `{ reason }` | **Có** | Theo `perm.invalidate`. |
| 74 | Khác | Sao chép liên kết tới phiếu | — | **Có** | |

### D. Quản lý loại đề xuất (`/requests/types`, `/requests/types/:id`)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 75 | Danh sách loại | Bảng loại gom theo danh mục: tên, mô tả, phạm vi sử dụng, bộ đếm, số trường (bắt buộc), yêu cầu tệp, **tóm tắt luồng duyệt từng bước**, số phiếu đã gửi, trạng thái | GET /api/requests/types?all=1 | **Một phần** (thiếu cột phạm vi sử dụng, bộ đếm, số trường, yêu cầu tệp) | Người không có `meta.canManageTypes` vẫn xem được danh sách (không có nút sửa). Trường: `restricted, scope_text, can_use, counter_enabled, counter_pattern, counter_value, request_count, is_active, steps[]`. |
| 76 | Sửa loại | **Thông tin chung**: tên, danh mục (gợi ý từ danh mục đã có), mô tả, người theo dõi mặc định, đang sử dụng | POST /api/requests/types · PUT /api/requests/types/{tid} | **Một phần** (ô danh mục nhập tay, chưa gợi ý từ danh mục đã có) | Không có quyền → màn "không có quyền quản lý loại đề xuất". |
| 77 | Sửa loại | **Bộ đếm số phiếu**: bật/tắt, mẫu số (`{counter}`, `{day}`, `{month}`, `{year}`), số bắt đầu | (thuộc thân loại) | **Có** (`RequestTypeEditorView.vue`: ô "Số bắt đầu" gắn `counter_start`) | Mẫu phải chứa `{counter}`. Mặc định `meta.counterDefault`. |
| 78 | Sửa loại | Nhãn mục tệp đính kèm + bắt buộc; cho người lập đặt lại SLA; chỉ cho in sau khi duyệt | (thuộc thân loại: `attach_label, attach_required, sla_editable, print_approved_only`) | **Có** | |
| 79 | Sửa loại | **Phạm vi sử dụng**: giới hạn theo người, phòng/tổ, vai trò | (thuộc thân loại: `allow_users[], allow_depts[], allow_roles[]`) | **Một phần** (có giới hạn theo người và phòng/tổ, thiếu giới hạn theo vai trò `allow_roles`) | Để trống cả ba = mọi người. |
| 80 | Sửa loại | **Trình thiết kế biểu mẫu**: thêm/xóa/sắp xếp trường, 16 kiểu, bắt buộc, mã trường tự sinh từ tên, hướng dẫn nhập, lựa chọn, cột bảng (kiểu, cộng tổng, bắt buộc), công thức (báo lỗi cú pháp ngay), bảng dữ liệu nguồn, **"người nhập" = người đề xuất hoặc người duyệt ở bước X** | (thuộc thân loại: `fields[]`) | **Một phần** (đủ 16 kiểu, mã tự sinh, hướng dẫn nhập, lựa chọn, báo lỗi công thức; thiếu cấu hình cột cho trường bảng, chọn bảng dữ liệu nguồn và "người nhập = người duyệt bước X"; sắp xếp bằng nút lên/xuống thay cho kéo thả) | Kiểu trường: `meta.fieldTypes`; kiểu cột: `meta.colTypes`; bảng nguồn: `meta.tables`. Mã trường: chữ thường không dấu, số, gạch dưới, không trùng. |
| 81 | Sửa loại | **Xem trước biểu mẫu** (nhập thử, không lưu) | — | **Có** | Dùng lại thành phần form lập đề xuất. |
| 82 | Sửa loại | **Trình thiết kế luồng duyệt**: thêm/xóa/sắp xếp bước; 8 kiểu người duyệt (quản lý trực tiếp, trưởng phòng, lãnh đạo phụ trách, giám đốc, người cụ thể, nhiều người, vai trò, người đề xuất tự chọn); chế độ nhiều người; SLA giờ; điều kiện theo trường; điều kiện theo phòng/tổ người lập; **điều kiện nâng cao VÀ/HOẶC theo nhóm** (trường, công thức, phòng); ghi chú cấu hình | (thuộc thân loại: `steps[]`) | **Một phần** (đủ 8 kiểu người duyệt, chế độ, SLA, ghi chú; thiếu điều kiện theo trường, theo phòng/tổ, điều kiện nâng cao VÀ/HOẶC và danh sách ứng viên cho bước tự chọn) | Danh mục: `meta.approverTypes`, `meta.stepModes`, `meta.deptOps`, `meta.roles`, `meta.condTypes`, `meta.condOps`. Bước: `{ key, name, approver_type, mode, user_id, user_ids, role, candidates_all, candidates, required, max, sla_hours, condition{ field, op, value }, dept_condition{ op, ids }, cond{ match, groups }, note }`. |
| 83 | Sửa loại | **Người theo dõi theo điều kiện**: các quy tắc "khi <điều kiện> thì thêm <người>" | (thuộc thân loại: `cond_followers[]`) | **Thiếu** (dữ liệu `cond_followers` được giữ khi lưu nhưng không có màn cấu hình) | |
| 84 | Danh sách loại | Menu ⋯: **Nhân bản**, **Ngừng / Sử dụng lại**, **Xóa** loại | PUT /api/requests/types/{tid} `{ is_active }` · DELETE /api/requests/types/{tid} | **Một phần** (có Ngừng / Dùng lại / Xóa, thiếu Nhân bản) | Nhân bản = mở trang thêm mới với dữ liệu loại gốc. |
| 85 | Mẫu in | **Mẫu in Word** của loại: danh sách, tải mẫu gợi ý, tải lên mẫu mới (đặt tên), tạm ngừng/dùng lại, xóa, **bảng tra biến** theo nhóm | GET/POST /api/requests/types/{tid}/print-templates · GET …/print-templates/sample · PUT/DELETE /api/requests/print-templates/{pid} | **Một phần** (có danh sách, tải mẫu gợi ý, tải lên kèm tên, cảnh báo biến chưa nhận diện, xóa; thiếu tạm ngừng/dùng lại và bảng tra biến) | Tải tệp lên trước qua /api/files rồi gửi `{ name, file_id }`; phản hồi có `unknown[]` (biến chưa nhận diện) → cảnh báo. |
| 86 | Công cụ | **Nạp bộ loại đề xuất mẫu** (tùy chọn ngừng loại mẫu cũ) + bảng kết quả (đã thêm / giữ nguyên / ngừng / lưu ý) | POST /api/requests/types/load-base `{ deactivate_old }` | **Một phần** (có nút và tùy chọn ngừng loại cũ; kết quả chỉ báo bằng thông báo ngắn, chưa có bảng đã thêm / giữ nguyên / ngừng / lưu ý) | Trả `{ created[], skipped[], deactivated[], warnings[] }`. |
| 87 | Công cụ | **Kiểm tra quá hạn** ngay (đánh dấu và nhắc người duyệt) | POST /api/requests/sla/check → `{ overdue, marked, reminded }` | **Có** | |
| 88 | Công cụ | **Thay thế người duyệt hàng loạt**: chọn người cũ → xem trước phiếu và loại bị ảnh hưởng → chọn người mới, tùy chọn sửa luôn cấu hình loại → bảng kết quả | GET /api/requests/replace-approver/preview?from_user_id= · POST /api/requests/replace-approver | **Một phần** (xem trước chỉ đếm số phiếu và số loại bị ảnh hưởng, chưa liệt kê; kết quả chỉ là thông báo ngắn) | Thân: `{ from_user_id, to_user_id, include_types, note }`. Kết quả `{ requests[], skipped[], types[] }`. |
| 89 | Công cụ | **Nhãn theo nhóm**: xem nhãn từng nhóm + dùng chung (kèm số lần dùng), thêm (tên, màu), xóa | GET/POST /api/requests/labels · DELETE /api/requests/labels/{lid} | **Một phần** (thêm theo tên + 7 màu, xóa, hiện nhóm; chưa hiện số lần dùng của nhãn) | 7 màu. Máy chủ có cả PUT /api/requests/labels/{lid} (sửa nhãn) — giao diện cũ chưa dùng. |

### E. Thống kê (`/requests/report`)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 90 | Thống kê | Lọc kỳ (từ–đến, mặc định từ đầu năm) + phòng; 4 ô số (tổng đã gửi, đang chờ, đã duyệt %, từ chối/trả lại); bảng **theo loại** (tổng, chờ, duyệt, từ chối, trả lại, hủy, tỷ lệ duyệt, thời gian xử lý TB — bấm dòng mở danh sách đã lọc); thanh **theo trạng thái** | GET /api/requests/report?from=&to=&department_id= | **Một phần** (đủ bộ lọc kỳ + phòng và bảng theo loại bấm được; ô số thứ 4 là tỷ lệ đúng hạn SLA thay cho từ chối/trả lại, thiếu thanh theo trạng thái) | Trả `{ totals{}, by_type[] }`. Phạm vi số liệu theo quyền (toàn cơ quan / phòng quản lý / liên quan). |
| 91 | Thống kê | **Tỷ lệ đúng hạn theo SLA**: theo nhóm đề xuất, theo loại, **theo người duyệt** (lượt xử lý, đúng/trễ hạn, SLA TB, phản hồi TB, trễ TB, số lượt ủy quyền xử lý thay, đang chờ, đang quá hạn) | GET /api/requests/report/sla?from=&to=&department_id= | **Một phần** (có bảng theo người duyệt khá đủ cột; thiếu bảng theo nhóm và theo loại, thiếu cột số lượt xử lý thay theo ủy quyền) | Trả `{ totals{ on_time, late, rate, pending_overdue }, by_group[], by_type[], by_approver[] }`. |
| 92 | Thống kê | **Xuất Excel**: thống kê chung; SLA theo nhóm / theo loại / theo người duyệt; nút **In** | GET /api/requests/report?format=xlsx · GET /api/requests/report/sla?format=xlsx&by=group\|approver | **Có** | |

**Điều cần biết thêm về máy chủ**
- Quyền riêng của phân hệ: `requests.types.manage` (quản lý loại, nhãn, thay người duyệt), `requests.view_all` (tab Tất cả), `requests.invalidate` (vô hiệu hóa). Giao diện đọc qua `GET /api/requests/meta`: `canManageTypes`, `canViewAll`, `canInvalidate`, `canCreateTask`, `hasEsign`, `delegatedFrom` (danh sách người đang ủy quyền cho mình), cùng mọi danh mục nhãn.
- **Mọi nút trong chi tiết phải ẩn/hiện theo `perm.*`** do máy chủ trả trong `GET /api/requests/{id}`: `edit, submit, remove, cancel, approve, following, on_behalf_name, followers, attach, invalidate, task, transfer_step, link, convert, labels, lock_files, esign, print`. Không tự suy quyền từ trạng thái.
- Tài liệu `docs/song-song/doi-chieu-base-B-work.md` ghi một số tuyến (mẫu in, ký điện tử, tạo công việc, từ bảng dữ liệu, nạp mẫu, xuất theo nhóm, meta, xem trước luồng) còn "Proxy" — **mã hiện tại đã có đủ tuyến Rust** cho tất cả.
- Các thành phần sau được phân hệ Quy trình dùng lại, nên dựng thành thành phần chung: bộ dựng form theo định nghĩa trường (mục 28–36), lưới hiển thị dữ liệu (mục 48), trình thiết kế biểu mẫu (mục 80), trình soạn điều kiện VÀ/HOẶC (mục 82), khối ký điện tử (mục 66), hộp quản lý mẫu in (mục 85), hộp tìm-chọn liên kết (mục 65).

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
| **Duyệt nhanh ngay trong thông báo / thẻ tin nhắn** (Duyệt · Từ chối · Xem), tóm tắt 3–5 trường chính | Lark Approval | Cao | `/ui` đã có "Xử lý nhanh" (Duyệt · Từ chối · tóm tắt) ngay trong màn Thông báo (`NotificationQuickAction.vue`). Còn thiếu: thẻ tin nhắn trong Trò chuyện. |
| **Nhắc duyệt thủ công** từ người lập / người theo dõi (có giới hạn tần suất) | Lark Approval | Cao | Hiện chỉ có nhắc tự động khi quá hạn và nút "Kiểm tra quá hạn" của quản trị. |
| Nhắc **sắp đến hạn** (trước khi quá SLA) và **leo thang** lên cấp trên khi quá hạn lâu | Lark Approval | Vừa | Hiện mới đánh dấu và nhắc khi đã quá hạn. |
| SLA tính theo **lịch làm việc cơ quan** có ngày lễ nửa ngày, ngày làm bù | Lark Approval | Vừa | Hiện tính theo giờ làm việc; cần kiểm lại mức hỗ trợ ngày lễ (cần kiểm). |
| **Xin ý kiến** ngoài luồng (người được hỏi chỉ góp ý, không quyết định); chèn người duyệt **trước / sau** mình | Lark Approval | Vừa | Hiện có chuyển tiếp, bổ sung người cùng bước, giao hẳn bước — chưa có "xin ý kiến" và chèn trước/sau. |
| Người nhận bản sao (đồng kính gửi) **theo mốc**: khi gửi / khi tới bước X / khi duyệt xong; ghi nhận đã xem | Lark Approval | Thấp | Hiện có người theo dõi mặc định, do người lập chọn, và theo điều kiện — đều nhận từ lúc gửi. |
| Trình dựng luồng dạng **cây rẽ nhánh** Nếu / Ngược lại, khối song song lồng nhau | Lark Approval | Thấp | Hiện là chuỗi bước tuyến tính có điều kiện bỏ qua — đủ cho cơ quan nhỏ. |
| **Bước ký điện tử nằm trong luồng** (tự đẩy tệp sang ký, tự khóa tệp, hiện tiến độ ký trong dòng thời gian) | Lark Approval | Vừa | Hiện ký điện tử là khối riêng thao tác tay + "Ký và chấp thuận". |
| Hộp thư hợp nhất 4 góc nhìn kèm cờ "duyệt thay ai", trạng thái SLA trong một lời gọi | Lark Approval | Thấp | Giao diện tự ghép được từ các `scope` hiện có. |

## 5. Thứ tự làm đề nghị

1. **Trình thiết kế loại đề xuất** (80, 82, 83, 79): cột của trường bảng, bảng dữ liệu nguồn, người nhập theo bước; điều kiện bước + ứng viên bước tự chọn; người theo dõi theo điều kiện; giới hạn theo vai trò.
2. **Bản in phiếu** theo thể thức hành chính (70).
3. **Chi tiết và danh sách**: dải thông báo, ảnh người, chip nhãn, vòng duyệt trước, hỏi xác nhận khi gửi (19, 42, 46, 48, 49, 54).
4. **Ký điện tử, mẫu in Word, công cụ quản trị** (66, 75, 76, 84, 85, 86, 88, 89).
5. **Thống kê** và phần nhỏ còn lại (21, 31, 66 xem trước luồng, 90, 91).
6. Bố cục hai cột kiểu Lark trên màn rộng.
