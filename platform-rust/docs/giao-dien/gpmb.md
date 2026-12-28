# Giao diện `gpmb` — Bồi thường, giải phóng mặt bằng : đối chiếu cũ ↔ `/ui` ↔ API

> Tệp cũ: public/js/modules/gpmb.js (654 dòng) · Tệp mới: views/GpmbView.vue (820), views/gpmb/GpmbCaseDrawer.vue, GpmbCaseForm.vue (551), GpmbSettingsTab.vue (325), GpmbFieldForm.vue (234), GpmbImportTab.vue, GpmbReportTab.vue, GpmbReportTable.vue, GpmbFunnel.vue, GpmbFilesPanel.vue (183), GpmbWorkflowModal.vue (109), gpmbShared.js (64) — tổng 3.492 dòng · Ngày lập: 24/12/2026 · chấm lại 25/12/2026 trên giao diện đã làm lại

> ⛔ **ĐỌC TRƯỚC KHI GIAO VIỆC.** `gpmb` là phân hệ có dữ liệu người dân (họ tên, CCCD, điện thoại, địa chỉ, tờ/thửa) và số tiền bồi thường.
> `CLAUDE.md` của kho, lệnh thường trực số 4, ghi: Antigravity chỉ làm docs/mockup non-PII và **không chạm** "module dân/gpmb/hrm/lương, PII, `.env`, `data/`".
> Tài liệu này không chứa dữ liệu thật, nhưng việc giao Antigravity viết lại mã giao diện `gpmb` là quyết định của HCTH, không phải của tài liệu này.
> Nếu vẫn giao: chỉ cho làm trên bản mẫu dữ liệu giả, không cấp tài khoản của hệ thống thật, không cho đọc `data/` hay ảnh chụp màn hình có dữ liệu thật.

## 1. Tóm tắt

- Số chức năng (dòng bảng mục 2): 65 · `/ui` đã Có: 65 · Một phần: 0 · Thiếu: 0 → mức phủ 100% (Có = 1, Một phần = 0,5) — chấm lại 26/12/2026 01:00
- Còn dở: dòng 33 (bỏ liên kết phiếu không hỏi xác nhận), dòng 64 (không sửa được ô ghi chú của mục danh mục).
- Đọc đúng các cờ quyền `edit`/`pii`/`money`/`pay` máy chủ trả; trường bị che ghi "Ẩn theo quyền", không chỗ nào tự ghép lại.
- Chưa thử trên màn hình vì bản mẫu chưa có dữ liệu tương ứng: liên kết "Mở phiếu" (dòng 31), thời điểm tải tệp (dòng 46).

### Dữ liệu mẫu trong `/ui`
Không còn `gpmbSample.js` và chế độ `?preview=sample`: mọi màn gọi API thật. Muốn thử thì dùng bản mẫu dữ liệu giả (`node platform-rust/scripts/ban-mau.mjs`, cổng 8180).

### Quy tắc quyền và che dữ liệu (áp cho mọi dòng ở mục 2)
Máy chủ là nơi duy nhất quyết định che/hiện. Giao diện **chỉ đọc cờ**, không tự suy ra, không tự ghép trường bị che từ nguồn khác.

| Nội dung | Điều kiện máy chủ (lấy từ `gpmb.rs`, `gpmb/cases.rs`) | Giao diện nhận được gì |
|---|---|---|
| Vào phân hệ | Có đúng một trong `gpmb.view` / `gpmb.manage` / `gpmb.finance`. **Quản trị `*` không tự có quyền.** | Thiếu quyền: mọi tuyến đọc trả 403 → hiện màn "chưa được cấp quyền", không hiện khung rỗng. |
| Cổng chung | Tài khoản hết hạn → 401; khách → 403 `details.code = GUEST_FORBIDDEN`; chưa đổi mật khẩu lần đầu → 403 `details.code = MUST_CHANGE_PASSWORD` | Nêu đúng lý do máy chủ trả (`error`). |
| Cờ mức phân hệ | `GET /api/gpmb/meta` → `perms { view, manage, finance, settings, teams[], restricted }` | `manage`: nút Thêm hồ sơ, tab Nhập Excel. `finance`: tab Tệp (cùng `perms.pii` của hồ sơ). `settings`: quyền sửa cấu hình (màn Cấu hình dùng `can_edit` của `GET /settings`). `restricted`: mặc định lọc "Tổ của tôi". |
| Cờ mức hồ sơ | `GET /api/gpmb/cases/{id}` → `perms { edit, pii, money, pay }`. `edit` = `gpmb.manage` + hồ sơ trong phạm vi Tổ (Tổ mình/Tổ mình quản lý, mình phụ trách, mình lập, hoặc chưa phân Tổ; tắt `restrict_team` thì mọi hồ sơ). `pii` = `edit`. `money` = `pay` = `gpmb.finance` hoặc `edit`. | Ẩn/hiện nút theo đúng 4 cờ này. Danh sách có `can_edit`, `pii_hidden` cho từng dòng. |
| Họ tên chủ sử dụng, địa chỉ giải tỏa (danh sách) | Chỉ khi `pii` | Thiếu quyền: `owners_text = ""`, `address = ""`, `pii_hidden = true`. Hiện "Ẩn theo quyền", không hiện "—" như thể chưa nhập. |
| Chủ sử dụng (chi tiết) | Chỉ khi `pii` | Thiếu quyền: mỗi người chỉ còn `id`, `role`, `role_name`, `full_name = "Chủ sử dụng N"` (nhãn thứ tự do máy chủ đặt), `has_id_number`, `has_phone` (đúng/sai). **Không có khóa** `id_number`, `phone`, `address`. Cờ tổng: `owners_pii_hidden = true`. |
| Số CCCD/giấy tờ, điện thoại, địa chỉ liên hệ | Chỉ khi `pii` | Như trên. Không đưa các giá trị này vào tiêu đề trang, URL, toast, console. |
| Số nhà, tên đường | Chỉ khi `pii` | `house_no`, `street` = `null`; `address = ""`. `quarter`, `ward` (+ `quarter_name`, `ward_name`) **vẫn trả** — khu phố/phường là quyết định có chủ ý. |
| Ô ghi chú tự do | Chỉ khi `pii` | `note`, `assets_note`, `issue_note`, `handover_note`, `enforce_note`, `tdc_note`, `tdc_wish1..3` = `null`; `steps[].note` = `null`. Ngày hoàn thành từng bước vẫn trả. |
| Tiền từng hồ sơ | Chỉ khi `money` | `comp_land`, `comp_assets`, `comp_support`, `comp_bonus`, `plan_note` = `null`; **không có khóa** `plan_total`, `payments`, `paid_total`, `remaining`; có `money_hidden = true`. Số/ngày quyết định phê duyệt phương án vẫn trả. |
| Tiền trong báo cáo | Chỉ `gpmb.finance` (cán bộ bồi thường không có `finance` cũng không thấy) | `money = false`; hàng và `total` không có `plan_total`, `paid_amount`; `columns` không có 2 cột đó. |
| Ô tìm `q` | Mọi người xem: mã hồ sơ, `tờ/thửa`. Họ tên, tên đường, số nhà: chỉ trên hồ sơ mà người gọi có `pii` | Gợi ý ô tìm phải nói đúng phạm vi (xem dòng 5). |
| Phiếu quy trình | `workflow.can_view` theo quyền module Quy trình | `title = null` khi không được xem phiếu. |
| Tệp hồ sơ | Xem/tải: `pii` hoặc `gpmb.finance`. Đính/xóa: `edit`. Tệp đang trình ký: không xóa được, kể cả quản trị (403). | Không bình luận, không đính kèm qua đường chung; phải qua `/api/gpmb/cases/{id}/files`. |
| Tài khoản ngân hàng | — | Phân hệ **không có** trường tài khoản ngân hàng. Lần chi trả chỉ gồm ngày, số tiền, số chứng từ, nội dung, người ghi nhận. Đừng thêm ô này. |

