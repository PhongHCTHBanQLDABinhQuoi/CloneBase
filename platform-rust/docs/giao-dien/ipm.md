# Giao diện `ipm` — Dự án đầu tư (vốn, gói thầu, hợp đồng, giải ngân) : đối chiếu cũ ↔ `/ui` ↔ API

> Tệp cũ: public/js/modules/ipm.js (1343 dòng) · Tệp mới: views/IpmView.vue (655) + views/ipm/{IpmProjectDrawer.vue 552, ipmForms.js 432, IpmRecordDrawer.vue 423, ipm.css 384, ipmActions.js 357, IpmFinancePanel.vue 316, IpmFormModal.vue 182, IpmSettingsPanel.vue 181, IpmReportsPanel.vue 161, ipmUtil.js 141} (tổng 3.784 dòng) · Ngày lập: 24/12/2026 · chấm lại 25/12/2026 trên giao diện đã làm lại
>
> API: `platform-rust/crates/platform-web/src/ipm.rs` + `ipm/{projects,procure,finance,reports,catalogs,xlsx}.rs` — 43 dòng `.route(` , toàn bộ là tuyến Rust gốc (kể cả xuất `.xlsx`). Chỉ tệp đính kèm (`/api/files`) và bình luận (`/api/comments`) là **Node (proxy)**.

## 1. Tóm tắt

- Số chức năng (dòng bảng mục 2): **111** · `/ui` đã **Có: 84** · **Một phần: 22** · **Thiếu: 5** → mức phủ ≈ **86%** (Có = 1, Một phần = 0,5)
- Giao diện làm lại đã **bù xong cả 4 khối lớn** mà bản 24/12 còn thiếu hẳn: màn **Báo cáo** đủ 3 báo cáo xem trên màn hình kèm bộ lọc, đổi đơn vị tính và ghi "vướng mắc – kiến nghị" theo kỳ (`IpmReportsPanel.vue`); màn **Cấu hình** sửa được 10 danh mục, tham số nhắc hạn, chỉ tiêu 12 tháng và cột báo cáo giám sát (`IpmSettingsPanel.vue`); **sửa/xóa** cho quyết định, thủ tục pháp lý, mốc tiến độ, phụ lục, bảo lãnh, kế hoạch vốn, lần giải ngân, đánh giá nhà thầu; và **tệp đính kèm + bình luận** (dự án, từng thủ tục pháp lý, gói thầu, hợp đồng).
- **Điều hướng còn dở dang (dòng 3)**: mới mở sâu được dự án và hợp đồng (`?project=`, `?contract=`, kèm hai đường `/ipm/projects/:id`, `/ipm/contracts/:id` chuyển hướng về). Tab đang xem, bộ lọc, năm kế hoạch vốn và loại báo cáo **không lên URL** → không gửi được liên kết màn hình đang xem, nút Quay lại của trình duyệt không trả về bộ lọc cũ.
- **Không in được báo cáo (dòng 104)**: thiếu hẳn bản in có tên cơ quan chủ quản + tên Ban, ngày lập, tiêu đề, kỳ, đơn vị tính và hai ô chữ ký — đây là thứ Phòng KH-TC phải nộp lên quận, hiện chỉ xuất Excel rồi tự định dạng lại.
- **Biểu đồ giải ngân theo tháng vẫn chưa đúng dạng (dòng 84)**: mới là dải 12 thanh "tỷ lệ lũy kế / chỉ tiêu" kèm số tiền, chưa có biểu đồ cột % giải ngân trong tháng cộng hai đường lũy kế — dù máy chủ đã trả đủ trong `chart` của `/api/ipm/capital/summary`.
- **Bốn bộ lọc còn thiếu**: năm tính giải ngân ở danh mục dự án (dòng 12), lọc hợp đồng theo dự án (54), lọc theo dự án/nguồn vốn trong màn Vốn và giải ngân (88), lọc theo nhóm dự án ở báo cáo danh mục (99); gói thầu mới có lọc lĩnh vực, chưa lọc theo dự án (46).
- **Vài chỗ thiếu nhỏ đáng sửa**: chi tiết hợp đồng thiếu ô "Đã thu hồi tạm ứng" (`recovered`) dù máy chủ có trả (59) và không hiển thị `acceptance_note`, `warranty_note` đã nhập được (70); đánh giá nhà thầu gắn hợp đồng thiếu điểm `score` (71) và không thêm được ngay từ hợp đồng (72); bảng báo cáo giải ngân thiếu dòng "Tổng cộng" dù máy chủ trả đủ `total` (100); danh mục ở Cấu hình chưa đổi được thứ tự dòng (110); khối vốn của từng dự án không chọn được năm (35); khối GPMB thiếu nút mở phân hệ GPMB lọc theo dự án (43).
- Điểm tốt: ngăn chi tiết gói thầu, hợp đồng, nhà thầu nối chéo nhau bằng liên kết bấm được; mọi nút ghi đều theo đúng cờ `perms` máy chủ trả (kể cả `perms` per-object của từng dự án, nên quản trị `*` không vượt quyền); biểu mẫu sửa chỉ gửi trường đã đổi; xác nhận trước khi xóa nêu rõ điều kiện không xóa được.
- ⚠️ Mục "Dữ liệu mẫu" cũ đã bỏ khỏi tóm tắt vì **không còn đúng**: `ipmSample.js` không còn trong giao diện làm lại, không còn chế độ `?preview=sample`.

### Quy tắc quyền và che dữ liệu (đọc trước khi dựng — giao diện KHÔNG tự suy diễn)

| Cờ máy chủ trả | Điều kiện ở máy chủ | Dùng để |
|---|---|---|
| `perms.view` | có `ipm.view`/`ipm.manage` (kể cả quản trị `*`) hoặc được cấp trực tiếp `ipm.finance` | vào được phân hệ; không có → `GET /api/ipm/meta` trả 403 |
| `perms.manage` | được cấp **trực tiếp** `ipm.manage` (quản trị `*` KHÔNG có) | ghi dự án, quyết định, pháp lý, mốc, tiến độ, vướng mắc–kiến nghị |
| `perms.finance` | được cấp **trực tiếp** `ipm.finance` | vốn, giải ngân, bảo lãnh, báo cáo giải ngân |
| `perms.values` | `manage` hoặc `finance` | thấy số tiền |
| `perms.procure`, `perms.settings` | bằng `values` | ghi gói thầu, nhà thầu, hợp đồng, phụ lục, đánh giá; sửa cấu hình |

`perms` có trong `/api/ipm/meta` và lặp lại trong chi tiết dự án, hợp đồng, nhà thầu. Chi tiết gói thầu không có `perms` riêng → dùng của `meta`.

