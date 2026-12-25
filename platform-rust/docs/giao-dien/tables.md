# Giao diện `tables` — Bảng dữ liệu : đối chiếu cũ ↔ `/ui` ↔ API

> Tệp cũ: public/js/modules/tables.js (980 dòng) · Tệp mới: platform-rust/web/src/views/TablesView.vue (126 dòng) + views/tables/ (17 tệp .vue: TableWorkspace, RecordsTab, RecordDrawer, ColumnsTab, ColumnModal, CellInput, CellValue, FilterSortPanel, FormsTab, FormModal, ImportModal, LinkPicker, MembersTab, SettingsModal, TableFormModal, TrashTab, ViewModal) + helpers.js + api/tables.js (2.193 dòng) · Ngày lập: 25/12/2026

## 1. Tóm tắt

- Số chức năng (dòng bảng mục 2): 90 · `/ui` đã Có: 76 · Một phần: 7 · Thiếu: 7 → mức phủ ≈ **88%** (Có = 1, Một phần = 0,5)
- **Đây là phân hệ được dựng lại đầy đủ nhất trong `/ui`.** Toàn bộ 6 màn chính đã có: danh sách bảng, không gian làm việc 5 tab (Dữ liệu · Thùng rác · Cột · Phân quyền · Biểu mẫu công khai), 4 kiểu hiển thị (Lưới · Kanban · Lịch · Thư viện), ngăn kéo bản ghi kèm bình luận và lịch sử, nhập Excel 2 bước, cấu hình biểu mẫu công khai. Mọi tuyến `/api/tables/*` mà giao diện cũ dùng đều đã có trong Rust — chỉ `PUT /api/tables/settings` còn đi qua Node (proxy), nhưng vẫn gọi được từ `/ui`.
- **Thiếu lớn nhất: không sửa được dữ liệu ngay trên lưới.** Giao diện cũ cho bấm vào ô để sửa tại chỗ (Enter lưu, Esc hủy), bật/tắt ô đánh dấu bằng một cú bấm. `/ui` buộc mở ngăn kéo cho từng bản ghi — nhập liệu hàng loạt kiểu bảng tính chậm hơn hẳn. Đây là thao tác dùng nhiều nhất của một "sổ theo dõi".
- **Không sắp xếp được bằng cách bấm tiêu đề cột**: `/ui` đặt `sortable: false` cho mọi cột lưới, phải mở ngăn Lọc/Sắp xếp. Giao diện cũ bấm tiêu đề để xoay vòng tăng → giảm → bỏ.
- **Nhập Excel bỏ tùy chọn "dòng đầu tiên là tiêu đề"**: `/ui` luôn coi dòng 1 là tiêu đề, nên tệp không có dòng tiêu đề sẽ mất bản ghi đầu tiên. Màn ghép cột cũng chỉ xem trước một giá trị mẫu mỗi cột (cũ: 8 dòng), và không hiện tiến độ khi nhập nhiều lô.
- **Bộ lọc và chế độ xem không ghi lên địa chỉ**: `/ui` chỉ đưa `table`, `tab`, `record` lên địa chỉ; đổi tab là mất bộ lọc đang dùng, không gửi được liên kết tới "bảng đang lọc theo điều kiện X" (giao diện cũ cũng chỉ có `?view=`, nhưng ít nhất giữ được chế độ xem).
- **Vài lời nhắc nghiệp vụ bị mất**: không còn nhắc "bản ghi trong thùng rác tự xóa sau 90 ngày", không còn giải thích ba vai trò Quản lý / Biên tập / Xem trong màn phân quyền, không còn cảnh báo khi bảng mới tạo chỉ có cột "Tên".
- Điểm tốt vượt bản cũ: cột có `hidden` (ẩn mặc định) và `width` (độ rộng), lọc theo cột **Liên kết** và toán tử `in` cho cột Chọn một, Lịch lọc theo tháng **ở máy chủ** (bản cũ tải 1.000 bản ghi rồi lọc trên trình duyệt), nhập được tệp CSV/TSV, báo trước **danh sách lựa chọn mới sẽ thêm** khi nhập, thêm thẻ ngay từ làn Kanban, chọn số dòng mỗi trang, xuất được cả CSV lẫn XLSX.

## 2. Bảng chức năng (theo giao diện cũ)

### A. Danh sách bảng (`/tables`)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 1 | Đầu trang | Tiêu đề, mô tả; nút **Cấu hình biểu mẫu công khai**, **Tạo bảng** | GET /api/tables/meta | **Có** | `meta.perms`: `create` (`tables.create`), `manage_all` (`tables.manage_all`), `forms` (`tables.public_forms`), `settings` (`admin.settings.manage`). `/ui` thêm nút Tải lại. |
| 2 | Bộ lọc | Tìm bảng theo tên, mô tả (bỏ dấu) | GET /api/tables?q= | **Một phần** (lọc phía trình duyệt trên danh sách đã tải, có thêm trường người quản lý) | Máy chủ so khớp `name` + `description` sau khi bỏ dấu. Danh sách không phân trang nên lọc trình duyệt vẫn chạy đúng với quy mô hiện tại. |
| 3 | Bảng | Mỗi dòng: tên bảng (đậm) + mô tả rút gọn | GET /api/tables | **Có** | |
| 4 | Bảng | Cột **Vai trò của tôi** (huy hiệu), **Bản ghi**, **Cột** | GET /api/tables | **Có** | `my_role` ∈ `manager` Quản lý · `editor` Biên tập · `viewer` Xem (nhãn ở `meta.roles`). `record_count`, `column_count` do máy chủ đếm sẵn. |
| 5 | Bảng | Cột **Biểu mẫu đang mở** (số biểu mẫu `enabled`) | GET /api/tables | **Một phần** (chỉ gộp thành ô số tổng "Biểu mẫu đang mở", không có trên từng dòng) | Trường `form_count`. Cần nhìn được bảng nào đang nhận dữ liệu từ ngoài. |
| 6 | Bảng | Cột **Người quản lý**, **Cập nhật**; bấm dòng để mở bảng | GET /api/tables | **Có** | `owner_id`, `owner_name`, `updated_at`. Giao diện cũ hiện thời gian tương đối ("3 ngày trước"), `/ui` hiện ngày giờ đầy đủ. |
| 7 | Tạo bảng | Hộp thoại: tên bảng, mô tả, người quản lý chính | POST /api/tables `{ name, description, owner_id }` → `{ id }` | **Có** | Tên ≤ 150 ký tự, mô tả ≤ 2000. Bỏ trống `owner_id` = người tạo. Xong thì mở thẳng bảng mới. Giao diện cũ có dải nhắc "Bảng mới chỉ có sẵn cột Tên (cột chính, bắt buộc); hãy thêm cột và phân quyền" — nên giữ lại. |
| 8 | Trạng thái rỗng | Thông điệp riêng khi chưa có bảng nào / không tìm thấy | — | **Có** | Bản cũ gợi ý "đề nghị người quản lý bảng cấp quyền". |
| 9 | Cấu hình | **Bật/tắt biểu mẫu công khai toàn hệ thống** | GET /api/tables/settings · **PUT /api/tables/settings → Node (proxy)** | **Có** | Trả `public_forms_enabled`, `public_rate_ip`, `public_rate_form_day`, `secure`, `https_configured`, `forms_count`. Chỉ người có `admin.settings.manage`; không có quyền → 403, hiện màn báo lỗi. |
| 10 | Cấu hình | Giới hạn **số lần gửi/IP trong 10 phút** (1–100) và **số phản hồi/biểu mẫu/ngày** (10–20000); cảnh báo khi máy chủ không chạy HTTPS; số biểu mẫu đang mở | GET /api/tables/settings | **Có** | `secure` suy từ `X-Forwarded-Proto`. Mặc định 5 và 500. |