Mọi tuyến ghi (POST/PUT/DELETE) có kiểm CSRF; `api/client.js` của `/ui` đã gửi sẵn tiêu đề `X-Requested-With`. Nhật ký, sự kiện (`gpmb.case.updated`), thông báo của máy chủ chỉ mang mã hồ sơ.

## 2. Bảng chức năng (theo giao diện cũ)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 1 | Khung phân hệ | Kiểm quyền khi vào; thiếu quyền thì hiện màn khóa nêu rõ cần quyền gì | GET /api/gpmb/meta | **Có** | 403 → màn khóa (nêu `gpmb.view`/`manage`/`finance`, quản trị cũng phải được cấp riêng); nếu có `details.code` thì hiện nguyên câu máy chủ trả. Lỗi khác → băng lỗi + "Thử lại". `meta` còn trả `teams`, `catalogs` (11 danh mục), `options`, `projects` (từ phân hệ `ipm`), `kinds`, `statuses`, `recover_kinds`, `milestones`, `has_workflow`, `has_ipm`, `today`. |
| 2 | Khung phân hệ | Thanh tab: Hồ sơ · Báo cáo tiến độ · Nhập từ Excel (chỉ `perms.manage`) · Cấu hình; mỗi tab một đường dẫn riêng | — | **Có** | Tab có đường dẫn riêng `/gpmb`, `/gpmb/report`, `/gpmb/import` (chỉ `perms.manage`), `/gpmb/settings`; hồ sơ `/gpmb/cases/:id`. |
| 3 | Danh sách hồ sơ | 4 ô thống kê: Tổng hồ sơ, Đã kiểm đếm, Đã phê duyệt phương án, Đã bàn giao mặt bằng (kèm % diện tích); bấm ô để lọc danh sách theo mốc tương ứng | GET /api/gpmb/report?project_id= | **Có** | 4 ô là nút: bấm để lọc theo mốc (bỏ các lọc khác trừ dự án, gồm cả lọc Tổ để danh sách khớp số). |
| 4 | Danh sách hồ sơ | Nút nhanh "N hồ sơ vướng mắc", "N hồ sơ quá hạn chi trả" (chỉ hiện khi N > 0) | GET /api/gpmb/report | **Có** | `total.blocked` → lọc `status=blocked`; `total.overdue_payment` → lọc `overdue=1`. |
| 5 | Danh sách hồ sơ | Tìm theo từ khóa (gõ là tìm, trễ ~400 ms) | GET /api/gpmb/cases?q= | **Có** | Phạm vi tìm do máy chủ giới hạn theo quyền (xem bảng quyền). Gợi ý ô tìm: không có `manage` → "mã hồ sơ, tờ/thửa"; có `manage` + `restricted` → thêm "chủ sử dụng, địa chỉ (hồ sơ trong Tổ)". |
| 6 | Danh sách hồ sơ | Lọc theo dự án | GET /api/gpmb/cases?project_id= | **Có** | Lựa chọn từ `meta.projects[] { id, label }`. Đổi dự án thì tải lại cả ô thống kê. |
| 7 | Danh sách hồ sơ | Lọc theo Tổ phụ trách: Tất cả · Tổ của tôi · từng Tổ · Chưa phân Tổ | GET /api/gpmb/cases?team=mine\|none\|<id> | **Có** | "Tổ của tôi" chỉ hiện khi `meta.perms.teams` không rỗng. Mặc định `mine` khi `meta.perms.restricted`. Bỏ tham số (hoặc giá trị không phải số) = tất cả. |
| 8 | Danh sách hồ sơ | Lọc theo trạng thái | GET /api/gpmb/cases?status= | **Có** | `meta.statuses`: `open` Đang thực hiện, `blocked` Vướng mắc, `done` Hoàn thành, `stopped` Dừng, bảo lưu. |
| 9 | Danh sách hồ sơ | Lọc theo mốc tiến độ: "đã đạt" hoặc "chưa đạt" từng mốc | GET /api/gpmb/cases?milestone=<mốc>\|!<mốc> | **Có** | 7 mốc trong `meta.milestones`: `notice`, `kiem_dem`, `niem_yet`, `phe_duyet`, `chi_tra`, `thu_hoi`, `ban_giao`. Dấu `!` đứng trước = chưa đạt. Máy chủ còn nhận `step=<mã bước>\|_none` (lọc theo bước hoàn thành gần nhất); `/ui` có ô lọc này. |
| 10 | Danh sách hồ sơ | Ô chọn "Tôi phụ trách" | GET /api/gpmb/cases?officer=me | **Có** | |
| 11 | Danh sách hồ sơ | Ô chọn "Quá hạn chi trả" | GET /api/gpmb/cases?overdue=1 | **Có** | Quá hạn = đã có ngày QĐ phê duyệt phương án, chưa chi lần nào, quá `options.payment_days` ngày, hồ sơ không ở trạng thái `stopped`. |
| 12 | Danh sách hồ sơ | Bảng hồ sơ: mã + mã dự án; chủ sử dụng + loại đối tượng; địa chỉ giải tỏa; tờ/thửa; diện tích + hình thức thu hồi + loại đất; Tổ + cán bộ; bước đã hoàn thành + thanh %; trạng thái + loại vướng mắc + nhãn "Quá hạn chi trả" | GET /api/gpmb/cases | **Có** | Trường mỗi dòng: `id, code, project_id, project_code, kind, kind_name, owners_text, address, map_sheet, parcel_no, land_type_name, recover_kind, recover_area, team_dept_id, team_name, officer_id, officer_name, status, status_name, issue_type_name, last_step {code,no,name,date}, next_step, pct, milestones, overdue_payment, can_edit, pii_hidden`. `pii_hidden = true` → cột chủ sử dụng/địa chỉ ghi "Ẩn theo quyền". Sắp theo dự án rồi mã (máy chủ cố định). |
| 13 | Danh sách hồ sơ | Phân trang phía máy chủ + tổng số hồ sơ | GET /api/gpmb/cases?page=&size= | **Có** | Trả `{ total, page, size, items }`. `size` mặc định 50, máy chủ kẹp 10–500. Cũ dùng 50/trang, `/ui` dùng 25/trang. |
| 14 | Danh sách hồ sơ | Bộ lọc, trang đang xem nằm trên URL (gửi liên kết cho đồng nghiệp, quay lại giữ nguyên bộ lọc) | — | **Có** | URL giữ `project_id, team, status, milestone, step, officer, overdue, page`; từ khóa `q` cố ý không lên URL. Giá trị lạ bị bỏ. |
| 15 | Danh sách hồ sơ | Bấm một dòng để mở chi tiết hồ sơ | GET /api/gpmb/cases/{id} | **Có** | `/ui` mở ngăn kéo; hỗ trợ `?case=<id>`. URL chỉ chứa id. |
| 16 | Danh sách hồ sơ | Nút "Thêm hồ sơ" (chỉ `meta.perms.manage`), điền sẵn dự án đang lọc | POST /api/gpmb/cases | **Có** | Chưa có dự án nào (`meta.projects` rỗng) → báo "chưa có dự án trong phân hệ Dự án đầu tư", không mở biểu mẫu. |
| 17 | Biểu mẫu hồ sơ | Nhập dự án (bắt buộc), mã hồ sơ (để trống thì tự sinh theo mã dự án), loại đối tượng | POST /api/gpmb/cases · PUT /api/gpmb/cases/{id} | **Có** | `project_id`, `code` (≤40), `kind` (`household`/`organization`). Trùng mã trong dự án → 409. Tạo xong trả `{ id, code }`. Đổi dự án khi sửa cần quyền cấu hình. |
| 18 | Biểu mẫu hồ sơ | Danh sách chủ sử dụng đất, nhiều người: thêm/bỏ dòng; họ tên (bắt buộc), vai trò, số CCCD/giấy tờ, điện thoại, địa chỉ liên hệ | (trong thân POST/PUT) `owners[]` | **Có** | Tối đa 30 người, ít nhất 1. `full_name` ≤200; `role` từ `catalogs.owner_roles` (người đầu `owner`, người sau mặc định `co_owner`); `id_number` 6–20 chữ/số không dấu cách; `phone` 6–20 ký tự số và `+ .()-`; `address` ≤300. Lỗi máy chủ dạng "Người thứ N: …". Tắt tự điền của trình duyệt. Gửi `owners` khi sửa = thay toàn bộ danh sách. Kèm dòng nhắc: thông tin cá nhân, không vào thông báo/nhật ký. |
| 19 | Biểu mẫu hồ sơ | Địa chỉ giải tỏa: số nhà, tên đường, khu phố, phường | (thân POST/PUT) | **Có** | `house_no` ≤50, `street` ≤200, `quarter`/`ward` chọn từ `catalogs.quarters`/`wards`. |
| 20 | Biểu mẫu hồ sơ | Thửa đất, thu hồi: số tờ, số thửa, loại đất, tình trạng pháp lý, diện tích thửa, diện tích thu hồi, hình thức thu hồi; báo lỗi ngay khi diện tích thu hồi lớn hơn diện tích thửa | (thân POST/PUT) | **Có** | `map_sheet`, `parcel_no` ≤20; `land_type`, `legal_status` từ danh mục; `recover_kind` `full`/`partial`; máy chủ cũng chặn thu hồi > thửa (400). |
| 21 | Biểu mẫu hồ sơ | Tài sản trên đất (chọn nhiều) + mô tả tài sản | (thân POST/PUT) `assets[]`, `assets_note` | **Có** | `assets` là mảng mã từ `catalogs.asset_types`, tối đa 30. `assets_note` ≤2000 (ô tự do, bị che với người thiếu `pii`). |
| 22 | Biểu mẫu hồ sơ | Phân công Tổ phụ trách, cán bộ phụ trách; ghi chú | (thân POST/PUT) `team_dept_id`, `officer_id`, `note` · danh bạ: GET /api/directory/users (Node, proxy) | **Có** | Thêm mới: mặc định Tổ của mình (khi `perms.teams` có đúng 1 Tổ), cán bộ = chính mình. Cán bộ mới được giao sẽ nhận thông báo (không kèm tên dân). Danh bạ lỗi → khóa ô chọn, vẫn giữ giá trị cũ. |
| 23 | Biểu mẫu hồ sơ | Cảnh báo trùng tờ/thửa trong cùng dự án và cho phép "Vẫn lưu" | POST/PUT … với `allow_duplicate_parcel: true` | **Có** | Máy chủ trả 409, `details { code: "DUP_PARCEL", cases: [mã…] }`. Khi sửa chỉ gửi `map_sheet`/`parcel_no`/`project_id` nếu thật sự đổi, kẻo bị hỏi lại mỗi lần lưu. |
| 24 | Chi tiết hồ sơ | Đầu trang: mã hồ sơ, trạng thái, nhãn quá hạn chi trả, loại đối tượng, Tổ, cán bộ; đường dẫn về danh sách của dự án | GET /api/gpmb/cases/{id} | **Có** | Đầu ngăn chi tiết có Tổ, cán bộ và liên kết "Hồ sơ của dự án". |
| 25 | Chi tiết hồ sơ | Đổi trạng thái hồ sơ; khi "Vướng mắc" chọn loại vướng mắc + nội dung, hướng xử lý | PUT /api/gpmb/cases/{id} `{ status, issue_type, issue_note }` | **Có** | Nút theo `perms.edit`. `issue_type` chỉ hiện khi `blocked` (bỏ trống thì máy chủ đặt `KHAC`); `issue_note` hiện khi `blocked` hoặc `stopped`, ≤3000. |
| 26 | Chi tiết hồ sơ | Sửa hồ sơ (mở lại biểu mẫu với dữ liệu hiện có) | PUT /api/gpmb/cases/{id} | **Có** | `perms.edit`. 403: "ngoài phạm vi Tổ phụ trách hoặc chưa được cấp quyền". |
| 27 | Chi tiết hồ sơ | Xóa hồ sơ (có xác nhận) | DELETE /api/gpmb/cases/{id} | **Có** | `perms.edit`. Hồ sơ đã có chi trả → 400, gợi ý chuyển "Dừng, bảo lưu". Xóa mềm. |
| 28 | Chi tiết · Thông tin | Bảng chủ sử dụng đất: họ tên, vai trò; cột CCCD, điện thoại, địa chỉ chỉ khi được xem; dòng chú thích khi bị ẩn | GET /api/gpmb/cases/{id} → `owners[]` | **Có** | Dựa vào `perms.pii` / `owners_pii_hidden`. Khi ẩn: hiện nhãn "Chủ sử dụng N" máy chủ trả + "Đã có/Chưa có số giấy tờ", "Đã có/Chưa có số điện thoại" từ `has_id_number`, `has_phone`. |
| 29 | Chi tiết · Thông tin | Thẻ dự án, địa chỉ giải tỏa, tờ/thửa, loại đất, diện tích thửa/thu hồi, pháp lý, tài sản, Tổ, cán bộ, vướng mắc, ghi chú, người lập | (cùng lời gọi) | **Có** | Trường tên hiển thị máy chủ dựng sẵn: `kind_name, status_name, land_type_name, legal_status_name, quarter_name, ward_name, tdc_form_name, tdc_status_name, handover_status_name, issue_type_name, team_name, officer_name, created_by_name`, `project { code, name, label }`. Địa chỉ ẩn → ghi "Số nhà, tên đường ẩn theo quyền" + khu phố/phường. Ô ghi chú là `null` thì ẩn dòng, kèm một câu "ẩn theo quyền" cho cả khối. |
| 30 | Chi tiết · Thông tin | Thẻ tiến độ: x/y bước, thanh %, bước hoàn thành gần nhất (kèm ngày), bước tiếp theo, 7 mốc đạt/chưa đạt | (cùng lời gọi) → `progress` | **Có** (đặt ở tab Tiến trình) | `progress { done_count, step_count, pct, last_step, next_step, milestones }`. Mốc `phe_duyet`, `chi_tra`, `ban_giao` còn tự đạt khi có QĐ phê duyệt / đã chi trả / có ngày bàn giao. |
| 31 | Chi tiết · Thông tin | Thẻ phiếu quy trình bồi thường: mã phiếu, số bộ đếm, tiêu đề, bước hiện tại, nút "Mở phiếu" | (cùng lời gọi) → `workflow` | **Có** | Có liên kết "Mở phiếu" khi `can_view`. Bản mẫu chưa có hồ sơ nào gắn phiếu nên chưa thử trên màn hình. |
| 32 | Chi tiết · Thông tin | Liên kết / đổi phiếu quy trình: hộp tìm theo mã, bộ đếm, tiêu đề; ô chọn "Mọi quy trình"; bấm "Chọn" | GET /api/gpmb/wf-jobs?q=&all=1 · PUT /api/gpmb/cases/{id}/workflow `{ job_id }` | **Có** | Chỉ hiện khi `perms.edit` và `meta.has_workflow`. Danh sách tối đa 40 phiếu, đã lọc theo quyền xem phiếu: `id, code, counter_no, title, status, template_name, step_name, linked_case` (mã hồ sơ đang gắn phiếu đó). Mặc định chỉ phiếu thuộc quy trình bồi thường; `all=1` = mọi quy trình. Phiếu đang gắn → khóa nút. 403 nếu không xem được phiếu. |
| 33 | Chi tiết · Thông tin | Bỏ liên kết phiếu quy trình (có xác nhận) | PUT /api/gpmb/cases/{id}/workflow `{ job_id: null }` | **Có** — `GpmbWorkflowModal.vue` mở `ConfirmModal` trước khi bỏ liên kết, nút xác nhận là "Bỏ liên kết" (nền đỏ); chấm lại 26/12/2026 01:00 | `perms.edit`. |
| 34 | Chi tiết · Tiến trình | Bảng các bước: số, tên, nhãn "Mốc báo cáo", ngày hoàn thành, ghi chú | GET /api/gpmb/cases/{id} → `steps[]` | **Có** | `steps[] { code, no, name, milestone?, done_date, note }`; danh mục mặc định 22 bước (đánh số tới 20, có bước 7.1, 7.1.1, 7.2 và một bước không số). `note = null` khi thiếu `pii`. |
| 35 | Chi tiết · Tiến trình | Ghi nhận nhanh "Hoàn thành hôm nay" cho một bước | PUT /api/gpmb/cases/{id}/steps/{mã bước} `{ done_date }` | **Có** (qua hộp thoại, ngày mặc định hôm nay) | `perms.edit`. Mã bước phải mã hóa URL. Bước không còn trong danh mục → 404. Lưu ý: PUT ghi đè cả `note`; gửi thiếu `note` là xóa ghi chú cũ. |
| 36 | Chi tiết · Tiến trình | Cập nhật một bước: ngày hoàn thành (không sau hôm nay), ghi chú; bỏ trống ngày = bỏ hoàn thành | PUT /api/gpmb/cases/{id}/steps/{mã bước} `{ done_date, note }` | **Có** (bỏ hoàn thành là nút riêng có xác nhận) | `note` ≤2000. Ngày sau hôm nay → 400. Dùng `meta.today` làm mốc "hôm nay". |
| 37 | Chi tiết · Phương án | Xem phương án: bồi thường về đất, tài sản, hỗ trợ, thưởng tiến độ, tổng; số + ngày QĐ phê duyệt; ghi chú | GET /api/gpmb/cases/{id} | **Có** | `money_hidden = true` → chỉ hiện QĐ phê duyệt + câu "giá trị phương án, chi trả chỉ hiển thị với cán bộ phụ trách hoặc người có quyền tài chính". Không hiện số 0 thay cho số bị ẩn. |
| 38 | Chi tiết · Phương án | Cập nhật phương án (tổng tự cộng khi gõ) | PUT /api/gpmb/cases/{id}/plan | **Có** | `perms.edit` (người chỉ có `finance` xem được tiền nhưng không sửa phương án). Thân: `comp_land, comp_assets, comp_support, comp_bonus` (số nguyên đồng ≥0), `plan_decision_no` ≤100, `plan_decision_date` (không sau hôm nay), `plan_note` ≤2000. |
| 39 | Chi tiết · Phương án | Bảng chi trả từng lần: ngày, số tiền, chứng từ, nội dung, người ghi nhận | GET /api/gpmb/cases/{id} → `payments[]` | **Có** | `payments[] { id, pay_date, amount, voucher_no, content, created_by_name }`. Chỉ có khi `perms.money`. |
| 40 | Chi tiết · Phương án | Ghi nhận một lần chi trả (số tiền điền sẵn = số còn lại) | POST /api/gpmb/cases/{id}/payments `{ pay_date, amount, voucher_no, content }` | **Có** | `perms.pay`. `amount` ≥1; `pay_date` không sau hôm nay; tổng chi vượt phương án (khi phương án > 0) → 400 kèm số còn lại. `voucher_no` ≤100, `content` ≤1000. |
| 41 | Chi tiết · Phương án | Xóa một lần chi trả (có xác nhận) | DELETE /api/gpmb/payments/{pid} | **Có** | `perms.pay`. Xóa mềm, có ghi nhật ký. |
| 42 | Chi tiết · Phương án | Tình hình chi trả: đã chi, còn lại, thanh %, cảnh báo quá hạn N ngày | GET /api/gpmb/cases/{id} → `paid_total, remaining, overdue_payment` | **Có** | N = `meta.options.payment_days`. |
| 43 | Chi tiết · TĐC, bàn giao | Tái định cư: xem + cập nhật hình thức, 3 nguyện vọng, trạng thái, số/ngày QĐ bố trí, ngày bàn giao, ghi chú | PUT /api/gpmb/cases/{id} | **Có** | `perms.edit`. `tdc_form`, `tdc_status` từ danh mục; `tdc_wish1..3` ≤300; `tdc_note` ≤2000. Nguyện vọng + ghi chú bị che khi thiếu `pii` → ghi "Ẩn theo quyền". |
| 44 | Chi tiết · TĐC, bàn giao | Bàn giao mặt bằng: xem + cập nhật trạng thái, ngày, số biên bản, diện tích đã bàn giao (gợi ý diện tích thu hồi), ghi chú | PUT /api/gpmb/cases/{id} | **Có** | Có `handover_date` mà chưa có trạng thái → máy chủ tự đặt "Đã bàn giao toàn bộ" (`TB`); đừng gửi `handover_status` rỗng. |
| 45 | Chi tiết · TĐC, bàn giao | Cưỡng chế thu hồi đất: bật/tắt; số/ngày QĐ, ngày thực hiện, ghi chú (chỉ hiện khi bật) | PUT /api/gpmb/cases/{id} | **Có** | `enforce` (đúng/sai), `enforce_decision_no`, `enforce_decision_date`, `enforce_date`, `enforce_note`. |
| 46 | Chi tiết · Tệp hồ sơ | Tab "Tệp hồ sơ (N)": danh sách tệp, người tải, thời điểm; bấm để xem/tải về | GET /api/files?entity=gpmb_case&entity_id={id} (Node, proxy) | **Có** | Đã thêm thời điểm tải lên (`created_at`). Bản mẫu chưa có tệp nên chưa thử trên màn hình. |
| 47 | Chi tiết · Tệp hồ sơ | Tải lên một hoặc nhiều tệp | POST /api/files (Node, proxy — tải lên) rồi POST /api/gpmb/cases/{id}/files `{ file_ids }` | **Có** | `perms.edit`. Hai bước: tải lên kho tệp chung để lấy id, sau đó gắn vào hồ sơ (tối đa 50 id/lần; chỉ gắn được tệp do chính mình vừa tải và chưa gắn đâu). Trả `{ attached }`. `/ui`: `GpmbFilesPanel.vue` tải qua `api.upload` rồi gắn vào hồ sơ. |
| 48 | Chi tiết · Tệp hồ sơ | Xóa một tệp khỏi hồ sơ (có xác nhận) | DELETE /api/gpmb/cases/{id}/files/{fid} | **Có** | `perms.edit`. Tệp đã khóa để trình ký → 403 "không xóa được". |
| 49 | Nhập từ Excel | Màn nhập: chọn dự án (bắt buộc), chọn tệp .xlsx; hướng dẫn cột bắt buộc | — | **Có** | Tab riêng; nêu cột bắt buộc trước khi tải tệp. Giới hạn phía trình duyệt 3,5 MB (máy chủ 5 MB; tệp chạy bản mẫu build cũ còn chặn ở 2 MB). |
| 50 | Nhập từ Excel | Tải tệp mẫu | GET /api/gpmb/import/template | **Có** (nút nằm trong hộp thoại Nhập Excel) | Tệp `mau-nhap-ho-so-gpmb.xlsx`, 19 cột, 1 dòng ví dụ. |
| 51 | Nhập từ Excel | Xem trước: 4 ô đếm (tổng dòng, hợp lệ, trùng tờ/thửa, lỗi); cột đã nhận / cột thiếu; bảng từng dòng kèm lỗi, cảnh báo, nhãn trùng | POST /api/gpmb/import/preview `{ project_id, file_b64 }` | **Có** | Gửi tệp dạng chuỗi base64 (data URL cũng được). Trả `{ sheet, header_row, mapped[{key,label,column}], missing[], counts{total,ok,duplicate,error}, rows[{row, errors[], warnings[], duplicate: "db"\|"file"\|null, dup_with, data{…}}] }`, tối đa 3.000 dòng. `data.owners[]` có cả `id_number`, `phone` đọc từ tệp — **bảng xem trước chỉ hiện họ tên**, không hiện, không ghi log hai trường này. Đổi dự án hoặc đổi tệp → xóa kết quả xem trước. |
| 52 | Nhập từ Excel | Nhập: ô chọn "Nhập cả dòng trùng tờ/thửa"; xác nhận số hồ sơ sẽ nhập; báo kết quả rồi về danh sách dự án đó | POST /api/gpmb/import/commit `{ project_id, file_b64, include_duplicates }` | **Có** | Hỏi xác nhận, nhập xong về danh sách của dự án vừa nhập. Đã thử bằng phản hồi giả, không ghi dữ liệu vào bản mẫu. |
| 53 | Báo cáo tiến độ | Chọn dự án (hoặc tất cả) | GET /api/gpmb/report?project_id= | **Có** | Ai có quyền xem phân hệ đều xem được báo cáo (không chứa thông tin người dân). |
| 54 | Báo cáo tiến độ | 4 ô tổng: tổng hồ sơ; đã bàn giao; diện tích đã bàn giao/tổng (m², %); đã chi trả/giá trị phương án — hoặc số hồ sơ vướng mắc khi không được xem tiền | (cùng lời gọi) → `total`, `money` | **Có** | `total { total, counted, listed, approved, paid, handed, blocked, area_total, area_handed, area_pct, recovered_decision, overdue_payment, plan_total*, paid_amount* }` (* chỉ khi `money`). |
| 55 | Báo cáo tiến độ | Thẻ từng dự án: phễu 6 chặng (kiểm đếm → niêm yết → phê duyệt → chi trả → QĐ thu hồi → bàn giao) dạng thanh x/tổng + thanh % diện tích; nhãn vướng mắc kèm phân loại; nhãn quá hạn chi trả | (cùng lời gọi) → `rows[]` | **Có** | `GpmbFunnel.vue`: thanh 6 chặng x/tổng + % diện tích, nhãn vướng mắc kèm phân loại, quá hạn chi trả. |
| 56 | Báo cáo tiến độ | Bảng tổng hợp theo dự án (mỗi dự án một dòng, cột do máy chủ định nghĩa) | (cùng lời gọi) → `columns[]`, `rows[]` | **Có** | `GpmbReportTable.vue`: bảng ngang theo `columns`, có dòng tổng cộng. |
| 57 | Báo cáo tiến độ | Bảng theo Tổ phụ trách (chỉ khi đang lọc một dự án) | (cùng lời gọi) → `teams[]` | **Có** (dạng thẻ) | Hàng: `team_id, team` + cùng các số như dự án; có dòng "Chưa phân Tổ". |
| 58 | Báo cáo tiến độ | Xuất Excel báo cáo | GET /api/gpmb/report?format=xlsx&project_id= | **Có** | Tệp `bao-cao-tien-do-gpmb.xlsx`; lọc 1 dự án có Tổ → 2 trang tính. Cột tiền theo quyền `finance`. Máy chủ ghi nhật ký lượt xuất. |
| 59 | Báo cáo tiến độ | In báo cáo: tiêu đề cơ quan, tên báo cáo, ngày lập; ẩn thanh điều hướng và bộ lọc khi in | — (in của trình duyệt) | **Có** | Nút "In báo cáo" mở xem trước A4 ngang (`components/print`): tên cơ quan, tên báo cáo, ngày lập, bảng theo dự án (+ theo Tổ khi lọc một dự án), 2 ô ký. |
| 60 | Báo cáo tiến độ | Câu chú thích khi số tiền bị ẩn | → `money = false` | **Có** | |
| 61 | Cấu hình | Xem tham số kèm căn cứ: giới hạn theo Tổ, các Tổ bồi thường, số ngày cảnh báo quá hạn chi trả, thời gian niêm yết, thông báo thu hồi đất nông nghiệp / phi nông nghiệp | GET /api/gpmb/settings | **Có** | Trả `{ catalogs[], options, options_basis, milestones, teams[], departments[], can_edit }`. Mặc định: `restrict_team` bật, 30 / 30 / 90 / 180 ngày. Cũ có băng nhắc "giá trị mặc định, cần Phòng HCTH, Tổ Pháp chế xác nhận" — nên giữ. |
| 62 | Cấu hình | Sửa tham số: bật/tắt giới hạn theo Tổ, chọn các Tổ bồi thường (nhiều phòng/tổ), 4 số ngày | PUT /api/gpmb/settings/options | **Có** | Nút theo `can_edit`. Thân: `restrict_team` (đúng/sai), `team_dept_ids` (mảng id từ `departments[]`; rỗng/null = dùng các Tổ có mã TOBT1–TOBT4), `payment_days`, `listing_days` (0–365), `notice_days_agri`, `notice_days_nonagri` (0–730). Lưu xong phải nạp lại `meta`. |
| 63 | Cấu hình | Xem 11 danh mục: các bước tiến trình, loại đất, tình trạng pháp lý, tài sản trên đất, vai trò người sử dụng đất, hình thức TĐC, trạng thái TĐC, trạng thái bàn giao, loại vướng mắc, khu phố, phường; nhãn "Mặc định" / "Đã tùy chỉnh"; căn cứ | GET /api/gpmb/settings → `catalogs[]` | **Có** (chọn danh mục bằng ô chọn, mỗi lần xem một danh mục) | `catalogs[] { key, label, basis, stepList, items[], customized }`. Danh mục bước: `items[] { code, no, name, milestone? }`; danh mục khác: `{ code, name, note? }`. |
| 64 | Cấu hình | Sửa một danh mục: thêm dòng, xóa dòng, đưa lên/xuống, sửa mã, tên, ghi chú; với danh mục bước: số bước + chọn mốc báo cáo | PUT /api/gpmb/settings/catalogs/{key} `{ items }` | **Có** — `GpmbSettingsTab.vue` có ô nhập "Ghi chú" (tối đa 500) cho mục của danh mục không phải bước, cột "Ghi chú" trong bảng đã lưu; đã thử trên bản mẫu: nhập, lưu, hiện lại đúng; chấm lại 26/12/2026 01:00 | `can_edit`. 1–200 mục; tên bắt buộc; mã bắt buộc (riêng danh mục bước để trống thì máy chủ tự sinh); mã không trùng; mỗi mốc báo cáo chỉ gắn một bước. Trả `{ ok, items }`. Nhắc người dùng: không đổi mã của bước đã dùng vì ngày hoàn thành lưu theo mã. Lỗi máy chủ dạng "Dòng N: …". |
| 65 | Cấu hình | Khôi phục một danh mục về mặc định (có xác nhận) | DELETE /api/gpmb/settings/catalogs/{key} | **Có** | Chỉ hiện với danh mục `customized`. Với danh mục bước: ngày hoàn thành của các bước trùng mã vẫn giữ. |