- **Số tiền bị đặt `null` + thêm `values_hidden: true`** khi không có `perms.values`: `total`, `price`, `award_price`, `value`, `value_change`, `settlement_value`, `current_value`, và 7 khoản `cost_gpmb`, `cost_construction`, `cost_equipment`, `cost_management`, `cost_consulting`, `cost_other`, `cost_contingency` (ở dự án là `total` và cả khối `costs` = `null`). `null` nghĩa là **không được xem**, không phải 0 → hiển thị "—" hoặc ẩn cột, tuyệt đối không cộng dồn thành 0.
- **Trường chỉ có khi `perms.finance` (vắng hẳn khỏi JSON, không phải `null`):** trong danh sách dự án `year_plan`, `year_disbursed`, `rate`, `late`, `target`, `month`; trong chi tiết dự án khối `finance`; ở hợp đồng `advance`, `payment`, `other`, `recovered`, `advance_outstanding`, `disbursed`, `remaining`, `paid_pct`; trong chi tiết hợp đồng hai mảng `guarantees`, `disbursements`. Kiểm bằng "khóa có tồn tại không", đừng coi thiếu là rỗng.
- **Tuyến trả 403 nếu không có `ipm.finance`:** `/api/ipm/capital/plans`, `/api/ipm/capital/summary`, `/api/ipm/disbursements`, `/api/ipm/guarantees` (đọc và ghi), `/api/ipm/reports/disbursement`.
- **Bảo lãnh** (`bank` = tên ngân hàng/tổ chức phát hành, `number` = số thư bảo lãnh, `value`) chỉ nằm trong dữ liệu dành cho `finance`. Hệ thống **không lưu số tài khoản ngân hàng của nhà thầu** — biểu mẫu nhà thầu không có trường này, đừng tự thêm.
- **Nhà thầu KHÔNG bị che:** `tax_code`, `address`, `representative`, `rep_title`, `phone`, `email` trả cho mọi người có `perms.view` (kể cả quản trị). Họ tên và điện thoại người đại diện là thông tin cá nhân → chỉ hiện trong chi tiết nhà thầu, không đưa vào tiêu đề trang, thông báo nổi hay đường dẫn.
- **Liên kết dự án Công việc** (`task_project`): chỉ `{ id }` khi người xem không có quyền bên phân hệ Công việc (không lộ tên); `null` khi dự án Công việc đã xóa; khóa vắng mặt khi chưa liên kết.
- **`gpmb` trong chi tiết dự án** chỉ là số đếm tổng hợp (không có thông tin người dân, không có số tiền); khóa vắng mặt khi chưa có bảng GPMB.
- **Tệp và bình luận (Node phục vụ, kiểm quyền theo thực thể):** `ipm_project`, `ipm_legal` — xem cần được cấp trực tiếp view/manage/finance, tải lên cần `manage`; `ipm_contract`, `ipm_package` — xem cần `values`, tải lên cần `procure`; bình luận chỉ có ở `ipm_project`. **Quản trị `*` bị từ chối ở cả bốn thực thể** → gặp 403 thì hiện "Bạn không có quyền xem tệp của mục này", không coi là lỗi hệ thống.
- Mọi lệnh ghi có kiểm CSRF; lỗi nghiệp vụ trả 400 kèm câu tiếng Việt đầy đủ (hiện nguyên văn trong biểu mẫu), trùng mã dự án / mã số thuế / số hợp đồng trả 409.