### B. Khung trang một bảng (`/tables/:id` → `/tables?table=:id`)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 11 | Đầu trang | Tên bảng, mô tả, huy hiệu vai trò, số bản ghi + số cột, đường dẫn quay lại danh sách | GET /api/tables/{id} | **Có** | Trả `name, description, owner_id, owner_name, my_role, record_count, trash_count, columns[], perm{}, public_forms_enabled`. |
| 12 | Đầu trang | **Sửa thông tin bảng** (tên, mô tả, người quản lý chính) | PUT /api/tables/{id} | **Có** | Theo `perm.manage`. Đổi người quản lý sang người đã nghỉ việc → 400. |
| 13 | Đầu trang | **Xóa bảng** cùng toàn bộ bản ghi; khi bảng đang được bảng khác liên kết thì hỏi lại rồi **xóa bắt buộc** | DELETE /api/tables/{id} · DELETE /api/tables/{id}?force=1 | **Có** | Theo `perm.manage`. Lần đầu máy chủ trả 400 kèm lời nhắc có liên kết; `/ui` chuyển nút thành "Xóa bắt buộc". Cảnh báo "các biểu mẫu công khai sẽ ngừng nhận phản hồi" nên nói rõ số bản ghi sẽ mất. |
| 14 | Điều hướng | Chuyển giữa các phần của bảng; tab nằm trên địa chỉ; màn báo lỗi rõ ràng khi 403/404 | — | **Có** | Giao diện cũ gom trong menu **Khác** (Quản lý cột · Phân quyền · Biểu mẫu công khai · Thùng rác · Sửa · Xóa). `/ui` đổi thành 5 tab: Dữ liệu · Thùng rác (`perm.edit`, kèm `trash_count`) · Cột · Phân quyền · Biểu mẫu công khai (`perm.manage`). Giữ cách của `/ui`. |
| 15 | Quyền | Ẩn/hiện mọi nút theo cờ quyền của bảng | GET /api/tables/{id} → `perm` | **Có** | `perm.view` (luôn true khi xem được), `perm.edit` (vai trò ≠ viewer), `perm.manage` (vai trò = manager), `perm.forms` (manager **và** có quyền `tables.public_forms`). Không tự suy quyền từ vai trò ở giao diện. |

### C. Kiểu hiển thị Lưới (tab Dữ liệu)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 16 | Lưới | Bảng dữ liệu: cột STT + các cột đang hiện, cuộn ngang, cột chính in đậm mở bản ghi | GET /api/tables/{id}/records?page=&size= | **Có** | Trả `{ total, page, size, records[] }`; mỗi bản ghi: `id, seq, label, data{}, files{}, links{}, source, form_id, created_by, created_at, updated_by, updated_at` (+ `deleted_at` khi ở thùng rác). Khóa ô trong `data` là `c<id cột>`. `size` tối đa 1000. |
| 17 | Lưới | Hiển thị đúng từng kiểu ô: số/tiền (thập phân + đơn vị), ngày (kèm giờ nếu có), chọn một/nhiều (nhãn có màu), ô đánh dấu, người dùng (tên), tệp (liên kết tải), liên kết (nhãn + cột tra cứu trong chú giải), văn bản dài rút gọn | GET /api/tables/{id}/records | **Có** | Tải tệp: GET /api/files/{id} (Node proxy); ảnh xem trực tiếp thêm `?inline=1`. Bản ghi liên kết mà người xem không được xem bảng nguồn trả `{ id, hidden: true }` → hiện "(không có quyền xem)", không lộ nhãn. |
| 18 | Lưới | **Sửa trực tiếp trong ô** (bấm ô → ô nhập theo kiểu cột, Enter lưu, Esc hủy, rời ô thì lưu); bật/tắt **ô đánh dấu** bằng một cú bấm; cột Công thức không sửa | PUT /api/tables/{id}/records/{rid} `{ data: { c<id>: giá trị } }` → `{ record }` | **Có** (`InlineGrid.vue`, gửi sửa từng phần và cập nhật dòng tại chỗ) | Thao tác dùng nhiều nhất của phân hệ. Máy chủ nhận **sửa từng phần**: chỉ gửi ô đã đổi, các ô khác giữ nguyên. Trả về bản ghi đã tính lại công thức → thay dòng tại chỗ, không tải lại cả trang. Với kiểu Chọn nhiều, Người dùng, Tệp, Liên kết thì bản cũ mở ngăn bản ghi thay vì sửa tại ô. |
| 19 | Lưới | **Sắp xếp bằng cách bấm tiêu đề cột** (tăng → giảm → bỏ) kèm mũi tên chỉ hướng | GET /api/tables/{id}/records?sort=[{"col":"c3","dir":"asc"}] | **Có** (`InlineGrid.vue`, bấm tiêu đề cột xoay `asc` → `desc` → bỏ) | `/ui` đặt `sortable: false` cho mọi cột, chỉ sắp xếp được trong ngăn Lọc/Sắp xếp. Máy chủ sắp xếp cột Chọn một theo **thứ tự lựa chọn đã khai**, không theo bảng chữ cái. |
| 20 | Lưới | **Chọn dòng** bằng ô đánh dấu + chọn tất cả dòng trên trang | — | **Có** | Chỉ hiện khi `perm.edit`. |
| 21 | Lưới | **Xóa hàng loạt** các dòng đã chọn vào thùng rác (hỏi xác nhận, báo số lượng) | POST /api/tables/{id}/records/bulk-delete `{ ids[] }` → `{ deleted }` | **Có** | Tối đa 5.000 mã mỗi lần. Vai trò `editor` trở lên. |
| 22 | Lưới | **Phân trang** + tổng số bản ghi | GET /api/tables/{id}/records?page=&size= | **Có** | `/ui` thêm bộ chọn số dòng mỗi trang (20/50/100/200) và tự lùi về trang cuối còn dữ liệu sau khi xóa hết trang hiện tại. |
| 23 | Lưới | Trạng thái rỗng phân biệt "chưa có bản ghi" / "không khớp điều kiện lọc", kèm gợi ý "Thêm bản ghi hoặc Nhập Excel" cho người sửa được | — | **Có** (`emptyTitle` trong `RecordsTab.vue`) | |