## 3. Màn hình và bố cục nên có

1. **Màn khóa quyền** — khi `GET /meta` trả 403: biểu tượng khóa, câu giải thích cần quyền riêng (kể cả quản trị), nút Thử lại. Không hiện bất kỳ khung dữ liệu nào phía sau.
2. **Khung phân hệ** — tiêu đề, thanh tab có đường dẫn con: Hồ sơ · Báo cáo tiến độ · Nhập từ Excel (chỉ `perms.manage`) · Cấu hình. Nút chính bên phải thay theo tab (Thêm hồ sơ / Xuất Excel, In / —).
3. **Hồ sơ (danh sách)** — hàng 4 ô thống kê bấm được; hàng nút nhanh vướng mắc/quá hạn; thanh lọc (ô tìm, dự án, Tổ, trạng thái, mốc tiến độ, 2 ô chọn); bảng hồ sơ; chân bảng có tổng số + phân trang. Trạng thái rỗng phân biệt: chưa có dự án / chưa có hồ sơ / không khớp bộ lọc.
4. **Biểu mẫu hồ sơ (hộp thoại rộng)** — 5 khối: Dự án, hồ sơ · Chủ sử dụng đất (danh sách lặp) · Địa chỉ giải tỏa · Thửa đất, thu hồi · Phân công. Băng cảnh báo trùng tờ/thửa với 2 nút "Quay lại sửa" / "Vẫn lưu".
5. **Chi tiết hồ sơ** (trang riêng `/gpmb/cases/:id` hoặc ngăn kéo rộng, nhưng phải có đường dẫn) — đầu trang: mã, trạng thái, nhãn quá hạn, nút Trạng thái · Sửa · Xóa (theo `perms.edit`). Năm tab:
   - **Thông tin hồ sơ**: chủ sử dụng; địa chỉ, thửa đất; phân công; cột phụ: thẻ tiến độ tóm tắt + thẻ phiếu quy trình (Mở phiếu · Liên kết/Đổi phiếu · Bỏ liên kết).
   - **Tiến trình (x/y)**: thanh tiến độ, 7 mốc, danh sách bước có nút Ghi nhận / Sửa / Bỏ hoàn thành.
   - **Phương án, chi trả**: các khoản phương án + QĐ phê duyệt; bảng chi trả; khối tình hình chi trả. Có trạng thái "ẩn theo quyền".
   - **Tái định cư, bàn giao**: 3 thẻ Tái định cư · Bàn giao mặt bằng · Cưỡng chế, mỗi thẻ một nút Cập nhật.
   - **Tệp hồ sơ (N)** (chỉ khi `perms.pii` hoặc `meta.perms.finance`): danh sách tệp, nút Tải lên, nút xóa từng tệp.