## 2. Bảng chức năng (theo giao diện cũ)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 1 | Khung chung | Thanh 7 thẻ: Dự án · Gói thầu · Hợp đồng · Nhà thầu · Vốn và giải ngân · Báo cáo · Cấu hình | GET /api/ipm/meta | **Có** | Thẻ "Vốn và giải ngân" bản cũ ẩn hẳn khi không có `perms.finance`; `/ui` vẫn hiện rồi báo thiếu quyền. `meta` còn trả `catalogs`, `options`, các bảng mã (`phases`, `statuses`, `package_status`, `contract_status`, `legal_status`, `decision_kinds`, `guarantee_kinds`, `guarantee_status`, `disb_kinds`, `plan_kinds`, `milestone_kinds`, `ratings`), `cost_fields`, `has_tasks`, `has_gpmb`, `today`. Các bảng mã trả dạng đối tượng đã sắp theo chữ cái → tự giữ thứ tự nghiệp vụ (xem `ORDER` trong `ipmUtil.js`). |
| 2 | Khung chung | Màn chặn khi chưa được cấp quyền xem phân hệ | GET /api/ipm/meta → 403 | **Có** | Hiện tên 3 quyền cần xin. Lỗi khác 403 → băng lỗi + nút Thử lại. |
| 3 | Khung chung | Đường dẫn sâu tới từng bản ghi và giữ bộ lọc trên URL (dự án kèm thẻ con, hợp đồng, nhà thầu, năm, loại báo cáo) | — | **Một phần** (mở sâu được dự án và hợp đồng qua `?project=` / `?contract=`, có cả `/ipm/projects/:id` và `/ipm/contracts/:id` chuyển hướng về; tab, bộ lọc, năm, loại báo cáo không lên URL) | Bản cũ có 10 đường dẫn (`/ipm`, `/ipm/projects/:id?tab=`, `/ipm/packages`, `/ipm/contracts`, `/ipm/contracts/:id`, `/ipm/contractors`, `/ipm/contractors/:id`, `/ipm/capital?tab=&year=`, `/ipm/reports?type=`, `/ipm/settings`). Thông báo nhắc hạn của máy chủ trỏ `/ipm/contracts/{id}` và `/ipm/projects/{id}?tab=progress`. Chỉ đưa số định danh lên URL, không đưa tên. |
| 4 | Khung chung | Phân trang danh sách | — (cắt trang phía trình duyệt) | **Có** | Bản cũ 30 dòng/trang (giải ngân 50); `/ui` 10 dòng/trang + sắp xếp cột. Máy chủ trả toàn bộ danh sách (giải ngân tối đa 2000 dòng). |
| 5 | Danh mục dự án | Bảng dự án: mã, tên + địa điểm + nhóm, giai đoạn, trạng thái, tổng mức đầu tư, khối lượng (thanh %), giải ngân năm + nhãn "Chậm", cán bộ phụ trách; bấm dòng mở chi tiết | GET /api/ipm/projects | **Một phần** (thiếu cột Phụ trách) | Cột tổng mức chỉ hiện khi `perms.values`; cột giải ngân chỉ khi `perms.finance` (`year_plan`=0 → "Chưa giao vốn"). Trường: `code`, `name`, `location`, `group_name`, `phase`/`phase_name`, `status`/`status_name`, `total`, `progress_pct`, `rate`, `late`, `officer_name`. |
| 6 | Danh mục dự án | 4 ô thống kê: số dự án theo bộ lọc · đang chuẩn bị · đang thực hiện · tỷ lệ giải ngân năm (bấm sang Vốn và giải ngân; không có quyền tài chính thì thay bằng "Kết thúc xây dựng") | GET /api/ipm/projects | **Một phần** (4 ô: Dự án / Gói thầu / Hợp đồng / Giải ngân năm — đếm trên danh sách đầy đủ chứ không theo bộ lọc; không đếm theo giai đoạn; ô không bấm được) | Tính từ danh sách đã lọc: tổng `year_plan`, `year_disbursed`; tô cảnh báo khi có dòng `late`. |
| 7 | Danh mục dự án | Tìm theo mã, tên, địa điểm (gõ xong chờ ~0,4 giây) | GET /api/ipm/projects?q= | **Có** | |
| 8 | Danh mục dự án | Lọc theo giai đoạn | …?phase=prepare/execute/close | **Có** | |
| 9 | Danh mục dự án | Lọc trạng thái; mặc định "Đang triển khai, tạm dừng" | …?status=open hoặc mã trạng thái; bỏ tham số = tất cả | **Một phần** (đã có lựa chọn "Chưa kết thúc" = `open`, nhưng mặc định vẫn là mọi trạng thái) | `open` = `active` + `paused`. Bản cũ gửi `status=all` cho "Mọi trạng thái" (máy chủ bỏ qua giá trị lạ). |
| 10 | Danh mục dự án | Lọc theo nhóm dự án | …?group=<mã> | **Có** | Lựa chọn lấy từ `meta.catalogs.groups`. |
| 11 | Danh mục dự án | Lọc theo nguồn vốn | …?source=<mã> | **Có** | `meta.catalogs.funding_sources`. |
| 12 | Danh mục dự án | Chọn năm tính giải ngân (10 năm: năm nay +2 đến −7) | …?year= | **Thiếu** (luôn là năm hiện tại) | Chỉ hiện khi `perms.finance`. |
| 13 | Danh mục dự án | Ô đánh dấu "Tôi phụ trách" | …?mine=1 (còn có `officer=<id>`) | **Có** (dạng ô chọn "Tôi phụ trách" thay vì ô đánh dấu) | |
| 14 | Danh mục dự án | Thêm dự án (2 nhóm trường: thông tin chung; giai đoạn – phụ trách), xong mở luôn chi tiết | POST /api/ipm/projects | **Có** | Nút chỉ hiện khi `perms.manage`. Bắt buộc `code`, `name`. `funding_sources` là mảng mã. `investor` bỏ trống → máy chủ điền tên Ban. Bản cũ mặc định phòng phụ trách là phòng có mã `QLCTXD`. Trùng mã → 409. Người được giao phụ trách nhận thông báo. |
| 15 | Chi tiết dự án | Đầu trang: tên, mã, nhãn giai đoạn/trạng thái, cán bộ phụ trách; các thẻ con có số đếm | GET /api/ipm/projects/{id} (`?year=` cho khối `finance`) | **Có** (dạng ngăn kéo, 5 thẻ con có số đếm) | `counts`: `legal`, `legal_done`, `legal_overdue`, `packages`, `contracts`, `milestones`. Thẻ con cũ: Thông tin chung · Quyết định · Hồ sơ pháp lý · Gói thầu · Hợp đồng · Vốn và giải ngân (`perms.finance`) · Tiến độ · GPMB (khi có khóa `gpmb`). |
| 16 | Chi tiết dự án | Sửa dự án | PUT /api/ipm/projects/{id} | **Có** | `perms.manage`. Chỉ gửi trường đã đổi. Không gửi `null` cho `phase`, `status`. |
| 17 | Chi tiết dự án | Xóa dự án (hỏi lại trước khi xóa) | DELETE /api/ipm/projects/{id} | **Có** | 400 khi đã có hợp đồng, kế hoạch vốn, giải ngân hoặc hồ sơ GPMB → gợi ý chuyển "Dừng thực hiện". |
| 18 | Chi tiết dự án | Liên kết với dự án bên phân hệ Công việc: chọn khi thêm/sửa, hiện liên kết bấm được ở chi tiết | GET /api/tasks/projects (lấy danh sách chọn) · trường `task_project_id` | **Một phần** (chọn được "Dự án bên Công việc" khi thêm/sửa; ở chi tiết chỉ hiện tên, không bấm sang phân hệ Công việc được) | Chỉ hiện ô chọn khi `meta.has_tasks`. Ở chi tiết: `task_project.name` có → liên kết; chỉ có `id` → ghi "Đã liên kết (bạn không có quyền xem dự án này bên Công việc)". |
| 19 | Chi tiết – Thông tin chung | Lưới thông tin: nhóm, loại/cấp công trình, địa điểm, quy mô, chủ đầu tư, cấp quyết định, QĐ chủ trương, QĐ phê duyệt hiện hành (+ số lần điều chỉnh), nguồn vốn, thời gian, phòng/cán bộ phụ trách, ghi chú | GET /api/ipm/projects/{id} | **Có** | `policy_no`/`policy_date`, `decision_no`/`decision_date`, `adjust_count`, `sources_text`, `*_name`. |
| 20 | Chi tiết – Thông tin chung | Khối "Tổng mức đầu tư và cơ cấu": số tổng + 7 khoản chi phí kèm thanh tỷ trọng | cùng tuyến (`total`, `costs`) | **Một phần** (có số, thiếu thanh tỷ trọng %) | Ẩn cả khối khi `values_hidden`. Nhãn 7 khoản lấy từ `meta.cost_fields`. |
| 21 | Chi tiết – Thông tin chung | Khối "Tóm tắt": pháp lý xong/tổng + số quá hạn, số gói thầu, số hợp đồng, khối lượng, giải ngân năm, lũy kế từ khởi công, GPMB đã bàn giao — mỗi dòng bấm nhảy sang thẻ con tương ứng | cùng tuyến (`counts`, `finance`, `gpmb`) | **Một phần** (số nằm rải rác, không có khối tóm tắt bấm được) | `finance`: `year`, `plan`, `disbursed`, `rate`, `late`, `target`, `cumulative`. |
| 22 | Chi tiết – Thông tin chung | Tài liệu dự án: xem, tải lên, tải về | /api/files với entity `ipm_project` — Node (proxy) | **Có** (thẻ con "Trao đổi & tệp", dùng `AttachmentsPanel`) | Tải lên chỉ khi `perms.manage`. Quản trị `*` nhận 403. |
| 23 | Chi tiết – Thông tin chung | Bình luận trong dự án | /api/comments với entity `ipm_project` — Node (proxy) | **Có** (thẻ con "Trao đổi & tệp", dùng `CommentsPanel`) | Chỉ thực thể dự án có bình luận. |
| 24 | Chi tiết – Quyết định | Bảng quyết định: loại, số, ngày, cơ quan ban hành, tổng mức đầu tư, nội dung | GET /api/ipm/projects/{id} (`decisions`) | **Có** (danh sách trong thẻ Tổng quan) | Cột tổng mức ẩn khi `values_hidden`. Tổng mức hiện hành = quyết định phê duyệt/điều chỉnh mới nhất. |
| 25 | Chi tiết – Quyết định | Thêm quyết định (chủ trương / phê duyệt / điều chỉnh) kèm tổng mức và 7 khoản chi phí | POST /api/ipm/projects/{id}/decisions | **Có** | `perms.manage`; ô tiền chỉ khi `perms.values`. Bỏ trống `total` → máy chủ tự cộng các khoản. Chưa có QĐ phê duyệt mà nhập "điều chỉnh" → 400. Bản cũ tự gợi ý loại theo các quyết định đã có. |
| 26 | Chi tiết – Quyết định | Sửa, xóa quyết định | PUT, DELETE /api/ipm/decisions/{did} | **Có** | |
| 27 | Chi tiết – Hồ sơ pháp lý | Danh sách thủ tục chia theo giai đoạn (xong/tổng mỗi giai đoạn): tên + căn cứ, trạng thái + "Quá hạn", số/ngày văn bản + cơ quan ban hành, hạn, số tệp | GET /api/ipm/projects/{id}/legal | **Một phần** (đã có cơ quan ban hành và nút số tệp; thiếu tỷ lệ xong/tổng của từng giai đoạn — chỉ có tỷ lệ chung toàn dự án) | Trường: `phase`, `name`, `basis`, `status`, `status_name`, `overdue`, `doc_no`, `doc_date`, `issuer`, `due_date`, `note`, `file_count`. Trạng thái `na` không tính vào mẫu số. |
| 28 | Chi tiết – Hồ sơ pháp lý | Thêm thủ tục, hồ sơ pháp lý | POST /api/ipm/projects/{id}/legal | **Có** | `perms.manage`. Bắt buộc `phase`, `name`. |
| 29 | Chi tiết – Hồ sơ pháp lý | Cập nhật thủ tục: trạng thái, số/ngày văn bản, cơ quan ban hành, hạn, ghi chú | PUT /api/ipm/legal/{lid} | **Có** | |
| 30 | Chi tiết – Hồ sơ pháp lý | Xóa thủ tục | DELETE /api/ipm/legal/{lid} | **Có** | |
| 31 | Chi tiết – Hồ sơ pháp lý | Nạp danh mục thủ tục mẫu, chọn một giai đoạn hoặc tất cả | POST /api/ipm/projects/{id}/legal/template (thân `{phase}` hoặc `{phase:null}`) | **Một phần** (luôn nạp tất cả) | Trả `{added}`; thủ tục trùng tên được bỏ qua. |
| 32 | Chi tiết – Hồ sơ pháp lý | Mở hộp tệp của từng thủ tục (nút hiện số tệp) | /api/files với entity `ipm_legal` — Node (proxy) | **Có** (nút "Tệp (N)" mở `AttachmentsPanel` ngay trong dòng thủ tục) | Tải lên khi `perms.manage`. |
| 33 | Chi tiết – Gói thầu | Danh sách gói thầu của dự án + thêm gói thầu gắn sẵn dự án | GET /api/ipm/packages?project_id= · POST /api/ipm/packages | **Có** | Nút thêm khi `perms.procure`. |
| 34 | Chi tiết – Hợp đồng | Danh sách hợp đồng của dự án + thêm hợp đồng gắn sẵn dự án | GET /api/ipm/contracts?project_id= · POST /api/ipm/contracts | **Có** | |
| 35 | Chi tiết – Vốn và giải ngân | Chọn năm; 4 ô (kế hoạch, đã giải ngân, tỷ lệ so chỉ tiêu, còn lại); biểu đồ giải ngân theo tháng + bảng số liệu tháng của riêng dự án | GET /api/ipm/capital/summary?year=&project_id= | **Một phần** (4 số ở thẻ Tổng quan; không chọn được năm — giao diện không truyền `?year=`; không có biểu đồ tháng, máy chủ cũng đã lược `months` khỏi khối này) | Cả thẻ chỉ dành cho `perms.finance`. |
| 36 | Chi tiết – Vốn và giải ngân | Bảng kế hoạch vốn các năm của dự án; thêm, sửa, xóa | GET /api/ipm/capital/plans?project_id= · POST · PUT, DELETE /api/ipm/capital/plans/{kid} | **Có** | |
| 37 | Chi tiết – Vốn và giải ngân | Bảng các lần giải ngân của dự án; ghi nhận, sửa, xóa | GET /api/ipm/disbursements?project_id= · POST · PUT, DELETE /api/ipm/disbursements/{did} | **Có** | |
| 38 | Chi tiết – Tiến độ | Bảng mốc: tên + loại, ngày kế hoạch, ngày thực tế, % khối lượng hạng mục, tình trạng (đúng hạn / hoàn thành trễ N ngày / quá hạn N ngày / chưa đến hạn) | GET /api/ipm/projects/{id}/progress | **Một phần** (không hiện % mốc; không phân biệt "hoàn thành trễ" với "đang quá hạn") | `milestones[]`: `late`, `delay_days`, `actual_date`, `percent`, `kind_name`. Có `actual_date` + `late` = hoàn thành trễ; không `actual_date` + `late` = quá hạn. |
| 39 | Chi tiết – Tiến độ | Thêm mốc tiến độ | POST /api/ipm/projects/{id}/milestones | **Có** | `perms.manage`. |
| 40 | Chi tiết – Tiến độ | Sửa mốc (nhập ngày thực tế để đánh dấu đạt), xóa mốc | PUT, DELETE /api/ipm/milestones/{mid} | **Có** | Đổi ngày kế hoạch → máy chủ cho nhắc lại. Thiếu chức năng này thì mốc không bao giờ hoàn thành. |
| 41 | Chi tiết – Tiến độ | Cập nhật % khối lượng hoàn thành toàn dự án (kèm ngày, ghi chú) | POST /api/ipm/projects/{id}/progress | **Có** | Ngày không được sau hôm nay (dùng `meta.today`). |
| 42 | Chi tiết – Tiến độ | Nhật ký tiến độ (ai cập nhật bao nhiêu %, ngày nào) | GET …/progress (`log`, tối đa 100 dòng) | **Có** | |
| 43 | Chi tiết – GPMB | Thanh tiến độ GPMB: đã kiểm đếm, đã niêm yết, đã phê duyệt phương án, đã chi trả, đã bàn giao; diện tích đã bàn giao/tổng; số hồ sơ vướng mắc; nút mở phân hệ GPMB lọc theo dự án | GET /api/ipm/projects/{id} (`gpmb`) | **Một phần** (đủ 8 con số, kể cả kiểm đếm, niêm yết và diện tích bàn giao/thu hồi; thiếu thanh tiến độ và nút mở phân hệ GPMB lọc theo dự án) | `gpmb`: `total`, `counted`, `listed`, `approved`, `paid`, `handed`, `blocked`, `area_total`, `area_handed`. Chỉ là số tổng hợp, không có thông tin người dân. |
| 44 | Gói thầu | Danh sách toàn bộ gói thầu: dự án, tên + lĩnh vực + QĐ KHLCNT, giá gói thầu, hình thức/phương thức (+ "qua mạng"), thời gian tổ chức, loại HĐ + thời gian thực hiện, nguồn vốn, trạng thái + nhà thầu trúng + QĐ kết quả + giá trúng | GET /api/ipm/packages | **Có** (bảng gọn 4 cột, phần còn lại ở ngăn chi tiết) | Giá chỉ khi `perms.values`. `/ui` có thêm chi tiết: GET /api/ipm/packages/{gid} (kèm `contract_count`). |
| 45 | Gói thầu | Tìm theo tên gói, số QĐ, mã dự án | …?q= | **Có** | |
| 46 | Gói thầu | Lọc theo dự án, theo lĩnh vực | …?project_id= · ?field= | **Một phần** (có lọc theo lĩnh vực; thiếu lọc theo dự án) | Lĩnh vực: `meta.catalogs.package_fields`. |
| 47 | Gói thầu | Lọc theo trạng thái | …?status= | **Có** | |
| 48 | Gói thầu | Thêm gói thầu vào kế hoạch lựa chọn nhà thầu | POST /api/ipm/packages | **Có** | `perms.procure`. Bắt buộc `project_id`, `name`. |
| 49 | Gói thầu | Sửa gói thầu | PUT /api/ipm/packages/{gid} | **Có** | Đã có hợp đồng thì không đổi được sang dự án khác (400). |
| 50 | Gói thầu | Ghi kết quả lựa chọn nhà thầu: nhà thầu trúng, giá trúng, số và ngày QĐ | PUT /api/ipm/packages/{gid}/result | **Có** | Lưu xong gói chuyển "Đã có kết quả". Danh mục nhà thầu trống → nhắc thêm nhà thầu trước. |
| 51 | Gói thầu | Xóa gói thầu | DELETE /api/ipm/packages/{gid} | **Có** | Đã có hợp đồng → 400. |
| 52 | Hợp đồng | Danh sách hợp đồng: số + ngày ký, dự án, nhà thầu + gói thầu, giá trị hiện hành, % đã giải ngân, thời gian thực hiện (tính cả gia hạn), trạng thái + "Đang bảo hành" | GET /api/ipm/contracts | **Có** | Giá trị khi `perms.values`; % giải ngân khi `perms.finance`. `amended_end`, `warranty_active`. |
| 53 | Hợp đồng | Tìm theo số, tên hợp đồng, nhà thầu, mã dự án | …?q= | **Có** | |
| 54 | Hợp đồng | Lọc theo dự án | …?project_id= (còn `contractor_id`, `package_id`) | **Thiếu** | |
| 55 | Hợp đồng | Lọc theo trạng thái | …?status= | **Có** | |
| 56 | Hợp đồng | Ô đánh dấu "Đang bảo hành" | …?warranty=1 | **Có** (dạng ô chọn "Đang bảo hành") | |
| 57 | Hợp đồng | Thêm hợp đồng (danh sách gói thầu tự thu hẹp theo dự án đã chọn), xong mở chi tiết | POST /api/ipm/contracts | **Có** | `perms.procure`. Bắt buộc dự án, nhà thầu, số, ngày ký. Trùng số trong cùng dự án → 409. Gắn gói thầu thì gói tự chuyển "Đã có kết quả". |
| 58 | Chi tiết hợp đồng | Thông tin hợp đồng kèm liên kết sang dự án, nhà thầu, gói thầu; thời hạn sau điều chỉnh | GET /api/ipm/contracts/{cid} | **Có** | |
| 59 | Chi tiết hợp đồng | Khối giá trị và thanh toán: giá trị ký, giá trị hiện hành, tạm ứng, đã thu hồi tạm ứng, dư tạm ứng, thanh toán khối lượng, tổng đã giải ngân, còn lại, giá trị quyết toán + thanh % | cùng tuyến | **Một phần** (thiếu ô "Đã thu hồi tạm ứng" `recovered` dù máy chủ có trả; đang hiện "Tạm ứng chưa thu hồi") | Ẩn cả khối khi `values_hidden`; các ô tạm ứng/thanh toán chỉ khi có khóa (`perms.finance`). Tô cảnh báo khi dư tạm ứng > 0. |
| 60 | Chi tiết hợp đồng | Sửa hợp đồng | PUT /api/ipm/contracts/{cid} | **Có** | Đã có giải ngân thì không chuyển dự án (400). |
| 61 | Chi tiết hợp đồng | Xóa hợp đồng | DELETE /api/ipm/contracts/{cid} | **Có** | Đã có tạm ứng, thanh toán → 400. |
| 62 | Chi tiết hợp đồng | Xem danh sách phụ lục điều chỉnh | GET /api/ipm/contracts/{cid} (`amendments`) | **Có** | `value_change` là `null` khi không có `values`. |
| 63 | Chi tiết hợp đồng | Thêm, sửa, xóa phụ lục (số, ngày ký, nội dung, giá trị tăng/giảm, thời hạn mới) | POST /api/ipm/contracts/{cid}/amendments · PUT, DELETE /api/ipm/amendments/{aid} | **Có** | `perms.procure`. Giá trị hiện hành và thời hạn tự tính lại. |
| 64 | Chi tiết hợp đồng | Xem bảo lãnh: loại, ngân hàng + số thư, giá trị, hiệu lực, tình trạng (còn N ngày / đã hết / đã giải tỏa) | cùng tuyến (`guarantees`) | **Có** | Mảng chỉ có khi `perms.finance`. Ngưỡng tô màu nên lấy từ `meta.options.guarantee_remind_days` (`/ui` đang đặt cứng 30 ngày). |
| 65 | Chi tiết hợp đồng | Thêm bảo lãnh | POST /api/ipm/contracts/{cid}/guarantees | **Có** | Chỉ `ipm.finance`. Ngày hết hiệu lực phải sau ngày phát hành. |
| 66 | Chi tiết hợp đồng | Sửa, xóa bảo lãnh | PUT, DELETE /api/ipm/guarantees/{bid} | **Có** | Đổi ngày hết hạn → máy chủ nhắc lại từ đầu. |
| 67 | Chi tiết hợp đồng | Ghi nhận bảo lãnh đã giải tỏa, hoàn trả (hỏi lại trước) | PUT /api/ipm/guarantees/{bid} thân `{status:"released"}` | **Có** | Sau đó hệ thống ngừng nhắc hạn. |
| 68 | Chi tiết hợp đồng | Ghi nhận tạm ứng / thanh toán ngay từ hợp đồng (gắn sẵn dự án, hợp đồng) | POST /api/ipm/disbursements | **Có** | Bản cũ tự chọn loại: chưa có lần nào → Tạm ứng, đã có → Thanh toán. |
| 69 | Chi tiết hợp đồng | Sửa, xóa từng lần tạm ứng/thanh toán trong hợp đồng | PUT, DELETE /api/ipm/disbursements/{did} | **Có** | |
| 70 | Chi tiết hợp đồng | Biểu mẫu "Nghiệm thu, bảo hành, quyết toán": trạng thái, ngày + số biên bản + ghi chú nghiệm thu, số tháng + ngày hết hạn + ghi chú bảo hành, giá trị quyết toán | PUT /api/ipm/contracts/{cid} | **Một phần** (gộp vào biểu mẫu Sửa hợp đồng, đã nhập được `acceptance_note` và `warranty_note`; chi tiết hợp đồng chưa hiển thị hai ghi chú này) | Bỏ trống `warranty_end` → máy chủ tự tính từ ngày nghiệm thu + số tháng (đừng gửi `null`). |
| 71 | Chi tiết hợp đồng | Xem các đánh giá nhà thầu gắn với hợp đồng | GET /api/ipm/contracts/{cid} (`reviews`) | **Một phần** (thiếu điểm `score`) | |
| 72 | Chi tiết hợp đồng | Thêm đánh giá nhà thầu ngay từ hợp đồng | POST /api/ipm/contractors/{kid}/reviews (kèm `contract_id`) | **Thiếu** (khối đánh giá ở chi tiết hợp đồng chỉ xóa được, không có nút thêm) | Khi `perms.procure` và hợp đồng có nhà thầu. |
| 73 | Chi tiết hợp đồng | Tệp hợp đồng (bản scan hợp đồng, phụ lục) | /api/files với entity `ipm_contract` — Node (proxy) | **Có** (`AttachmentsPanel` thực thể `ipm_contract`, chỉ hiện khi được xem giá trị) | Chỉ dựng khối này khi `perms.values`; người chỉ có `ipm.view` và quản trị `*` đều bị 403. |
| 74 | Nhà thầu | Danh sách: tên + địa chỉ, mã số thuế, người đại diện + chức vụ, điện thoại + thư điện tử, số hợp đồng, đánh giá gần nhất | GET /api/ipm/contractors | **Có** (cột gọn hơn; có thêm số lượt đánh giá `review_count`) | Không trường nào bị che — xem mục "Quy tắc quyền". |
| 75 | Nhà thầu | Tìm theo tên, mã số thuế, người đại diện | …?q= | **Có** | |
| 76 | Nhà thầu | Thêm nhà thầu | POST /api/ipm/contractors | **Có** | `perms.procure`. Mã số thuế 9–20 ký tự số/gạch nối; trùng → 409. |
| 77 | Nhà thầu | Sửa nhà thầu | PUT /api/ipm/contractors/{kid} | **Có** | |
| 78 | Nhà thầu | Xóa nhà thầu | DELETE /api/ipm/contractors/{kid} | **Có** | Đã có hợp đồng hoặc trúng thầu → 400. |
| 79 | Chi tiết nhà thầu | Thông tin; hợp đồng đã ký; gói thầu đã trúng (QĐ kết quả, giá trúng); bảng đánh giá (ngày, kết quả, điểm, hợp đồng – dự án, nội dung, người đánh giá) | GET /api/ipm/contractors/{kid} | **Có** | `award_price` là `null` khi không có `values`. |
| 80 | Chi tiết nhà thầu | Thêm đánh giá thực hiện: hợp đồng, ngày, kết quả (Tốt/Đạt/Không đạt), điểm 0–100, nội dung | POST /api/ipm/contractors/{kid}/reviews | **Có** | `perms.procure`. Hợp đồng phải thuộc đúng nhà thầu (400). |
| 81 | Chi tiết nhà thầu | Xóa một đánh giá | DELETE /api/ipm/reviews/{vid} | **Có** | Không có tuyến sửa đánh giá. |
| 82 | Vốn và giải ngân | Chặn cả màn khi không có quyền tài chính dự án | — (`perms.finance`) | **Có** | Quản trị hệ thống không mặc nhiên có quyền này. |
| 83 | Vốn – Tổng hợp | Ô số: tổng kế hoạch vốn năm, đã giải ngân, tỷ lệ + chỉ tiêu đến tháng tham chiếu, số dòng dự án–nguồn chậm giải ngân | GET /api/ipm/capital/summary?year= | **Có** (thay ô "số dòng chậm" bằng ô chỉ tiêu) | `total`: `plan`, `disbursed`, `rate`, `late`, `target`, `month`. Năm sau năm hiện tại không có chỉ tiêu. |
| 84 | Vốn – Tổng hợp | Biểu đồ giải ngân theo tháng: cột % giải ngân trong tháng, đường tỷ lệ lũy kế (vẽ đến tháng tham chiếu), đường chỉ tiêu lũy kế; kèm bảng số liệu 12 tháng thu gọn | cùng tuyến (`chart`) | **Một phần** (có dải 12 tháng: tỷ lệ lũy kế so với chỉ tiêu + số tiền từng tháng; chưa có biểu đồ cột % giải ngân trong tháng và hai đường lũy kế) | `chart`: `plan`, `months[]` (`m`, `amount`, `cum`, `rate`, `target`), `ref_month`, `late`, `target`. Chưa có kế hoạch vốn → dòng chữ thay biểu đồ. |
| 85 | Vốn – Tổng hợp | Bảng theo nguồn vốn: giao đầu năm, điều chỉnh, bổ sung, tổng kế hoạch, đã giải ngân, tỷ lệ + cảnh báo | cùng tuyến (`sources`) | **Một phần** (chỉ tổng kế hoạch/đã giải ngân/tỷ lệ; không tách giao đầu năm, điều chỉnh, bổ sung) | |
| 86 | Vốn – Tổng hợp | Bảng theo dự án × nguồn vốn, bấm mở dự án | cùng tuyến (`rows`) | **Có** | |
| 87 | Vốn và giải ngân | Chọn năm kế hoạch | …?year= | **Có** (5 năm; bản cũ 10 năm) | |
| 88 | Vốn và giải ngân | Lọc theo dự án, theo nguồn vốn (áp cho tổng hợp, kế hoạch vốn, giải ngân) | …?project_id= · ?source= | **Thiếu** | |
| 89 | Vốn – Kế hoạch vốn | Bảng kế hoạch vốn năm + dòng tổng theo bộ lọc | GET /api/ipm/capital/plans?year= | **Có** (thiếu dòng tổng) | |
| 90 | Vốn – Kế hoạch vốn | Thêm kế hoạch vốn (dự án, năm, nguồn, loại, số vốn, QĐ giao vốn) | POST /api/ipm/capital/plans | **Có** | Chỉ loại "Điều chỉnh" được nhập số âm. |
| 91 | Vốn – Kế hoạch vốn | Sửa kế hoạch vốn | PUT /api/ipm/capital/plans/{kid} | **Có** | |
| 92 | Vốn – Kế hoạch vốn | Xóa kế hoạch vốn | DELETE /api/ipm/capital/plans/{kid} | **Có** | |
| 93 | Vốn – Giải ngân | Bảng các lần giải ngân thuộc kế hoạch năm + số lần và tổng tiền | GET /api/ipm/disbursements?year= | **Có** (có thêm lọc loại `kind`; thiếu dòng tổng) | Lọc theo `plan_year`, không phải năm của ngày chi. |
| 94 | Vốn – Giải ngân | Ghi nhận giải ngân (ô "Thu hồi tạm ứng" chỉ hiện với loại Thanh toán; danh sách hợp đồng thu hẹp theo dự án) | POST /api/ipm/disbursements | **Có** | Tạm ứng/thanh toán bắt buộc gắn hợp đồng. Vượt giá trị hợp đồng hoặc thu hồi quá số dư tạm ứng → 400 kèm số còn lại. Bỏ trống `plan_year` → theo năm ngày chi. |
| 95 | Vốn – Giải ngân | Sửa một lần giải ngân | PUT /api/ipm/disbursements/{did} | **Có** | |
| 96 | Vốn – Giải ngân | Xóa một lần giải ngân | DELETE /api/ipm/disbursements/{did} | **Có** | Tạm ứng đã bị thu hồi một phần → 400. |
| 97 | Vốn – Bảo lãnh | Danh sách bảo lãnh sắp hết hạn trong N ngày (7/15/30/60/90/180/365), kèm dòng nhắc "hệ thống tự nhắc 07:40 khi còn … ngày" | GET /api/ipm/guarantees?days= | **Một phần** (gọi `?all=1`, liệt kê mọi bảo lãnh đang hiệu lực, không chọn số ngày) | Trường: `expiry_date`, `days_left`, `kind_name`, `contract_id`, `contract_number`, `contractor_name`, `project_code`, `bank`, `value`. |
| 98 | Vốn – Bảo lãnh | Nút "Gửi nhắc hạn ngay" | POST /api/ipm/reminders/run | **Có** (nút "Chạy nhắc hạn" trên đầu trang, có hỏi lại) | Cần `finance` hoặc `manage`. Trả `{guarantees, milestones}` = số thông báo đã gửi. |
| 99 | Báo cáo | Báo cáo tổng hợp danh mục dự án xem trên màn hình; lọc giai đoạn, nhóm, trạng thái | GET /api/ipm/reports/catalog?phase=&status=&group=&unit= | **Một phần** (xem được trên màn hình, lọc giai đoạn + trạng thái + đơn vị; thiếu lọc theo nhóm dự án) | Trả `columns[]` (`key`, `label`, `type`) + `rows[]` → dựng bảng theo `columns`, đừng đặt cứng cột (cột tổng mức chỉ xuất hiện khi `perms.values`). |
| 100 | Báo cáo | Báo cáo tình hình giải ngân theo nguồn vốn: chọn năm, "đến hết tháng"; bảng theo nguồn có dòng tổng cộng + bảng chi tiết dự án | GET /api/ipm/reports/disbursement?year=&month=&unit= | **Một phần** (có bảng theo nguồn và bảng chi tiết dự án; chưa có dòng "Tổng cộng" trong bảng dù máy chủ trả đủ `total`, và bảng trên màn hình luôn tính bằng đồng) | Chỉ `perms.finance` (không có thì ẩn loại báo cáo này). JSON trả số **đồng** ở `sources`, `total`, `detail` → tự chia đơn vị khi hiển thị. Trả `target` của tháng. |
| 101 | Báo cáo | Báo cáo giám sát, đánh giá đầu tư: chọn năm, kỳ (6 tháng đầu năm / cả năm), trạng thái | GET /api/ipm/reports/monitoring?year=&period=H1 hoặc Y&status=&unit= | **Có** | Cột theo cấu hình và theo quyền: cột tài chính chỉ khi `finance`, cột tổng mức chỉ khi `values`. Trả `from`, `to`, `period_key`, `can_edit_notes`. Không truyền `status` → loại dự án "Dừng thực hiện". |
| 102 | Báo cáo | Đổi đơn vị tính: triệu đồng (mặc định bản cũ) / đồng | tham số `unit=1000000`; bỏ tham số = đồng | **Có** | |
| 103 | Báo cáo | Xuất Excel đúng theo bộ lọc đang xem | GET /api/ipm/reports/{catalog,disbursement,monitoring}?…&format=xlsx | **Có** | Tải bằng liên kết trực tiếp (cookie phiên). Mỗi lần xuất được ghi nhật ký. |
| 104 | Báo cáo | In báo cáo: tên cơ quan chủ quản + tên Ban, ngày lập, tiêu đề, kỳ, đơn vị tính, hai ô chữ ký (người lập biểu, thủ trưởng đơn vị) | — (in từ trình duyệt) | **Thiếu** | Ẩn thanh điều hướng, bộ lọc, nút khi in. |
| 105 | Báo cáo | Nhập "khó khăn, vướng mắc" và "đề xuất, kiến nghị" cho từng dự án theo kỳ | PUT /api/ipm/reports/notes thân `{project_id, period_key, issues, proposals}` | **Có** (nút "Ghi vướng mắc" từng dòng ở báo cáo giám sát, theo cờ `can_edit_notes`) | Nút chỉ hiện khi `can_edit_notes` (= `manage`). `period_key` dạng `2026-H1` hoặc `2026-Y`, lấy từ phản hồi báo cáo. |
| 106 | Cấu hình | Xem cấu hình: tham số nhắc hạn, chỉ tiêu giải ngân 12 tháng, cột báo cáo giám sát, 10 danh mục kèm căn cứ pháp lý và nhãn "Mặc định / Đã tùy chỉnh" | GET /api/ipm/settings | **Có** | Trả `catalogs[]` (`key`, `label`, `basis`, `phased`, `items`, `customized`), `options`, `options_basis`, `monitor` (`all`, `selected`, `labels`), `can_edit`. Ai có `perms.view` đều xem được; nút sửa theo `can_edit`. |
| 107 | Cấu hình | Sửa tham số: số ngày nhắc bảo lãnh (1–5 mốc), số ngày nhắc mốc tiến độ (0 = tắt), biên độ cảnh báo chậm giải ngân | PUT /api/ipm/settings/options | **Có** | Gửi mảng số cho `guarantee_remind_days`. |
| 108 | Cấu hình | Sửa chỉ tiêu giải ngân lũy kế 12 tháng | PUT /api/ipm/settings/options thân `{disburse_targets:[12 số]}` | **Có** | Tháng sau không được thấp hơn tháng trước (400). |
| 109 | Cấu hình | Chọn cột hiển thị và đổi tên cột của báo cáo giám sát | PUT /api/ipm/settings/monitor-columns thân `{keys, labels}` | **Có** | Giữ thứ tự cột theo `monitor.all`; cột có `finance:true` gắn nhãn "Tài chính". |
| 110 | Cấu hình | Sửa một danh mục: thêm, xóa, đổi thứ tự dòng (mã, tên, ghi chú; danh mục thủ tục pháp lý có thêm giai đoạn) | PUT /api/ipm/settings/catalogs/{key} thân `{items}` | **Một phần** (thêm, xóa, sửa mã/tên/ghi chú và giai đoạn; chưa đổi được thứ tự dòng) | Tối đa 300 dòng; mã không trùng; lưu xong phải tải lại `meta`. |
| 111 | Cấu hình | Khôi phục danh mục về mặc định (hỏi lại trước) | DELETE /api/ipm/settings/catalogs/{key} | **Có** | |