### D. Kanban, Lịch, Thư viện ảnh

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 24 | Thanh công cụ | Đổi kiểu hiển thị: **Bảng · Kanban · Lịch · Thư viện** | — | **Có** | Lưu trong cấu hình chế độ xem (`config.mode`). |
| 25 | Kanban | Chọn **cột Chọn một** để chia làn; mỗi làn có nhãn màu + số thẻ; thêm làn **Chưa phân loại**; thẻ hiện tên bản ghi + tối đa 3–4 trường phụ | GET /api/tables/{id}/records?page=1&size=1000 | **Có** | Làn lấy từ `column.options.choices[] = { label, color }`. `/ui` thêm nút "+ Thêm" ngay trong làn (tạo bản ghi đã đặt sẵn giá trị làn đó). |
| 26 | Kanban | **Kéo thả thẻ** sang làn khác để đổi giá trị cột | PUT /api/tables/{id}/records/{rid} `{ data: { c<id>: "nhãn" } }` | **Có** | Chỉ khi `perm.edit`. Thả vào "Chưa phân loại" thì gửi `null`. |
| 27 | Kanban | Báo khi bảng chưa có cột kiểu **Chọn một** (kèm hướng dẫn thêm cột) | — | **Có** | |
| 28 | Kanban / Lịch | Cảnh báo chỉ hiển thị 1.000 bản ghi đầu trên tổng số, đề nghị thu hẹp bộ lọc | GET /api/tables/{id}/records | **Có** | |
| 29 | Lịch | Chọn **cột Ngày**; lưới tháng T2–CN; chuyển tháng trước/sau; thẻ bản ghi trong từng ô ngày; báo khi bảng chưa có cột Ngày | GET /api/tables/{id}/records?filters=[{"col":"c<id>","op":"between","value":…,"value2":…}] | **Có** | `/ui` lọc khoảng ngày của tháng **ở máy chủ** (chỉ khi bộ lọc đang là "thỏa tất cả"), nên không bị giới hạn 1.000 bản ghi như bản cũ. |
| 30 | Thư viện | Chọn **cột Tệp** làm ảnh bìa; thẻ có ảnh + tên bản ghi + trường phụ; không có ảnh thì hiện ô trống | GET /api/tables/{id}/records | **Có** | Bản cũ nhận ảnh theo đuôi tệp, `/ui` theo `mime` của tệp (chuẩn hơn). Ảnh lấy ở GET /api/files/{id}?inline=1. |
| 31 | Mọi kiểu | Bấm thẻ / dòng để mở bản ghi | GET /api/tables/{id}/records/{rid} | **Có** | |

### E. Lọc, sắp xếp, cột hiển thị, chế độ xem

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 32 | Tìm | Ô **tìm trong bảng** (gõ đến đâu lọc đến đó, có độ trễ) | GET /api/tables/{id}/records?q= | **Có** | Máy chủ tìm trên các cột chữ (bỏ dấu), **bỏ qua nhãn bản ghi liên kết thuộc bảng người dùng không được xem**. |
| 33 | Lọc | **Nhiều điều kiện lọc**, chọn thỏa **tất cả (VÀ)** hay **một trong (HOẶC)**; thêm/bỏ từng điều kiện | GET /api/tables/{id}/records?filters=<JSON>&match=all\|any | **Có** | Mảng `[{ col, op, value, value2? }]`, `col` = `c<id>` hoặc cột hệ thống. `/ui` giới hạn 30 điều kiện. |
| 34 | Lọc | **Toán tử theo kiểu cột** và ô nhập giá trị tương ứng (danh sách lựa chọn, chọn người, chọn ngày + "đến ngày", số, chữ) | (tham số `filters`) | **Có** | Chữ: `contains, not_contains, eq, neq, starts` · Số/Tiền/Công thức: `eq, neq, gt, gte, lt, lte` · Ngày: thêm `between, today, overdue` · Chọn một: `eq, neq, in` · Chọn nhiều: `has, not_has` · Người dùng: `eq, neq` (giá trị `me` = tôi) · Liên kết: `has, not_has` · Ô đánh dấu: `checked, unchecked` · mọi kiểu: `empty, not_empty`. |
| 35 | Lọc | Lọc theo **cột hệ thống**: Số thứ tự, Ngày tạo, Ngày cập nhật, Người tạo | (tham số `filters`) | **Có** | Khóa `_seq`, `_created_at`, `_updated_at`, `_created_by`. |
| 36 | Lọc | **Bỏ toàn bộ lọc và sắp xếp** bằng một nút | — | **Có** | |
| 37 | Sắp xếp | Sắp xếp **tối đa 3 mức**, mỗi mức chọn cột + tăng/giảm | GET /api/tables/{id}/records?sort=<JSON> | **Có** | `[{ col, dir }]`, `dir` ∈ `asc`/`desc`. |
| 38 | Cột hiển thị | Chọn cột nào hiện trên lưới (và khi xuất Excel) | (tham số `hidden` khi xuất) | **Có** | Bản cũ **không cho ẩn cột chính**; `/ui` cho ẩn mọi cột — nên khóa lại cột chính để lưới không còn nhãn. Cột có `hidden = 1` được ẩn sẵn khi mở bảng. |
| 39 | Chế độ xem | Chọn **chế độ xem đã lưu** (riêng tôi / dùng chung) và nạp lại bộ lọc, sắp xếp, cột ẩn, kiểu hiển thị | GET /api/tables/{id}/views | **Có** | Trả `id, name, shared, mine, config{}, created_by, created_by_name`. Máy chủ chỉ trả chế độ xem dùng chung hoặc của chính mình, và lọc tiếp theo `config.audience`. `/ui` chuẩn hóa lại giá trị lọc đã lưu (chuỗi → số/mảng) và bỏ điều kiện trỏ vào cột đã xóa. |
| 40 | Chế độ xem | **Lưu chế độ xem mới** hoặc **cập nhật** chế độ xem đang chọn | POST /api/tables/{id}/views `{ name, shared, config }` · PUT /api/tables/{id}/views/{vid} | **Có** | Bản cũ dùng ô "Tạo chế độ xem mới (không ghi đè)"; `/ui` tách thành hai nút Lưu / Cập nhật. Chỉ sửa được khi là chế độ xem của mình, hoặc dùng chung và `perm.manage`. |
| 41 | Chế độ xem | **Dùng chung cho mọi người xem bảng** + giới hạn chỉ hiện với **người** hoặc **phòng** (gồm phòng con) | (trong `config.audience[] = { kind: user\|dept, ref_id }`) | **Có** | Chỉ `perm.manage`. Giới hạn này **chỉ ẩn chế độ xem khỏi danh sách**, không thu hẹp quyền xem dữ liệu — phải ghi rõ dòng nhắc này. |
| 42 | Chế độ xem | **Xóa chế độ xem** đang chọn (hỏi xác nhận) | DELETE /api/tables/{id}/views/{vid} | **Có** | |
| 43 | Điều hướng | Chế độ xem và bộ lọc nằm trên địa chỉ (gửi được liên kết tới bảng đang lọc) | — | **Thiếu** | Bản cũ có `?view=<id>`. `/ui` chỉ đưa `table`, `tab`, `record` lên địa chỉ: đổi tab là mất bộ lọc. Tối thiểu nên có `view`, `mode`, `q`. |