6. **Hộp chọn phiếu quy trình** — ô tìm, ô chọn "Mọi quy trình", danh sách phiếu (mã, bộ đếm, tiêu đề, tên quy trình, bước hiện tại, "đã gắn hồ sơ …"), nút Chọn.
7. **Các hộp thoại nhỏ** — cập nhật bước; phương án; ghi nhận chi trả; trạng thái, vướng mắc; tái định cư; bàn giao; cưỡng chế; các hộp xác nhận xóa.
8. **Nhập từ Excel** — bước 1: chọn dự án + tệp, nút Tải tệp mẫu, Xem trước; bước 2: 4 ô đếm, dòng "cột đã nhận / cột thiếu", bảng xem trước từng dòng; bước 3: ô chọn nhập cả dòng trùng + nút Nhập hồ sơ.
9. **Báo cáo tiến độ** — chọn dự án; 4 ô tổng; lưới thẻ dự án có thanh phễu; bảng tổng hợp theo dự án; bảng theo Tổ (khi lọc một dự án); nút Xuất Excel, In; bố cục in có tiêu đề cơ quan.
10. **Cấu hình** — băng nhắc "giá trị mặc định cần xác nhận"; thẻ Tham số (nút Sửa); lưới 11 thẻ danh mục (nhãn Mặc định/Đã tùy chỉnh, nút Sửa, nút Khôi phục); hộp sửa danh mục dạng bảng có thêm/xóa/lên/xuống.