## 3. Màn hình và bố cục nên có

1. **Khung phân hệ** — thanh thẻ: Dự án · Gói thầu · Hợp đồng · Nhà thầu · Vốn và giải ngân (chỉ khi `perms.finance`) · Báo cáo · Cấu hình. Mỗi thẻ và mỗi bản ghi có đường dẫn riêng; bộ lọc nằm trên chuỗi truy vấn. Khi không có `perms.values`, một dòng nhắc "đang xem không kèm số tiền".
2. **Danh mục dự án** — hàng ô thống kê (theo bộ lọc) → thanh lọc (tìm, giai đoạn, trạng thái mặc định "đang triển khai + tạm dừng", nhóm, nguồn vốn, năm giải ngân, "Tôi phụ trách") → bảng → nút "Thêm dự án".
3. **Chi tiết dự án** (trang riêng hoặc ngăn kéo rộng, có đường dẫn) với các thẻ con:
   - *Thông tin chung*: lưới thông tin · khối tổng mức + cơ cấu chi phí có thanh tỷ trọng · khối tóm tắt bấm được · tài liệu dự án · bình luận.
   - *Quyết định*: bảng + thêm/sửa/xóa.
   - *Hồ sơ pháp lý*: nhóm theo giai đoạn, mỗi dòng đổi trạng thái nhanh + nút tệp + sửa/xóa; nút "Nạp thủ tục mẫu" có chọn giai đoạn; nút "Thêm thủ tục".
   - *Gói thầu*, *Hợp đồng*: danh sách của dự án + nút thêm gắn sẵn dự án.
   - *Vốn và giải ngân* (`finance`): chọn năm · 4 ô số · biểu đồ tháng · bảng kế hoạch vốn · bảng giải ngân, đều có thêm/sửa/xóa.
   - *Tiến độ*: bảng mốc (thêm/sửa/xóa) · khối % khối lượng + nút cập nhật · nhật ký.
   - *GPMB* (khi có khóa `gpmb`): các thanh tiến độ + diện tích + liên kết sang phân hệ GPMB.
   - Chân trang: Sửa · Chuyển giai đoạn · Cập nhật tiến độ · Xóa (theo `perms.manage`).