### F. Bản ghi (ngăn kéo chi tiết)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 44 | Bản ghi | Mở bản ghi: tiêu đề là nhãn bản ghi (hoặc "Bản ghi <STT>"); báo khi bản ghi đang ở thùng rác | GET /api/tables/{id}/records/{rid} | **Có** | Trả thêm `history[]`, `form_name`, `can_edit`. `can_edit` = vai trò ≠ viewer **và** bản ghi chưa bị xóa — dùng cờ này, đừng tự suy. 403/404 → màn báo lỗi riêng. |
| 45 | Bản ghi | **Biểu mẫu nhập theo định nghĩa cột**: chữ, văn bản dài, số, tiền (kèm đơn vị), ngày (± giờ), chọn một, chọn nhiều, ô đánh dấu, người dùng (một/nhiều), tệp, liên kết; dấu bắt buộc; dòng hướng dẫn nhập | POST /api/tables/{id}/records `{ data }` · PUT /api/tables/{id}/records/{rid} `{ data }` | **Có** | Giới hạn: chữ 1.000 ký tự, văn bản dài 20.000. Mô tả cột hiện thành dòng hướng dẫn. |
| 46 | Bản ghi | Chế độ **chỉ xem** khi không sửa được; cột **Công thức** luôn chỉ đọc (báo "Tự tính sau khi lưu" khi thêm mới) | GET /api/tables/{id}/records/{rid} | **Có** | Máy chủ tính lại công thức mỗi lần lưu; đừng gửi giá trị cột công thức lên. |
| 47 | Bản ghi | **Tệp đính kèm** trong ô kiểu Tệp: tải lên nhiều tệp, bỏ tệp, tải về, hiện dung lượng, chặn khi vượt số tệp tối đa | POST /api/files (Node proxy) → mảng mã tệp trong `data` | **Có** | `options.max_files` (mặc định 5, tối đa 10). Giá trị ô là mảng mã tệp; tên tệp tra trong `files` của bản ghi. |
| 48 | Bản ghi | **Chọn bản ghi liên kết** bằng hộp tìm-chọn (một hoặc nhiều), hiện nhãn bản ghi đã chọn | GET /api/tables/{id_bảng_nguồn}/options?q=&limit= | **Có** | Trả `[{ id, label }]`, mặc định 50 kết quả. Ô có bản ghi bị che (`hidden`) thì khóa sửa để không ghi đè mất liên kết. |
| 49 | Bản ghi | **Kiểm tra trường bắt buộc ngay trên giao diện** trước khi gửi (báo lỗi tại từng ô) | — | **Thiếu** | `/ui` để máy chủ báo lỗi rồi hiện thông báo nổi — người nhập phải tự dò ô nào thiếu. Dữ liệu bắt buộc nằm ở `column.required`. |
| 50 | Bản ghi | **Lưu** / **Thêm bản ghi**; chỉ gửi những ô đã thay đổi | POST /api/tables/{id}/records · PUT /api/tables/{id}/records/{rid} | **Có** | `/ui` làm đúng: gửi sửa từng phần nên ô bị che không bị ghi đè. Giới hạn 40.000 bản ghi mỗi bảng. |
| 51 | Bản ghi | **Xóa bản ghi** vào thùng rác (hỏi xác nhận, nhắc khôi phục được) | DELETE /api/tables/{id}/records/{rid} | **Có** | Theo `can_edit`. |
| 52 | Bản ghi | Dòng thông tin: tạo lúc nào, ai tạo, **nguồn dữ liệu** (nhập tay / nhập Excel / biểu mẫu công khai "<tên biểu mẫu>" / liên kết tự động / module khác / dữ liệu thử), sửa lần cuối lúc nào, ai sửa | GET /api/tables/{id}/records/{rid} | **Có** | `source` ∈ `app, import, form, automation, service, test`; `form_name` khi đến từ biểu mẫu. |
| 53 | Bản ghi | **Lịch sử thay đổi** dạng dòng thời gian: ai, hành động (tạo / sửa / chuyển vào thùng rác / khôi phục), ghi chú, và từng ô đổi "trước → sau" | GET /api/tables/{id}/records/{rid} → `history[]` | **Có** | Tối đa 200 mục. `changes[] = { c (mã cột), n (tên cột), f (trước), t (sau) }`. Ô của cột liên kết thuộc bảng không được xem **bị che sẵn ở máy chủ**. Người gửi biểu mẫu công khai hiện là "Biểu mẫu công khai". |
| 54 | Bản ghi | **Trao đổi (bình luận)** trong bản ghi | /api/comments (Node proxy), thực thể `tables_record` | **Có** | |
| 55 | Điều hướng | Mở thẳng một bản ghi bằng địa chỉ `?record=<id>` | — | **Có** (`openRecord` ghi `?record=` và `closeDrawer` xóa `?record=`) | Cần ghi hai chiều để gửi được liên kết tới một bản ghi và để nút Quay lại của trình duyệt hoạt động. |