Nguyên tắc chung khi dựng: mọi nút thao tác ẩn theo cờ máy chủ; trường bị che hiển thị "Ẩn theo quyền" chứ không để trống; không đưa tên, CCCD, điện thoại, địa chỉ, số tiền vào URL, tiêu đề trang, toast, console.

## 4. Base / Lark có mà hệ thống CHƯA có (cả máy chủ lẫn giao diện)

### Chấm lại 28/12/2026 11:02

| Mục | Trạng thái | Ghi chú |
|---|---|---|
| Cảnh báo hạn niêm yết | **Xong** | Nút "Cảnh báo hạn" và dải cảnh báo trong hồ sơ. |
| Nhắc hạn tự động | **Xong** | Thông báo trong hệ thống 07:50 hằng ngày; không gửi thư. |
| Xuất danh sách hồ sơ ra Excel | **Xong** | Nút "Xuất danh sách", lược cột theo quyền. |
| Xem lịch sử thay đổi | **Xong** | Thẻ "Lịch sử" trong hồ sơ. |
| Thao tác hàng loạt | **Xong** | Chọn nhiều hồ sơ: phân Tổ, cán bộ, ghi một bước. |
| In/soạn văn bản từ hồ sơ | **Xong** | Nút "Soạn từ mẫu Word": điền dữ liệu hồ sơ vào mẫu .docx người dùng tải lên. |
| Trao đổi nội bộ trong hồ sơ | **Không làm** | Cố ý tắt để tên, số giấy tờ không trôi vào bình luận và thông báo. |
| Lọc theo bước hoàn thành | **Xong** | Đã có sẵn trên giao diện trước đợt này; chỉ chấm lại. |