4. **Danh sách gói thầu** — lọc (tìm, dự án, lĩnh vực, trạng thái) → bảng → ngăn chi tiết gói thầu (kế hoạch lựa chọn nhà thầu + kết quả) với Sửa · Ghi kết quả · Xóa.
5. **Danh sách hợp đồng** — lọc (tìm, dự án, trạng thái, "Đang bảo hành") → bảng.
6. **Chi tiết hợp đồng** — cột chính: thông tin · giá trị và thanh toán · phụ lục (thêm/sửa/xóa) · bảo lãnh (thêm/sửa/giải tỏa/xóa) · tạm ứng–thanh toán (ghi nhận/sửa/xóa); cột phụ: nghiệm thu–bảo hành–quyết toán (biểu mẫu riêng) · đánh giá nhà thầu · tệp hợp đồng.
7. **Danh sách nhà thầu** → **Chi tiết nhà thầu**: thông tin · hợp đồng đã ký · gói thầu đã trúng · đánh giá (thêm/xóa).
8. **Vốn và giải ngân** — 4 thẻ con: Tổng hợp (ô số, biểu đồ tháng, theo nguồn, theo dự án × nguồn) · Kế hoạch vốn · Giải ngân · Bảo lãnh sắp hết hạn (chọn số ngày, "Gửi nhắc hạn ngay"); thanh lọc chung: năm, dự án, nguồn vốn.
9. **Báo cáo** — chọn 1 trong 3 loại → bộ lọc riêng từng loại + đơn vị tính → vùng báo cáo dựng theo `columns` máy chủ trả → nút Xuất Excel, In; báo cáo giám sát có nút "Vướng mắc, kiến nghị" trên từng dòng.
10. **Cấu hình** — băng lưu ý "giá trị mặc định cần các phòng xác nhận" · thẻ tham số nhắc hạn · thẻ chỉ tiêu 12 tháng · thẻ cột báo cáo giám sát · lưới thẻ 10 danh mục (hiện tối đa 40 dòng mỗi thẻ) + hộp sửa danh mục dạng bảng.
11. **Hộp thoại dùng chung** — biểu mẫu 2 cột có nhóm trường, lỗi hiện ngay dưới ô; hộp xác nhận xóa nêu rõ điều kiện không xóa được; hộp tệp đính kèm.