### G. Quản lý cột (tab Cột)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 56 | Danh sách cột | Liệt kê cột: tên, kiểu, cột chính, bắt buộc, công thức, bảng liên kết, danh sách lựa chọn, mô tả; số cột / giới hạn | GET /api/tables/{id} → `columns[]` | **Có** | Mỗi cột: `id, key (c<id>), name, type, type_label, required, is_primary, hidden, width, description, options{}`. Giới hạn ở `meta.limits.columns` = 100. |
| 57 | Thêm / sửa cột | 12 kiểu cột: Văn bản, Văn bản dài, Số, Tiền, Ngày, Chọn một, Chọn nhiều, Ô đánh dấu, Người dùng, Tệp, Công thức, Liên kết bảng khác | POST /api/tables/{id}/columns · PUT /api/tables/{id}/columns/{cid} | **Có** | Danh mục kiểu ở `meta.types`. Cột chính luôn là Văn bản và không đổi kiểu, không bỏ bắt buộc. Đổi kiểu cột làm chuyển đổi dữ liệu cũ (giá trị không chuyển được sẽ trống) — `/ui` chỉ cho đổi trong nhóm chuyển được (chữ, số, tiền, ngày, chọn, đánh dấu, người dùng), không cho đổi sang/từ Công thức, Liên kết, Tệp. |
| 58 | Thêm / sửa cột | **Danh sách lựa chọn** cho Chọn một / Chọn nhiều: thêm, sửa nhãn, xóa, đặt màu (7 màu) | (trong `options.choices[] = { label, color }`) | **Có** | `meta.colors` = blue, green, orange, red, violet, cyan, gray. Tối đa 100 lựa chọn. **Đổi tên lựa chọn sẽ cập nhật mọi bản ghi; bỏ lựa chọn sẽ xóa giá trị đó khỏi bản ghi** — nhắc rõ trước khi lưu (bản cũ có dòng nhắc này, `/ui` chưa). |
| 59 | Thêm / sửa cột | Tham số theo kiểu: số chữ số thập phân (0–6), đơn vị tiền, kèm giờ phút, cho chọn nhiều, số tệp tối đa mỗi ô (1–10) | (trong `options`) | **Có** | `decimals, unit, with_time, multi, max_files`. |
| 60 | Thêm / sửa cột | **Liên kết bảng khác**: chọn bảng đích + chọn **cột tra cứu hiển thị kèm (tối đa 5)**; đã tạo thì không đổi bảng đích | (trong `options.table_id, multi, lookup_cols[]`) | **Có** | Danh sách bảng đích lấy từ GET /api/tables (chỉ bảng người dùng xem được). Cột tra cứu bỏ cột chính, cột Liên kết và cột Tệp. |
| 61 | Thêm / sửa cột | **Công thức**: ô soạn, chip chèn nhanh `{Tên cột}`, nút **Kiểm tra công thức** báo hợp lệ + thử trên bản ghi mới nhất hoặc báo lỗi cú pháp | POST /api/tables/{id}/formula/check `{ formula, col_id }` → `{ ok, error, sample }` | **Có** | Cú pháp: `+ − * / %`, so sánh, hàm SUM, AVG, MIN, MAX, ROUND, ABS, CEIL, FLOOR, IF, AND, OR, NOT. Chỉ tham chiếu được cột Số, Tiền, Công thức, Ô đánh dấu, Ngày (tính theo ngày). Máy chủ chặn công thức vòng tròn. |
| 62 | Danh sách cột | **Đổi vị trí cột** lên / xuống (cột chính luôn đứng đầu) | POST /api/tables/{id}/columns/reorder `{ ids[] }` | **Có** | Gửi đủ mảng mã cột theo thứ tự mới. |
| 63 | Danh sách cột | **Xóa cột** (hỏi xác nhận: dữ liệu của cột ở mọi bản ghi mất, không khôi phục) | DELETE /api/tables/{id}/columns/{cid} | **Có** | Không xóa được cột chính. Phản hồi có `forms_updated` = số biểu mẫu công khai được gỡ trường theo — `/ui` đã báo. |
| 64 | Thêm / sửa cột | **Ẩn mặc định** và **độ rộng cột trên lưới** (60–800) | (thuộc thân cột: `hidden`, `width`) | **Có** | `/ui` mới có, bản cũ không có — giữ lại. |

### H. Phân quyền bảng (tab Phân quyền)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 65 | Phân quyền | Xem và đổi **người quản lý chính** | GET /api/tables/{id}/members · PUT /api/tables/{id}/members `{ owner_id, members[] }` | **Có** | Trả `{ owner_id, owner_name, members[{ kind, ref_id, role, name }] }`. Người không quản lý thì chỉ xem (tên, vai trò). |
| 66 | Phân quyền | Danh sách người và phòng được chia sẻ + đổi **vai trò** từng dòng + bỏ khỏi danh sách | PUT /api/tables/{id}/members | **Có** | Vai trò: Quản lý / Biên tập / Xem. Tối đa 300 người hoặc phòng. |
| 67 | Phân quyền | **Thêm người** hoặc **thêm phòng** kèm vai trò | GET /api/directory/users (Node proxy) · PUT /api/tables/{id}/members | **Có** | Gán cho phòng thì áp dụng **cả phòng con**; người có nhiều vai trò thì lấy vai trò cao nhất. |
| 68 | Phân quyền | **Lưu phân quyền**; nếu tự bỏ quyền của chính mình thì thoát về danh sách bảng | PUT /api/tables/{id}/members → `{ my_role }` | **Có** | `my_role` rỗng = không còn xem được bảng. |
| 69 | Phân quyền | Dải giải thích ba vai trò (Quản lý: cột, phân quyền, biểu mẫu, xóa bảng · Biên tập: thêm, sửa, xóa bản ghi, nhập dữ liệu · Xem: chỉ xem và xuất Excel) + quy tắc phòng con, vai trò cao nhất | — | **Có** (dải nhắc trong `MembersTab.vue`) | Cán bộ hay gán nhầm vai trò; dải nhắc này nên giữ nguyên văn của bản cũ. |

### I. Thùng rác (tab Thùng rác)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 70 | Thùng rác | Danh sách bản ghi đã xóa: STT, nhãn, thời điểm xóa; tổng số | GET /api/tables/{id}/records?trash=1&page=&size= | **Có** | Chỉ `perm.edit`. `/ui` thêm phân trang 50 dòng (bản cũ lấy thẳng 200). |
| 71 | Thùng rác | **Khôi phục** bản ghi | POST /api/tables/{id}/records/{rid}/restore | **Có** | Ghi vào lịch sử bản ghi. |
| 72 | Thùng rác | **Xóa vĩnh viễn** một bản ghi và **Dọn sạch thùng rác** (hỏi xác nhận: không khôi phục được) | DELETE /api/tables/{id}/records/{rid}/purge · POST /api/tables/{id}/trash/empty → `{ purged }` | **Có** | Cả hai chỉ dành cho `perm.manage`. |
| 73 | Thùng rác | Nhắc "bản ghi trong thùng rác tự xóa vĩnh viễn sau 90 ngày" | — | **Có** (dải nhắc đầu tab `TrashTab.vue`) | Thông tin pháp lý về vòng đời dữ liệu, nên hiện ngay đầu tab. |