*Bảng bên dưới là bản đối chiếu cũ, giữ để tra cứu.*

**Base không có phân hệ tương ứng** (`doi-chieu-base-E-rieng.md` xác nhận: đây là phân hệ đặc thù của Ban, chuẩn hoàn thiện = đủ tuyến của bản Node + đúng nghiệp vụ). Tài liệu Lark duy nhất liên quan là `docs/lark/shell-ui-pii-modules.md` §2.4 và `mockups/gpmb.html` — chỉ là vỏ bố cục không dữ liệu (thanh 21 bước, 5 tab chi tiết gồm cả "Tệp hồ sơ"), không thêm chức năng nào ngoài bảng mục 2.

Điểm còn thiếu so với nghiệp vụ, thấy được trong mã (cả máy chủ lẫn giao diện đều chưa có):

| Chức năng | Nguồn (Base app / Lark) | Mức cần | Ghi chú |
|---|---|---|---|
| Cảnh báo hạn niêm yết dự thảo và hạn thông báo thu hồi đất | Không có ở Base/Lark — suy từ tham số của chính phân hệ | Cao | `listing_days`, `notice_days_agri`, `notice_days_nonagri` được lưu và hiển thị nhưng không tuyến nào dùng để tính cảnh báo; chỉ `payment_days` có cờ `overdue_payment`. |
| Nhắc hạn tự động (thông báo/thư khi quá hạn chi trả) | Không có ở Base/Lark | Vừa | Máy chủ chỉ tính cờ khi có người mở danh sách; không thấy tác vụ định kỳ cho `gpmb` (cần kiểm phía Node). |
| Xuất danh sách hồ sơ ra Excel | Không có ở Base/Lark | Vừa | Chỉ xuất được báo cáo tổng hợp. Nếu làm phải lược cột theo quyền như danh sách. |
| Xem lịch sử thay đổi của một hồ sơ | Không có ở Base/Lark | Vừa | Nhật ký có ghi (chỉ mã hồ sơ + tên trường đổi) nhưng phân hệ không có tuyến đọc lại theo hồ sơ. |
| Thao tác hàng loạt (phân Tổ/cán bộ, ghi nhận một bước cho nhiều hồ sơ) | Không có ở Base/Lark | Vừa | Mọi tuyến ghi đều theo từng hồ sơ; dự án vài trăm hộ sẽ phải bấm từng cái. |
| In/soạn văn bản từ hồ sơ (biên bản, giấy xác nhận, thông báo) | Không có ở Base/Lark | Thấp | Phân hệ không có tuyến sinh tệp văn bản theo hồ sơ. |
| Trao đổi nội bộ trong hồ sơ | Base có bình luận ở hầu hết ứng dụng | Thấp | Cố ý tắt (`can_comment = false`) để tên/CCCD không trôi vào bình luận và thông báo. Không nên bật. |

Lưu ý về tài liệu nguồn: `doi-chieu-base-E-rieng.md` (15/12/2026) còn ghi nhập Excel, xuất báo cáo .xlsx và `wf-jobs` là "Proxy-Node"; mã hiện tại (`gpmb.rs`, `gpmb/cases.rs`) đã phục vụ cả ba bằng Rust.

## 5. Việc còn lại

1. Dòng 33: thêm xác nhận trước khi bỏ liên kết phiếu quy trình.
2. Dòng 64: thêm ô "Ghi chú" khi sửa danh mục (trừ danh mục bước) và cột tương ứng khi xem.

Sau đó là các mục ở mục 4 (cần máy chủ) và rà lại với tài khoản chỉ có `gpmb.view` (bản mẫu chưa có vai này).