Trạng thái phải có ở mọi màn: đang tải, rỗng (kèm nút thêm nếu có quyền), lỗi mạng (Thử lại), thiếu quyền (403, nêu quyền cần xin), không tìm thấy (404).

## 4. Base / Lark có mà hệ thống CHƯA có (cả máy chủ lẫn giao diện)

**Base không có phân hệ tương ứng** (theo `docs/song-song/doi-chieu-base-E-rieng.md`: phân hệ đặc thù của Ban, chuẩn hoàn thiện là đủ tuyến + đúng nghiệp vụ). Không có `docs/lark/ipm*.md`; chỉ có vỏ chung ở `docs/lark/shell-ui-pii-modules.md` §2.5 và `mockups/ipm.html`. Các điểm còn thiếu so với nghiệp vụ, thấy rõ trong mã:

| Chức năng | Nguồn (Base app / Lark) | Mức cần | Ghi chú |
|---|---|---|---|
| Lịch nhắc tự động hằng ngày (bảo lãnh, mốc tiến độ) chạy ở máy chủ Rust | Nghiệp vụ (ghi chú đầu `ipm.rs`) | Cao | Hiện lịch 07:40 vẫn do Node chạy; Rust chỉ có chạy tay `POST /api/ipm/reminders/run`. |
| Tìm kiếm toàn cục, ô tổng hợp trang chủ, bàn giao dự án khi cán bộ nghỉ việc | Nghiệp vụ (hook của Node, tài liệu nhóm E) | Vừa | Chưa có tuyến Rust. |
| Sửa một đánh giá nhà thầu | Nghiệp vụ | Thấp | Chỉ có thêm và xóa. |
| Tệp đính kèm cho gói thầu (hồ sơ mời thầu, QĐ phê duyệt kết quả) | Nghiệp vụ | Vừa | Thực thể `ipm_package` đã đăng ký quyền tệp nhưng chưa giao diện nào gắn. |
| Nhập hàng loạt từ Excel (dự án, hợp đồng, kế hoạch vốn) | Lark (bảng nhập liệu) | Vừa | Không có tuyến nhập. |
| Xem nhật ký thay đổi ngay trong chi tiết dự án, hợp đồng | Lark (lịch sử bản ghi) | Vừa | Máy chủ có ghi nhật ký cho mọi thao tác nhưng không có tuyến `ipm` để đọc. |
| Biểu đồ đường thời gian (kiểu Gantt) cho mốc tiến độ và thời hạn hợp đồng | Lark (vỏ §2.5 chỉ nêu thẻ, chưa có thiết kế) | Thấp | Dữ liệu đã đủ ở `…/progress` và hợp đồng; chỉ cần giao diện. |
| Trình duyệt/ký hồ sơ thanh toán trước khi ghi nhận giải ngân | Nghiệp vụ | Vừa | Giải ngân hiện là ghi nhận thủ công, không gắn phiếu quy trình. |
| Xuất báo cáo ra Word/PDF theo mẫu biểu cấp trên | Nghiệp vụ | Thấp | Chỉ có Excel và in từ trình duyệt; mẫu biểu chỉ đổi được tên cột. |