### J. Nhập dữ liệu từ Excel

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 74 | Nhập – bước 1 | Chọn **tệp Excel (.xlsx, tối đa 3,5 MB)**, đọc mọi trang tính, chọn trang tính (kèm số dòng) | POST /api/tables/{id}/import/parse `{ file_b64 }` → `{ sheets[{ name, total, rows[][] }] }` | **Có** | Tuyến này **đã native trong Rust** (tài liệu đối chiếu Base còn ghi "Proxy" — đã lạc hậu). Giới hạn thân yêu cầu 6 MB. `/ui` nhận thêm .csv/.tsv/.txt và tự đoán dấu phân cách. |
| 75 | Nhập – bước 1 | **Dán dữ liệu** sao chép từ Excel (mỗi dòng một bản ghi, cột cách nhau bằng Tab) | — (xử lý tại trình duyệt) | **Có** | |
| 76 | Nhập – bước 1 | Ô **"Dòng đầu tiên là tiêu đề cột"** (bỏ chọn thì mọi dòng đều là dữ liệu và cột ghép theo thứ tự) | — | **Thiếu** | `/ui` luôn coi dòng 1 là tiêu đề → tệp không có tiêu đề sẽ **mất bản ghi đầu tiên** mà không báo. Cần đưa lại ô này. |
| 77 | Nhập – bước 2 | **Tự ghép cột** theo tên cột trùng (bỏ dấu, không phân biệt hoa thường) | — | **Có** | `/ui` chặt hơn: mỗi cột đích chỉ ghép một lần. |
| 78 | Nhập – bước 2 | Ghép tay từng cột tệp ↔ cột bảng (có **Bỏ qua**), kèm **xem trước dữ liệu** để đối chiếu; bắt buộc ghép cột chính | — | **Một phần** (chỉ xem trước một giá trị mẫu mỗi cột; bản cũ hiện 8 dòng đầu) | Cột Công thức và cột Tệp không nhận dữ liệu nhập. |
| 79 | Nhập – bước 2 | Ô **"Tự thêm lựa chọn mới cho cột Chọn một, Chọn nhiều"** | POST /api/tables/{id}/import `{ add_choices: true }` | **Có** | Chỉ `perm.manage`. `/ui` còn hiện trước **danh sách lựa chọn sẽ được thêm** (`new_choices`) — tốt hơn bản cũ. |
| 80 | Nhập – bước 2 | **Kiểm tra trước khi nhập** (dry run): số dòng hợp lệ, số dòng lỗi và danh sách lỗi theo số dòng | POST /api/tables/{id}/import `{ rows, mapping, dry_run: true, start_line, file_name }` → `{ valid, error_count, errors[{ line, error }], new_choices }` | **Có** | `mapping` là mảng song song với cột tệp, phần tử là mã cột hoặc `null`. `start_line` để số dòng báo lỗi khớp với tệp gốc. |
| 81 | Nhập – bước 2 | **Nhập thật theo lô** (cắt 1.000–2.000 dòng/lần) kèm **tiến độ "đang nhập x/y dòng"**; báo số bản ghi đã tạo và số dòng bỏ qua | POST /api/tables/{id}/import → `{ created, skipped, errors[] }` | **Một phần** (nhập theo lô 2.000 dòng nhưng không hiện tiến độ; chỉ có vòng xoay chờ) | Với 40.000 dòng việc nhập kéo dài nhiều phút — thiếu tiến độ dễ làm người dùng tưởng treo. `/ui` có xử lý tốt tình huống lỗi giữa chừng: báo "đã nhập N bản ghi trước khi lỗi". |
| 82 | Nhập – bước 2 | Ô **bỏ qua dòng lỗi** (ngược lại thì dừng ở dòng lỗi đầu tiên) | POST /api/tables/{id}/import `{ skip_errors }` | **Có** | Bản cũ luôn bỏ qua; `/ui` cho chọn. Chặn trước khi vượt giới hạn 40.000 bản ghi/bảng. |

### K. Biểu mẫu công khai (tab Biểu mẫu công khai)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 83 | Biểu mẫu | Danh sách biểu mẫu: tên, trạng thái Đang mở / Đã đóng, số trường, **số phản hồi**, thời điểm phản hồi gần nhất | GET /api/tables/{id}/forms | **Có** | Trả `id, name, intro, thanks, enabled, fields[], submissions, last_submit_at, url, token`. Chỉ `perm.manage` xem được danh sách. Tối đa 20 biểu mẫu mỗi bảng. |
| 84 | Biểu mẫu | **Đường dẫn bí mật**: hiện đầy đủ, nút **Sao chép**, nút **Mở** trong tab mới | — | **Có** | `url` = `/form.html?f=<token>` — **trang tĩnh do Node phục vụ**; tuyến dữ liệu GET/POST /api/public/tables/forms/{token} đã native trong Rust. |
| 85 | Biểu mẫu | **Tạo / sửa biểu mẫu**: tên hiển thị, lời giới thiệu, lời cảm ơn sau khi gửi, trạng thái nhận phản hồi | POST /api/tables/{id}/forms · PUT /api/tables/{id}/forms/{fid} | **Có** | Tên ≤ 200, giới thiệu ≤ 4000, cảm ơn ≤ 2000. Cần `perm.forms` (manager + quyền `tables.public_forms`). |
| 86 | Biểu mẫu | **Chọn trường của biểu mẫu**: cột nào dùng, nhãn hiển thị, bắt buộc, dòng hướng dẫn; cột bắt buộc của bảng luôn phải có | (thân biểu mẫu: `fields[] = { col_id, label, required, help }`) | **Có** | Kiểu cột dùng được ở `meta.public_types`: Văn bản, Văn bản dài, Số, Tiền, Ngày, Chọn một, Chọn nhiều, Ô đánh dấu, Tệp (**không** có Người dùng, Liên kết, Công thức). Tệp tối đa 5 MB, chặn đuôi nguy hiểm. `/ui` giữ đúng thứ tự trường đã lưu. |
| 87 | Biểu mẫu | **Đóng / mở lại** biểu mẫu ngay trên danh sách | PUT /api/tables/{id}/forms/{fid} `{ enabled }` | **Một phần** (phải mở hộp thoại sửa rồi lưu) | Thao tác một chạm, hay dùng khi hết hạn nhận hồ sơ. |
| 88 | Biểu mẫu | **Đổi đường dẫn bí mật** (đường dẫn cũ hết hiệu lực ngay, có hỏi lại) | POST /api/tables/{id}/forms/{fid}/token | **Có** | Dùng khi đường dẫn bị phát tán ngoài ý muốn. |
| 89 | Biểu mẫu | **Xóa biểu mẫu** (dữ liệu đã nhận vẫn giữ trong bảng) | DELETE /api/tables/{id}/forms/{fid} | **Có** | |
| 90 | Biểu mẫu | Dải cảnh báo: biểu mẫu công khai **đang tắt toàn hệ thống**; máy chủ **chưa chạy HTTPS**; người dùng **chưa có quyền tạo biểu mẫu** | GET /api/tables/{id} → `public_forms_enabled` · GET /api/tables/meta → `secure` | **Có** | Nên bổ sung lời nhắc của đặc tả Lark: **không thu thập CCCD, số tài khoản, thông tin người dân** qua biểu mẫu công khai. |