Lưu ý: tài liệu nhóm E ghi "xuất .xlsx còn proxy Node", nhưng mã hiện tại đã có `ipm/xlsx.rs` và ba tuyến báo cáo tự trả tệp `.xlsx` — coi mã là đúng.

## 5. Thứ tự làm đề nghị

1. **Khung + đường dẫn:** tách đường dẫn cho từng thẻ và từng bản ghi (dự án kèm thẻ con, hợp đồng, nhà thầu), đưa bộ lọc lên chuỗi truy vấn; ẩn thẻ Vốn khi không có `perms.finance`. Việc này mở khóa liên kết từ thông báo nhắc hạn.
2. **Danh mục dự án đủ bộ lọc:** trạng thái mặc định "đang triển khai + tạm dừng", nhóm, nguồn vốn, năm, "Tôi phụ trách", cột phụ trách, ô thống kê theo giai đoạn.
3. **Chi tiết dự án – hoàn thiện ghi:** sửa/xóa quyết định; thêm/sửa đầy đủ/xóa thủ tục pháp lý + nạp mẫu theo giai đoạn; sửa/xóa mốc tiến độ (nhập ngày thực tế, % mốc).
4. **Chi tiết hợp đồng – hoàn thiện ghi:** phụ lục thêm/sửa/xóa; bảo lãnh sửa/xóa; sửa/xóa lần giải ngân; biểu mẫu nghiệm thu – bảo hành – quyết toán riêng có hai ô ghi chú; thêm đánh giá nhà thầu.
5. **Vốn và giải ngân:** biểu đồ theo tháng + bảng số liệu; lọc dự án, nguồn vốn; sửa kế hoạch vốn và lần giải ngân; thẻ "Bảo lãnh sắp hết hạn" có chọn số ngày và nút gửi nhắc; thẻ Vốn trong chi tiết dự án có chọn năm + biểu đồ.
6. **Báo cáo:** màn xem 3 báo cáo dựng theo `columns`, bộ lọc, đơn vị tính, xuất Excel đúng bộ lọc, in có tiêu đề/chữ ký, nhập vướng mắc – kiến nghị.
7. **Tệp đính kèm và bình luận:** một thành phần dùng chung gọi `/api/files`, `/api/comments` cho `ipm_project`, `ipm_legal`, `ipm_contract`; xử lý 403 đúng quy tắc quyền.
8. **Cấu hình:** tham số, chỉ tiêu 12 tháng, cột báo cáo giám sát, sửa/khôi phục danh mục.
9. **Nhà thầu và phần còn lại:** thêm/xóa đánh giá ở chi tiết nhà thầu; lọc gói thầu theo dự án/lĩnh vực, hợp đồng theo dự án/"Đang bảo hành"; liên kết dự án Công việc; thẻ GPMB đầy đủ + liên kết sang phân hệ GPMB.
10. **Rà quyền lần cuối** bằng 4 loại tài khoản: chỉ `ipm.view`, `ipm.manage`, `ipm.finance`, quản trị `*` — kiểm cột tiền, khối tài chính, nút ghi, tệp hợp đồng đúng theo bảng "Quy tắc quyền". Khi dựng và chụp màn hình dùng `?preview=sample`, không dùng số liệu thật.