**Điều cần biết thêm về máy chủ**

- Quyền riêng của phân hệ: `tables.create` (tạo bảng), `tables.manage_all` (quản lý mọi bảng — xem được cả bảng không phải thành viên), `tables.public_forms` (tạo, sửa biểu mẫu công khai), `admin.settings.manage` (cấu hình biểu mẫu công khai toàn hệ thống). Đọc qua `GET /api/tables/meta` → `perms{ create, manage_all, forms, settings }`, cùng `types`, `roles`, `colors`, `public_types`, `limits{ columns:100, records:40000, choices:100, links:100, files:10, text:1000, longtext:20000 }`, `public_forms_enabled`, `secure`.
- Quyền trên từng bảng do `GET /api/tables/{id}` trả trong `perm{ view, edit, manage, forms }` và `my_role`. **Mọi nút phải ẩn/hiện theo các cờ này**, không suy từ vai trò hay trạng thái.
- Quy tắc bảo mật quan trọng của cột **Liên kết**: máy chủ chỉ trả nhãn bản ghi nguồn khi người xem có quyền trên bảng nguồn; ngược lại trả `{ id, hidden: true }`, lược khỏi ô tìm kiếm và che cả trong lịch sử thay đổi. Giao diện phải hiện "(không có quyền xem)" và **khóa sửa ô đó**, nếu không lưu lại sẽ xóa mất liên kết.
- `PUT /api/tables/settings` là tuyến duy nhất của phân hệ còn do **Node phục vụ qua cổng** (proxy); trang nộp biểu mẫu `/form.html` cũng là tệp tĩnh của Node. Tài liệu `docs/song-song/doi-chieu-base-C-office.md` còn ghi `/import/parse`, `/export` và tuyến biểu mẫu công khai là "Proxy-Node" — **mã hiện tại đã native cả ba**, nên cập nhật lại tài liệu đó.
- Các thành phần nên dựng dùng chung với phân hệ khác: hộp tìm-chọn bản ghi liên kết (`/options` — Đề xuất và Quy trình cũng dùng làm nguồn "từ bảng dữ liệu"), bộ hiển thị giá trị ô theo kiểu cột, bộ soạn điều kiện lọc, hộp nhập Excel 2 bước có ghép cột.
- Sự kiện phát ra sau khi lưu: `tables.record.created`, `tables.record.updated`, `tables.record.deleted` (kèm `table_id`, `table_name`, `actor_id`, `source`) — phân hệ Tự động hóa dùng để kích hoạt quy tắc.

## 3. Màn hình và bố cục nên có

1. **Danh sách bảng** (`/tables`) — đầu trang (Cấu hình biểu mẫu công khai · Tạo bảng) → 3 ô số (Bảng được xem · Tổng bản ghi · Biểu mẫu đang mở) → ô tìm → bảng (Tên + mô tả · Người quản lý · Bản ghi · Cột · **Biểu mẫu đang mở** · Cập nhật · Vai trò của tôi).
2. **Hộp thoại Tạo / Sửa bảng** — tên, mô tả, người quản lý chính; kèm dải nhắc bảng mới chỉ có cột "Tên".
3. **Hộp thoại Cấu hình biểu mẫu công khai** — công tắc bật/tắt toàn hệ thống, hai mức giới hạn tần suất, cảnh báo HTTPS, số biểu mẫu đang mở.
4. **Không gian làm việc của bảng** (`/tables?table=<id>`) — đầu trang (tên · mô tả · người quản lý · số bản ghi · vai trò của bạn; nút Danh sách bảng · Sửa thông tin · Xóa bảng) → hàng tab: **Dữ liệu · Thùng rác (n) · Cột · Phân quyền · Biểu mẫu công khai**.
5. **Tab Dữ liệu** — thanh công cụ một hàng (Chế độ xem · Kiểu hiển thị · cột nhóm/ngày/ảnh bìa theo kiểu · Tìm · Lọc/Sắp xếp (n) · Cột · Lưu chế độ xem · Cập nhật · Xóa chế độ xem · Xóa n dòng · Xuất · Nhập · Thêm bản ghi) → ngăn Lọc/Sắp xếp mở gập → vùng dữ liệu theo kiểu hiển thị → thanh phân trang.
6. **Lưới** — cột STT cố định, cột chính cố định bên trái, **ô sửa trực tiếp**, tiêu đề cột bấm được để sắp xếp, ô chọn dòng, cuộn ngang; (gợi ý từ đặc tả Lark, chưa có ở máy chủ: thanh tổng hợp cuối bảng Đếm/Tổng/Trung bình).
7. **Kanban / Lịch / Thư viện** — Kanban: làn theo lựa chọn + "Chưa phân loại", kéo thả, nút thêm thẻ trong làn. Lịch: lưới tháng, nút chuyển tháng. Thư viện: thẻ ảnh bìa.
8. **Ngăn kéo bản ghi** (rộng ~600px) — dòng thông tin tạo/sửa/nguồn → biểu mẫu theo cột → **Trao đổi** → **Lịch sử** → chân ngăn kéo: Xóa · Đóng · Lưu.
9. **Tab Cột** — danh sách cột (tên · kiểu · cột chính · bắt buộc · ẩn · công thức/bảng liên kết/lựa chọn · mô tả) + nút Lên/Xuống/Sửa/Xóa; hộp thoại Thêm/Sửa cột đổi ô nhập theo kiểu cột đang chọn.
10. **Tab Phân quyền** — người quản lý chính → danh sách người/phòng + vai trò → khối thêm (Người/Phòng · chọn · vai trò · Thêm) → nút Lưu; **dải giải thích ba vai trò ở đầu tab**.
11. **Tab Thùng rác** — dòng nhắc 90 ngày → bảng (STT · Bản ghi · Xóa lúc · Khôi phục/Xóa vĩnh viễn) → nút Dọn thùng rác.
12. **Tab Biểu mẫu công khai** — dải cảnh báo → danh sách thẻ biểu mẫu (tên + trạng thái · số trường/phản hồi · đường dẫn · Chép · Sửa · Đóng/Mở · Đổi đường dẫn · Xóa) → nút Tạo biểu mẫu.
13. **Hộp thoại Nhập dữ liệu** (rộng ~820px) — bước 1: chọn tệp / dán, ô "dòng đầu là tiêu đề", chọn trang tính → bước 2: bảng ghép cột + xem trước vài dòng, hai ô tùy chọn, khối kết quả kiểm tra, nút Kiểm tra → Nhập n dòng (có tiến độ).
14. **Điện thoại (≤ 768px)** — danh sách bảng dạng thẻ; tab cuộn ngang; lưới cuộn ngang giữ cột chính; ngăn kéo bản ghi chiếm toàn màn; vùng chạm nút ≥ 44px.

## 4. Base / Lark có mà hệ thống CHƯA có (cả máy chủ lẫn giao diện)

Tài liệu đối chiếu Base (`docs/song-song/doi-chieu-base-C-office.md`, mục `tables`) cho thấy **mọi nhóm chức năng của Base Table đã có ở máy chủ** (bảng, cột, công thức, bản ghi, thùng rác, chế độ xem, phân quyền, biểu mẫu, nhập/xuất Excel, biểu mẫu công khai); ba dòng còn ghi "Một phần/Proxy-Node" (`import/parse`, `export`, biểu mẫu công khai) nay đã native — tài liệu đó cần cập nhật. Khoảng trống còn lại đến từ đặc tả kiểu Lark (`docs/lark/tables.md`):

| Chức năng | Nguồn (Base app / Lark) | Mức cần | Ghi chú |
|---|---|---|---|
| **Cột Tra cứu (Lookup) thành cột thật** — kéo giá trị một cột của bảng đích thành cột riêng, lọc và xuất được | Lark Base | Cao | Hiện chỉ hiện kèm trong chú giải của ô Liên kết (`options.lookup_cols`), không lọc, không sắp xếp, không xuất Excel riêng. |
| **Cột Tổng hợp (Rollup)** — đếm/tổng/trung bình/nhỏ nhất/lớn nhất theo các bản ghi liên kết | Lark Base | Cao | Ví dụ: tổng giá trị hợp đồng của một nhà thầu. Chưa có ở máy chủ lẫn giao diện. |
| **Thanh tổng hợp cuối bảng** (Đếm, Tổng, Trung bình cho cột số/tiền), lưu theo chế độ xem | Lark Base | Cao | Việc đối chiếu số liệu hiện phải xuất Excel rồi tự tính. Máy chủ chưa có tuyến trả số tổng hợp. |
| **Cố định cột bên trái (freeze)** và kéo đổi độ rộng cột ngay trên lưới | Lark Base | Vừa | `/ui` đã lưu `width` trong định nghĩa cột; còn thiếu thao tác kéo và việc lưu độ rộng theo từng chế độ xem. |
| **Nhóm dòng trong Lưới** (group by) có tiêu đề nhóm gập được và số đếm | Lark Base | Vừa | Hiện chỉ Kanban chia làn được; Lưới chưa nhóm. |
| **Quyền cấp cột** — ẩn hoặc khóa sửa một số cột với vai trò Xem / Biên tập (ví dụ cột giá dự toán) | Lark Base | Vừa | Đặc tả có bảng `rs_table_column_acl`; máy chủ hiện chỉ phân quyền cấp bảng. Hiện phải tách thành hai bảng mới che được số liệu nhạy cảm. |
| **Chế độ xem chỉ đọc chia sẻ được** (chia sẻ một góc nhìn thay vì cả bảng) | Lark Base | Vừa | Hiện `config.audience` chỉ ẩn chế độ xem khỏi danh sách, không thu hẹp quyền dữ liệu. |
| **Trường có điều kiện trên biểu mẫu công khai** (hiện trường B khi trường A có giá trị X) | Lark Base | Thấp | Biểu mẫu hiện là danh sách trường phẳng. |
| **Lịch theo tuần / theo khoảng (ngày bắt đầu – kết thúc)** và kéo thả đổi ngày trên Lịch | Lark Base | Thấp | Hiện chỉ có lưới tháng theo một cột ngày, không kéo thả. |
| Nhắc **không thu thập CCCD / số tài khoản / thông tin người dân** ngay khi tạo bảng và tạo biểu mẫu công khai | Lark (ràng buộc bảo mật §6) | Cao | Chưa có ở cả hai giao diện; là ranh giới bảo mật đã chốt của dự án — nên hiện thành dải nhắc cố định. |

## 5. Thứ tự làm đề nghị

1. **Sửa trực tiếp trong ô trên Lưới** (mục 18) + bật/tắt ô đánh dấu một chạm + **sắp xếp bằng cách bấm tiêu đề cột** (mục 19) — hai việc này trả lại cảm giác "bảng tính" mà `/ui` đang mất.
2. **Vá lỗi nhập Excel**: trả lại ô "dòng đầu tiên là tiêu đề" (mục 76 — đang **làm mất bản ghi** một cách im lặng), mở rộng xem trước lên 8 dòng, thêm tiến độ "đang nhập x/y".
3. **Kiểm tra trường bắt buộc trên giao diện** trước khi lưu bản ghi (mục 49) và báo lỗi tại từng ô.
4. **Trả lại các dải nhắc nghiệp vụ**: giải thích ba vai trò ở tab Phân quyền (69), nhắc 90 ngày ở Thùng rác (73), nhắc đổi/bỏ lựa chọn sẽ sửa mọi bản ghi (58), nhắc bảng mới chỉ có cột "Tên" (7), và **nhắc không thu thập CCCD/số tài khoản** khi tạo bảng và tạo biểu mẫu công khai.
5. **Bộ lọc và chế độ xem lên địa chỉ** (mục 43): `view`, `mode`, `q` và bộ lọc nén; mở/đóng bản ghi ghi vào `?record=` (55) để nút Quay lại hoạt động.
6. **Hoàn thiện vặt**: cột "Biểu mẫu đang mở" trên danh sách bảng (5), đóng/mở biểu mẫu một chạm (87), trạng thái rỗng phân biệt "chưa có dữ liệu" và "không khớp bộ lọc" (23), khóa không cho ẩn cột chính (38).
7. **Thanh tổng hợp cuối bảng** (Đếm/Tổng/Trung bình) — cần thêm tuyến máy chủ trả số tổng hợp theo bộ lọc; là thứ cán bộ hỏi nhiều nhất sau khi lọc xong.
8. **Nhóm dòng trong Lưới** và **cố định cột + kéo đổi độ rộng**, lưu theo từng chế độ xem.
9. **Cột Tra cứu (Lookup) và Tổng hợp (Rollup)** — việc lớn, cần làm ở máy chủ trước (bảng chỉ mục liên kết + chặn vòng lặp), rồi mới thêm vào trình soạn cột.
10. **Quyền cấp cột** và **chế độ xem chỉ đọc chia sẻ được**; cuối cùng là trường có điều kiện trên biểu mẫu công khai và Lịch theo tuần/khoảng có kéo thả.
