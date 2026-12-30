# Đối chiếu Tài sản (Base Asset) ↔ CloneBase `assets`

> **Nguồn Base:** 39 bài hướng dẫn Base Asset (skill `base-assistant`,
> `references/modules/base-asset.md`) + **17 endpoint API công khai** đọc trực tiếp trên
> `documenter.getpostman.com/view/26402107/2s9YsGiYxE` (mục *5. Base Asset* của bộ Finance+).
>
> **Nguồn CloneBase:** `0007_assets.sql`, `0036_assets_custom.sql`,
> `assets.rs`, `assets_http.rs`, `assets_moves.rs`, `assets_audits.rs`, `assets_reports.rs`,
> `assets_custom.rs`, `assets_import.rs`, `assets_xlsx.rs`, `assets/overview.rs`
> (**5.278 dòng, 42 đường dẫn API**), cùng `core_files/rules.rs`, `core_comments.rs`,
> `server/modules/assets/index.js` và [`assets.md`](assets.md) (sổ giao diện, 83 chức năng).

> ## ⚠️ ĐỌC TRƯỚC: ba tệp mã tôi suýt không mở
>
> Đề bài giao cho tôi bốn tệp: `assets_http.rs`, `assets_import.rs`, `assets_reports.rs`,
> `assets_xlsx.rs`. Thư mục thật có **tám** tệp. Ba tệp không nằm trong đề bài lại là ba tệp
> nặng nhất và trả lời đúng ba câu hỏi quan trọng nhất của phân hệ này:
>
> | Tệp | Dòng | Trả lời câu hỏi |
> |---|---|---|
> | [`assets_moves.rs`](../../crates/platform-web/src/assets_moves.rs) | **1.014** | cấp phát / thu hồi / điều chuyển / sửa chữa / **thanh lý có số quyết định** |
> | [`assets_audits.rs`](../../crates/platform-web/src/assets_audits.rs) | **615** | **kiểm kê**: đợt, tổ, quét mã, tài sản thừa, chốt, mở lại |
> | [`assets_custom.rs`](../../crates/platform-web/src/assets_custom.rs) | 224 | trường tùy biến (công cụ dựng) |
>
> Nếu tôi chỉ đọc bốn tệp được giao, tài liệu này đã kết luận *"ta không có kiểm kê, không có
> điều chuyển, không có trường tùy chỉnh"* — **cả ba đều sai**. Đây lại là **quy tắc 3** dưới một
> hình thức mới: không phải *grep sai tên*, mà là **tin vào danh sách tệp người khác đưa cho**.
> Việc đầu tiên khi đo một phân hệ phải là `ls` thư mục, không phải mở tệp.

---

## 1. Base Asset có gì

### 1.1 Hai loại đối tượng, không phải một

Base tách rõ (*"Tổng quan về Base Asset"*, *"Hướng dẫn tạo tài sản"*, *"Hướng dẫn tạo Linh kiện tồn kho"*):

- **Tài sản** — quản theo **từng cái**, có mã riêng, số serial, người sử dụng, trạng thái.
- **Linh kiện / tồn kho** — quản theo **số lượng**, có cờ *"Giảm khi tiêu dùng"* (văn phòng phẩm,
  mực in) hay *"giữ nguyên khi tiêu dùng"* (bàn ghế). Vòng đời riêng: **Nhập thêm mới → Xuất sử
  dụng → Nhập lưu kho → Thanh lý**, theo dõi ba số: *Tổng số lượng / Trong kho / Đang dùng*.

### 1.2 Danh mục và cấu hình (7 mục trong Cài đặt)

| Mục | Bài hướng dẫn | Ghi chú |
|---|---|---|
| **Loại tài sản** | *"Cài đặt loại tài sản"* | có **Đầu mã tài sản** (prefix) + **trường tùy chỉnh riêng từng loại** |
| **Địa điểm** | *"Cài đặt địa điểm"* | có **Người quản lý** (toàn quyền trong địa điểm) và **Người theo dõi** (chỉ xem) |
| **Nhà cung cấp** | *"Cài đặt nhà cung cấp"* | danh mục thật: tên, đầu mối, điện thoại, email — dùng cho mua sắm và bảo hành |
| **Nhãn / Tags** | *"Cài đặt nhãn/Tags"* | có màu, gắn nhiều tài sản |
| **Trạng thái tài sản** | *"Thiết lập trạng thái tài sản"* | 4 mặc định (Available, In Use, Unusable, Inactive), **khách tự tạo thêm**, đặt mặc định khi tạo mới |
| **Hành động tùy chỉnh** | *"Cài đặt hành động tùy chỉnh"* | 7 mặc định, **khách tự tạo thêm** — xem §1.3 |
| **Mục đích đề xuất** | *"Cài đặt mục đích đề xuất"* | người duyệt mặc định, kiểu duyệt **Một người / Song song / Lần lượt**, trường tùy chỉnh riêng |

Cả 5 danh mục đầu đều **nhập được từ Excel, tối đa 500 dòng mỗi lần**.

### 1.3 Hành động tùy chỉnh — đây mới là *cái khuôn*

*"Cài đặt hành động tùy chỉnh"* cho khách tự định nghĩa **nghiệp vụ**, không chỉ tự đặt tên:

- 7 hành động dựng sẵn: Transfer · Assign to Employee · Return from Employee · Move Location ·
  Record Maintenance · Repair · Repair Complete.
- Mỗi hành động tự đặt gồm: **Điều kiện áp dụng** (Địa điểm, Trạng thái, Người sử dụng) +
  **Những trường thay đổi** (cùng ba trường đó), mỗi trường có 4 cách xử lý: *không đổi* /
  *người thao tác tự chọn* / *đặt sẵn giá trị* / *đặt sẵn rỗng* (xóa người sử dụng).
- Thực hiện trên **1 hoặc nhiều tài sản cùng lúc**, mỗi lần ghi: ngày giao dịch, **chi phí giao
  dịch**, ghi chú, tệp đính kèm (*"Các hành động vận hành 1 tài sản"*).

Nói cách khác: **Base không bán sẵn nghiệp vụ nào cả — Base bán cái máy để khách tự dựng nghiệp vụ.**

### 1.4 Kiểm kê (6 bài)

*"Tạo kiểm kê tài sản"*, *"Thực hiện kiểm kê tài sản"*, *"Giao cho người sử dụng tự kiểm kê"*,
*"Thêm tài sản chưa liệt kê"*, *"Gia hạn kiểm kê"*, *"Đóng kiểm kê"*:

- Phiếu kiểm kê: tên, **phạm vi** (Tài sản / Công cụ dụng cụ / cả hai), **nhiều địa điểm**,
  ngày bắt đầu – kết thúc, **Người kiểm kê** (toàn quyền trên phiếu).
- **Trong một khoảng thời gian chỉ tạo được 1 kiểm kê.**
- Kết quả mỗi dòng chỉ có **Đúng / Sai** + ghi chú; **đã chấm là không sửa lại được**.
- **Tự động đóng khi quá hạn**, phải *Gia hạn kiểm kê* để làm tiếp.
- **Giao cho người sử dụng tự kiểm kê** — chuyển quyền chấm cho chính người đang giữ tài sản.
- *"Thêm tài sản chưa liệt kê"* — thêm tài sản mới ngay trong màn hình kiểm kê.

### 1.5 Khấu hao (*"Giới thiệu tính năng Khấu hao"*)

- **Hai phương pháp**: khấu hao **đường thẳng** và khấu hao **giảm dần** (Reducing Balance).
- **Giá trị thu hồi** (giá trị thanh lý ước tính) → *Depreciable Value = Nguyên giá − Giá trị thu hồi*.
- **Cách tính trung bình**: theo **tháng** (chia 12) hoặc theo **ngày** (chia 365/366 × số ngày
  thực tế của tháng).
- **Kỳ tính theo tháng** ("Kỳ 1 – Kỳ 12 Năm 2023"), chọn khoảng kỳ, hệ thống tính rồi **Xác nhận**
  để lưu, xuất Excel để hạch toán ở phần mềm kế toán.
- Thời gian / phương thức / cách tính **đặt mặc định được theo Loại tài sản**.

### 1.6 Phần còn lại

| Khối | Bài |
|---|---|
| **Đề xuất** (mua mới, thay thế, sửa chữa) | *"Tạo đề xuất"*, *"Duyệt đề xuất"* — duyệt / **chuyển tiếp** / từ chối |
| **Giao việc** và **lịch bảo dưỡng định kỳ** | *"Tạo giao việc"*, *"Tạo lịch bảo dưỡng"* — người nhận việc, hạn, người theo dõi, **lặp mỗi N ngày/tuần/tháng/năm**, nhiều tài sản một phiếu, đánh dấu hoàn thành từng tài sản |
| **Thanh lý** | *"Thanh lý tài sản"*, *"Thanh lý linh kiện/tồn kho"* — **Thu từ thanh lý** và **Chi phí thanh lý** |
| **Mẫu in .docx do khách tự nạp** | *"Mẫu in Giao dịch"* (**39 biến** `${...}`), *"Cách thiết lập mẫu in kiểm kê"* (**39 biến**, trong đó 16 biến `[phải có trong bảng]` để lặp dòng) |
| **QR code** | *"Tải xuống QR code của tài sản"* / *"của linh kiện"* — chọn **mẫu in, khổ giấy, số lượng**, in hàng loạt |
| **Excel** | nhập (5 danh mục + tài sản + linh kiện, 500 dòng/lần) và **xuất danh sách** tài sản / linh kiện |
| Lịch sử giao dịch | *"Lịch sử giao dịch"* — có bộ lọc |
| Cảnh báo kho sắp hết | *"Nhập thêm số lượng linh kiện/tồn kho"* §b — **Số lượng tối thiểu** → báo người quản lý địa điểm |
| Nhân bản tài sản | *"Chỉnh sửa, xóa, nhân bản tài sản"* |

### 1.7 API công khai — **17 endpoint, và đây là giới hạn của phép đo**

Tất cả đều `POST`, chia hai nhóm:

| Nhóm | Endpoint |
|---|---|
| **Ghi (webhook, token theo địa điểm/hành động)** | `/webhook/asset/create/{location_token}` · `/webhook/asset/dispose/{location_token}` · `/webhook/asset/custom.action/{custom_action_token}` |
| **Đọc (`extapi/v1/asset/...`)** | `assets` · `stocks` · `requests` · `work.orders` · `audits` · `transactions.by.id` · `transactions.by.code` *(đính chính 30/12 từ JSON: nhận `access_token, username, code, object_type`)* · `locations` · `vendors` *(nhận `access_token`)* · `types` · `tags` · `statuses` · `custom.actions` · `request.purposes` |

**Giới hạn phải ghi rõ:** API này **chỉ đọc và tạo**, không có endpoint nào để **tính khấu hao**,
**chấm kiểm kê**, **sửa tài sản** hay **duyệt đề xuất**. Toàn bộ §1.1–§1.6 ở trên **không suy ra
được từ API** — chúng đến từ 39 bài hướng dẫn. Đây đúng là **quy tắc 2**: API mỏng ≠ sản phẩm
mỏng. Ngược lại, API nói được một thứ tài liệu không nói rõ: **`custom.action` có token riêng cho
từng hành động tùy chỉnh** — tức hành động tự đặt là **đối tượng hạng nhất** trong mô hình dữ liệu
của Base, không phải nhãn hiển thị.

---

## 2. CloneBase `assets` có gì

**15 bảng `ast_*`** qua hai migration:
[`0007_assets.sql`](../../crates/platform-core/migrations/0007_assets.sql) (13 bảng) +
[`0036_assets_custom.sql`](../../crates/platform-core/migrations/0036_assets_custom.sql) (2 bảng).

### 2.1 Danh mục và sổ tài sản

| Thành phần | Nơi khai báo |
|---|---|
| Loại tài sản | `ast_categories` ([`0007:7`](../../crates/platform-core/migrations/0007_assets.sql#L7)): `code_prefix`, **`useful_life_years`**, **`depreciation_rate`**, **`maintenance_months`**, `unit` |
| Địa điểm | `ast_locations` ([`0007:18`](../../crates/platform-core/migrations/0007_assets.sql#L18)): `department_id`, **`is_store`** (cờ kho) |
| **Nguồn hình thành** | `ast_sources` ([`0007:25`](../../crates/platform-core/migrations/0007_assets.sql#L25)) — ngân sách, viện trợ, tự mua… |
| Bộ đếm mã | `ast_counters` — đếm riêng theo tiền tố + năm |
| Sổ tài sản | `ast_assets` ([`0007:32`](../../crates/platform-core/migrations/0007_assets.sql#L32)) — **47 cột** |
| Lịch sử | `ast_history` ([`0007:58`](../../crates/platform-core/migrations/0007_assets.sql#L58)) — `action`, `text`, `move_id`, `audit_id` |
| Trường tùy biến | `ast_custom_fields` + `ast_custom_values` ([`0036:2`](../../crates/platform-core/migrations/0036_assets_custom.sql#L2)) |

**Mã tài sản sinh theo mẫu người dùng đặt**, không phải prefix + ID cứng:
[`assets.rs:138 render_code`](../../crates/platform-web/src/assets.rs#L138) nhận `{prefix}`,
`{yyyy}`, `{yy}`, `{seq}`, `{seq:N}`; mặc định `{prefix}-{yyyy}-{seq:4}`
([`assets_http.rs:53`](../../crates/platform-web/src/assets_http.rs#L53)).

**Bảy mục cấu hình** ([`assets_http.rs:62`](../../crates/platform-web/src/assets_http.rs#L62)):
`code_pattern`, `first_year_rule`, **`fixed_threshold` (mặc định 10.000.000 đ — ngưỡng TSCĐ)**,
`maintenance_remind_days`, `store_location_id`, `qr_base_url`, **`place_name`** (địa danh ghi
trên biên bản).

### 2.2 Biến động — 6 nghiệp vụ, mỗi nghiệp vụ là một biên bản

[`assets_moves.rs:18`](../../crates/platform-web/src/assets_moves.rs#L18) và
[`assets_http.rs:28`](../../crates/platform-web/src/assets_http.rs#L28):

| Mã | Nghiệp vụ | Tiền tố số biên bản |
|---|---|---|
| `allocate` | Cấp phát, bàn giao | `BG` |
| `revoke` | Thu hồi | `TH` |
| `transfer` | Điều chuyển | `DC` |
| `repair` | Sửa chữa, bảo dưỡng | `SC` |
| `dispose` | Thanh lý | `TL` |
| `report` | Báo hỏng, mất | `BH` |

Trường riêng theo nghiệp vụ ([`assets_moves.rs:328 move_specs`](../../crates/platform-web/src/assets_moves.rs#L328)):
`repair_kind` (repair/maintenance), `vendor`, `cost`, **`decision_no`**, **`decision_date`**,
**`method`** (hình thức thanh lý), **`recovery_value`**, `report_kind` (broken/lost), `assignee_id`.

`ast_move_items` chụp lại **trước → sau** cho từng tài sản: `before_status`, `after_status`,
`from_holder_id`, `from_dept_id`, `from_location_id`, **`book_cost`**, **`book_remaining`**
([`0007:79`](../../crates/platform-core/migrations/0007_assets.sql#L79)).

**Hai bước xác nhận**: biên bản cấp phát/điều chuyển đặt `ast_assets.pending_move_id`, người nhận
bấm xác nhận thì ghi `received_confirmed_at`
([`assets_moves.rs:819`](../../crates/platform-web/src/assets_moves.rs#L819)); HCTH xác nhận thay
được khi đã ký biên bản giấy. Từ chối thì **hoàn nguyên** trạng thái cũ (`:783`).

Biên bản sửa chữa có `assignee_id` thì **tự tạo một công việc** ở phân hệ `tasks`
(`source_type = "asset_move"`, hạn 1 tháng) và ghi `ast_moves.task_id`
([`assets_moves.rs:633–648`](../../crates/platform-web/src/assets_moves.rs#L633)).

### 2.3 Kiểm kê

`ast_audits` / `ast_audit_members` / `ast_audit_items`
([`0007:99`](../../crates/platform-core/migrations/0007_assets.sql#L99)) + 7 đường dẫn
([`assets_audits.rs:587`](../../crates/platform-web/src/assets_audits.rs#L587)).

- **Phạm vi bốn chiều**: `scope_dept_ids`, `scope_category_ids`, `scope_location_ids`, `scope_kind`.
- **Tổ kiểm kê**: `leader_id` + bảng thành viên; ba vai trò `manage | team | view`
  ([`assets_audits.rs:26 audit_role`](../../crates/platform-web/src/assets_audits.rs#L26)).
- **Năm kết quả**, không phải hai: `pending | found | missing | broken | surplus`
  ([`assets_http.rs:38`](../../crates/platform-web/src/assets_http.rs#L38)).
- **Quét mã** ([`assets_audits.rs:375 audit_scan`](../../crates/platform-web/src/assets_audits.rs#L375)):
  nhận cả mã trần, cả URL QR (`/assets/code/{mã}`, `#/assets/{id}` —
  [`assets.rs:114 parse_code_input`](../../crates/platform-web/src/assets.rs#L114)).
- **Chụp lại số liệu sổ sách ngay lúc chấm**: `book_qty`, `book_cost`, **`book_remaining`**
  (tính bằng `schedule` tại thời điểm đó), `book_status`, `book_dept_id`, `book_holder_id`,
  `book_location_id` — đây là cái làm nên **cột Chênh lệch** của biên bản kiểm kê.
- **Tài sản thừa** (`surplus_name`) và **ngoài phạm vi** (`in_scope = 0`, ghi chú tự sinh nêu rõ).
- `conclusion`, `closed_by`, `closed_at`; **chốt và mở lại** (`/close`, `/reopen`).

### 2.4 Hao mòn — một phương pháp, theo năm, đúng chế độ tài sản công

[`assets.rs:187 schedule`](../../crates/platform-web/src/assets.rs#L187) — đường thẳng theo
**tỷ lệ %/năm**, kỳ là **năm dương lịch**, có:

- **Ba quy tắc năm đầu** ([`assets_http.rs:40`](../../crates/platform-web/src/assets_http.rs#L40)):
  `full` (tính đủ cả năm) · `months` (theo số tháng sử dụng, áp cả cho năm ghi giảm) ·
  `next_year` (bắt đầu từ năm sau).
- **Số dư chuyển sổ**: `opening_depreciation` + `opening_year` — nhận sổ cũ từ Excel mà không phải
  tính lại từ đầu.
- Dừng tại `decrease_date` (năm ghi giảm).
- **Chốt năm** `/depreciation/close` và **mở lại** `/depreciation/runs/{year}`
  ([`assets_reports.rs:364`](../../crates/platform-web/src/assets_reports.rs#L364),
  [`:424`](../../crates/platform-web/src/assets_reports.rs#L424)) — có hai khóa an toàn:
  **không chốt năm chưa đến**, và **chỉ mở lại được năm chốt gần nhất**; năm đã chốt thì số liệu
  **đóng băng**, `schedule` đọc lại từ `ast_depreciation` chứ không tính lại.
- Chốt xong **báo cho mọi người quản lý tài sản** (`notifications`).
- Tỷ lệ tự suy từ số năm sử dụng (`100 / useful_life_years`) nếu chỉ nhập số năm.

### 2.5 Báo cáo và Excel

[`assets_reports.rs:447`](../../crates/platform-web/src/assets_reports.rs#L447) — 5 báo cáo,
đều xuất `.xlsx` ngay tại cổng Rust
([`assets_xlsx.rs:34 layout`](../../crates/platform-web/src/assets_xlsx.rs#L34)):

| Báo cáo | Tệp xuất | Ghi chú |
|---|---|---|
| Tổng hợp (6 lát cắt: loại, TSCĐ/CCDC, nguồn, tình trạng, phòng, địa điểm) | `tong-hop-tai-san-{lát}-{năm}.xlsx` | có dòng TỔNG CỘNG |
| **Sổ tài sản cố định** | `so-tai-san-co-dinh-{năm}.xlsx` | 19 cột: nước/năm sản xuất, số chứng từ, nguyên giá, tỷ lệ, lũy kế đầu năm, hao mòn trong năm, lũy kế cuối năm, giá trị còn lại, nguồn hình thành, ngày + lý do ghi giảm |
| **Sổ công cụ, dụng cụ** | `so-cong-cu-dung-cu.xlsx` | gom nhóm theo phòng sử dụng |
| **Tăng / giảm tài sản** | `tang-giam-tai-san-{từ}-{đến}.xlsx` | cột Hao mòn lũy kế khi giảm, Giá trị còn lại khi giảm, **Giá trị thu hồi** |
| **Bảng hao mòn năm** | `bang-hao-mon-{năm}.xlsx` | cột "Đã chốt" |

Ô số ghi là số, chuỗi bắt đầu bằng `=` bị chèn `'` chống chạy thành công thức
([`assets_xlsx.rs:119`](../../crates/platform-web/src/assets_xlsx.rs#L119) và phép thử
`csv_cell_khop_node` ở [`assets_http.rs:1702`](../../crates/platform-web/src/assets_http.rs#L1702)).

### 2.6 Nhập hàng loạt

[`assets_import.rs:18`](../../crates/platform-web/src/assets_import.rs#L18) — **CSV và .xlsx**,
**24 cột**, mỗi cột nhận **nhiều tên tiêu đề khác nhau đã bỏ dấu** (`ma_tai_san` / `ma_ts` / `ma` /
`code`; `nguyen_gia` / `gia_tri`; `phong_su_dung` / `bo_phan_su_dung` / `phong_ban` / `phong`…),
tự dò dấu phân cách (`,` `;` tab), bỏ BOM. Ba công tắc: **`dry_run`** (chạy thử, không ghi),
`create_locations` (tự tạo địa điểm chưa có), `skip_errors`. Tình trạng nhận cả tên tiếng Việt
([`:44`](../../crates/platform-web/src/assets_import.rs#L44)).

### 2.7 Trường tùy biến, QR, bảo dưỡng, phân quyền

- **Trường tùy biến**: 5 kiểu `text | number | date | select | bool`
  ([`assets_custom.rs:17`](../../crates/platform-web/src/assets_custom.rs#L17)), `select` tối đa
  50 lựa chọn; định nghĩa và giá trị để **bảng riêng, không đổi hình dạng `ast_assets`**.
- **QR**: `/api/assets/{id}/qr` trả **SVG** ở Rust, PNG chuyển Node
  ([`assets_http.rs:1514`](../../crates/platform-web/src/assets_http.rs#L1514));
  `/api/assets/labels` in **tem hàng loạt tới 1.000 tem**, QR nhúng sẵn data-URI
  ([`:1543`](../../crates/platform-web/src/assets_http.rs#L1543)).
- **Bảo dưỡng**: chu kỳ `maintenance_months` (riêng tài sản hoặc theo loại) → tự tính
  `next_maintenance_date`; lọc `?maintenance_due=1`; **nhắc tự động 07:45 mỗi ngày**, mỗi hạn
  nhắc đúng một lần (`maintenance_notified_for` —
  [`server/modules/assets/index.js:106`](../../../server/modules/assets/index.js#L106)).
- **Phân quyền**: vai trò nghiệp vụ `asset_manager` tạo sẵn ngay trong migration
  ([`0007:122`](../../crates/platform-core/migrations/0007_assets.sql#L122)); ba mức phạm vi
  `manage` / `all` / `deptIds`, người thường chỉ thấy tài sản mình giữ và chỉ lập được biên bản
  **Báo hỏng/mất**.

### 2.8 Hai bản in biên bản — thứ Base không có khuôn sẵn

Theo [`assets.md:64`](assets.md) và [`assets.md:73`](assets.md):

- **Biên bản biến động**: **6 thể thức riêng theo nghiệp vụ** — tiêu đề, thành phần tham gia và ô
  ký khác nhau (thanh lý: 3 bên + *"lập thành 03 bản"*; sửa chữa: đại diện đơn vị sửa chữa; báo
  hỏng/mất: người báo + HCTH), quốc hiệu, địa danh + *"ngày … tháng … năm …"*, bảng tài sản có
  dòng Cộng và cột Giá trị còn lại khi nghiệp vụ cần.
- **Biên bản kiểm kê khổ ngang**: cột *Theo sổ sách* (SL, nguyên giá, giá trị còn lại) / *SL thực
  tế* / **Chênh lệch (thừa – thiếu)** / Kết quả / Ghi chú, phần tài sản thừa tách riêng, dòng
  Cộng, đoạn tổng hợp bằng lời, kết luận, 3 ô ký. **Đây là biên bản nộp Phòng KH-TC.**

---

## 3. KHÁC BIỆT THẬT

### 3.1 Base có, CloneBase không có

| # | Thiếu | Base (bằng chứng) | CloneBase (bằng chứng) |
|---|---|---|---|
| 1 | **Trạng thái do khách tự tạo** | *"Thiết lập trạng thái tài sản"* — 4 mặc định + tạo thêm, đặt màu, đặt mặc định | `STATUS` là **hằng số 7 giá trị đóng** ở [`assets_http.rs:18`](../../crates/platform-web/src/assets_http.rs#L18) |
| 2 | **Hành động / nghiệp vụ do khách tự tạo** (điều kiện áp dụng + trường thay đổi + giá trị đặt sẵn) | *"Cài đặt hành động tùy chỉnh"*; API `extapi/v1/asset/custom.actions` và webhook `custom.action/{token}` | `MOVE_TYPE` là **hằng số 6 giá trị đóng** ([`assets_http.rs:28`](../../crates/platform-web/src/assets_http.rs#L28)); `move_specs` liệt kê trường cứng theo 6 nghiệp vụ ([`assets_moves.rs:328`](../../crates/platform-web/src/assets_moves.rs#L328)) |
| 3 | **Trường tùy chỉnh riêng từng loại tài sản** | *"Cài đặt loại tài sản"* §b — trường thuộc Loại tài sản | `ast_custom_fields` **không có `category_id`** ([`0036:2`](../../crates/platform-core/migrations/0036_assets_custom.sql#L2)) → trường dùng chung cho **mọi** tài sản |
| 4 | **Mẫu in .docx khách tự nạp** | *"Mẫu in Giao dịch"* (39 biến `${...}`, áp theo loại giao dịch) + *"mẫu in kiểm kê"* (39 biến, 16 biến lặp dòng) | `docx_template.rs` có và **6 phân hệ đang dùng**, nhưng **`grep -n asset docx_template.rs` → 0 kết quả**; bản in của ta là HTML cứng ở `/ui` |
| 5 | **Linh kiện / tồn kho theo số lượng** — *Trong kho / Đang dùng*, xuất dùng, nhập lưu kho, xuất hàng loạt, **cảnh báo số lượng tối thiểu** | 11 bài riêng (*"Xuất dùng"*, *"Nhập lưu kho"*, *"Nhập thêm số lượng"* §b, *"Xuất sử dụng hàng loạt"*); API `extapi/v1/asset/stocks` | `ast_assets.quantity` là **một số duy nhất**; `grep -rn "in_stock\|min_qty\|reorder" assets*.rs` → **0 kết quả**. `kind = 'tool'` chỉ phân loại CCDC, không phải kho |
| 6 | **Danh mục nhà cung cấp** | *"Cài đặt nhà cung cấp"* (tên, đầu mối, điện thoại, email); API `extapi/.../vendors`; biến in `${vendor_name}` | `ast_assets.supplier` là **`TEXT` tự do** ([`0007:39`](../../crates/platform-core/migrations/0007_assets.sql#L39)); `ast_moves.vendor` cũng vậy |
| 7 | **Nhãn / Tags** | *"Cài đặt nhãn/Tags"*, lọc theo tag, API `extapi/.../tags` | `grep -rn tag 0007_assets.sql 0036_assets_custom.sql` → **0 kết quả** |
| 8 | **Đề xuất tài sản có luồng duyệt** (mục đích đề xuất, người duyệt mặc định, **một người / song song / lần lượt**, chuyển tiếp, trường tùy chỉnh theo mục đích) | *"Cài đặt mục đích đề xuất"*, *"Tạo đề xuất"*, *"Duyệt đề xuất"*; API `requests`, `request.purposes` | Không có bảng nào; `grep -rn asset requests*.rs` → **0 kết quả**. Nghiệp vụ `report` (báo hỏng/mất) có xác nhận nhưng **chỉ một cấp, chỉ HCTH** |
| 9 | **Lịch bảo dưỡng định kỳ có người nhận việc** (lặp mỗi N ngày/tuần/tháng/năm, nhiều tài sản một phiếu, đánh dấu hoàn thành từng tài sản) | *"Tạo lịch bảo dưỡng"*, *"Tạo giao việc"*; API `work.orders` | Ta chỉ có **cờ ngày** `next_maintenance_date` + nhắc 07:45. Công việc chỉ sinh **sau khi đã lập biên bản sửa chữa** ([`assets_moves.rs:633`](../../crates/platform-web/src/assets_moves.rs#L633)), không có lịch lặp |
| 10 | **Người theo dõi địa điểm** (kế toán kho — xem được mọi tài sản, giao dịch, đề xuất, kiểm kê tại địa điểm) | *"Cài đặt địa điểm"* | `ast_locations` chỉ có `department_id`, không có bảng người quản lý / theo dõi ([`0007:18`](../../crates/platform-core/migrations/0007_assets.sql#L18)) |
| 11 | **Xuất Excel danh sách tài sản** | *"Xuất file Excel tài sản"*, *"...Linh kiện/tồn kho"* | `assets_xlsx.rs` chỉ dựng **5 báo cáo**; danh sách xuất **CSV qua Node** ([`assets.md:29`](assets.md)) |
| 12 | **Giao cho người sử dụng tự kiểm kê** | *"Giao cho người sử dụng tự kiểm kê"* | `audit_role` chỉ có `manage / team / view`; người giữ tài sản **không** tự chấm được ([`assets_audits.rs:26`](../../crates/platform-web/src/assets_audits.rs#L26)) |
| 13 | **Nhân bản tài sản** / tạo N tài sản giống nhau một lần | *"Chỉnh sửa, xóa, nhân bản tài sản"*, *"Tạo nhiều tài sản"*; API `quantity` ở `/webhook/asset/create` | Không có; phải nhập CSV/xlsx |
| 14 | **Gia hạn kiểm kê** sau khi quá hạn | *"Gia hạn kiểm kê"* (hệ thống **tự đóng** khi quá hạn) | Ta không tự đóng theo hạn, nên không cần gia hạn — **nhưng cũng không có hạn hiệu lực**: `ast_audits` chỉ có `audit_date`, không có ngày bắt đầu – kết thúc ([`0007:99`](../../crates/platform-core/migrations/0007_assets.sql#L99)) |

#### Ba mục trong bảng trên **không phải ta thiếu, mà là quy định khác**

| # | Vì sao ta cố ý không làm |
|---|---|
| **Khấu hao giảm dần** (Base có 2 phương pháp) | Tài sản công áp **hao mòn đường thẳng theo tỷ lệ %/năm**, không dùng số dư giảm dần. `schedule` chỉ có một công thức ([`assets.rs:200`](../../crates/platform-web/src/assets.rs#L200)) là **đúng chế độ**, không phải thiếu |
| **Giá trị thu hồi trừ khỏi giá trị phải khấu hao** (Base: *Depreciable Value = Nguyên giá − Giá trị thu hồi*) | Hao mòn tài sản công tính trên **nguyên giá**. Ta vẫn ghi `recovery_value` nhưng ở **biên bản thanh lý** ([`assets_moves.rs:340`](../../crates/platform-web/src/assets_moves.rs#L340)), đúng chỗ của nó |
| **Kỳ khấu hao theo tháng / theo ngày** | Hao mòn tài sản công tính và chốt **theo năm**. Nhu cầu "theo tháng" của ta được đáp bằng quy tắc năm đầu `months` ([`assets_http.rs:42`](../../crates/platform-web/src/assets_http.rs#L42)), không phải bằng kỳ tháng |

> Cả ba đều nên **rà lại với Phòng KH-TC theo Thông tư 23/2023/TT-BTC** trước khi coi là chốt —
> `assets.md:92` đã ghi đúng lời nhắc này trong giao diện.

### 3.2 CloneBase có, Base (theo 39 bài + 17 endpoint) KHÔNG có

| # | Chức năng | Bằng chứng |
|---|---|---|
| A | **Số quyết định thanh lý + ngày quyết định + hình thức thanh lý** — Base chỉ có *Thu từ thanh lý* và *Chi phí thanh lý* | `ast_moves.decision_no`, `decision_date`, `method` ([`0007:72`](../../crates/platform-core/migrations/0007_assets.sql#L72)); 4 hình thức chọn từ danh sách: bán thanh lý, phá dỡ hủy bỏ, điều chuyển cho đơn vị khác, hình thức khác ([`assets.md:55`](assets.md)) |
| B | **Biên bản in sẵn đúng thể thức hành chính, 6 mẫu theo nghiệp vụ** — Base để khách tự nạp .docx | [`assets.md:64`](assets.md): quốc hiệu, địa danh + ngày viết chữ, thành phần ký khác nhau, *"lập thành 03 bản"* với thanh lý |
| C | **Biên bản kiểm kê có cột CHÊNH LỆCH (thừa – thiếu)** — Base chỉ in Đúng/Sai | [`assets.md:73`](assets.md) + `ast_audit_items.book_qty` / `counted_qty` / `book_cost` / `book_remaining` ([`0007:113`](../../crates/platform-core/migrations/0007_assets.sql#L113)) |
| D | **Năm kết quả kiểm kê** (`found / missing / broken / surplus / pending`) thay vì Đúng/Sai | [`assets_http.rs:38`](../../crates/platform-web/src/assets_http.rs#L38) |
| E | **Chụp lại số liệu sổ sách vào từng dòng kiểm kê** — chấm sau không làm sai số liệu đã chấm | `ast_audit_items.book_status`, `book_dept_id`, `book_holder_id`, `book_location_id`, `book_remaining` tính bằng `schedule` ngay lúc quét ([`assets_audits.rs:416`](../../crates/platform-web/src/assets_audits.rs#L416)) |
| F | **Tổ kiểm kê có tổ trưởng và thành viên, ba vai trò** | `ast_audit_members` + [`assets_audits.rs:26`](../../crates/platform-web/src/assets_audits.rs#L26). Base chỉ có "Người kiểm kê" |
| G | **Phạm vi kiểm kê bốn chiều** (phòng × loại × địa điểm × TSCĐ/CCDC) | `ast_audits.scope_dept_ids / scope_category_ids / scope_location_ids / scope_kind` ([`0007:102`](../../crates/platform-core/migrations/0007_assets.sql#L102)). Base: phạm vi = địa điểm + Tài sản/CCDC |
| H | **Chốt hao mòn theo năm, có khóa hai chiều** — không chốt năm chưa đến, chỉ mở lại năm gần nhất, năm đã chốt thì đóng băng | [`assets_reports.rs:376`](../../crates/platform-web/src/assets_reports.rs#L376), [`:435`](../../crates/platform-web/src/assets_reports.rs#L435). Base *Xác nhận* kết quả tính nhưng không thấy ràng buộc thứ tự kỳ |
| I | **Số dư hao mòn chuyển sổ** (`opening_depreciation` + `opening_year`) — nhận sổ cũ mà không phải tính lại từ đầu | [`0007:44`](../../crates/platform-core/migrations/0007_assets.sql#L44), xử lý ở [`assets.rs:208`](../../crates/platform-web/src/assets.rs#L208) |
| J | **Nguồn hình thành tài sản** (ngân sách / viện trợ / tự mua…) — cột bắt buộc của sổ TSCĐ nhà nước | `ast_sources` ([`0007:25`](../../crates/platform-core/migrations/0007_assets.sql#L25)), lọc `?source_id=`, in trong sổ TSCĐ ([`assets_xlsx.rs:52`](../../crates/platform-web/src/assets_xlsx.rs#L52)) |
| K | **Ngưỡng nguyên giá TSCĐ 10 triệu, cảnh báo khi ghi tăng dưới ngưỡng** | `fixed_threshold` ([`assets_http.rs:55`](../../crates/platform-web/src/assets_http.rs#L55)), `threshold_warning` ở chi tiết ([`assets.md:36`](assets.md)) |
| L | **Sổ TSCĐ, sổ CCDC, bảng tăng/giảm, bảng hao mòn — in và xuất .xlsx đúng mẫu** | [`assets_xlsx.rs:48–92`](../../crates/platform-web/src/assets_xlsx.rs#L48). Base xuất Excel **danh sách**, không có **sổ theo mẫu** |
| M | **Hai bước xác nhận bàn giao** — người nhận phải xác nhận trên hệ thống, từ chối thì hoàn nguyên; HCTH xác nhận thay khi đã ký giấy | `pending_move_id`, `received_confirmed_at` ([`0007:47`](../../crates/platform-core/migrations/0007_assets.sql#L47)); [`assets_moves.rs:780–819`](../../crates/platform-web/src/assets_moves.rs#L780). Base: quản lý thao tác một nhịp, người nhận **không có bước xác nhận** |
| N | **Mẫu mã tài sản người dùng tự đặt** `{prefix}-{yyyy}-{seq:4}` | [`assets.rs:138`](../../crates/platform-web/src/assets.rs#L138). Base: chỉ đặt được **đầu mã**, phần sau là ID hệ thống |
| O | **Nhập Excel/CSV nhận nhiều tên tiêu đề đã bỏ dấu + chạy thử (`dry_run`)** | [`assets_import.rs:18`](../../crates/platform-web/src/assets_import.rs#L18). Base: *"không chỉnh sửa tiêu đề, các cột trong file mẫu"*, tối đa 500 dòng, không có chạy thử |
| P | **Quét mã nhận cả URL QR lẫn mã trần** | [`assets.rs:114 parse_code_input`](../../crates/platform-web/src/assets.rs#L114) |
| Q | **Vai trò nghiệp vụ `asset_manager` dựng sẵn trong migration** | [`0007:122`](../../crates/platform-core/migrations/0007_assets.sql#L122) |
| R | **Báo hỏng / mất do chính người giữ tài sản lập, HCTH xác nhận; xác nhận MẤT thì tự ghi giảm** | `report_kind` ([`assets_moves.rs:341`](../../crates/platform-web/src/assets_moves.rs#L341), [`:832`](../../crates/platform-web/src/assets_moves.rs#L832)) |

---

## 4. Tôi tưởng là thiếu, kiểm lại thì KHÔNG

Phần này là phần đáng giá nhất của tài liệu. **Năm mục** dưới đây tôi đã viết vào bản nháp đầu
dưới dạng *"Base có, ta không"* — cả năm đều sai.

| # | Tôi đã viết | Thực tế | Vì sao tôi sai |
|---|---|---|---|
| 1 | *"Phân hệ tài sản không có bình luận — `grep asset core_comments.rs` không ra"* | **Bình luận chạy bình thường trên tài sản.** [`server/modules/assets/index.js:83`](../../../server/modules/assets/index.js#L83) đăng ký `canComment` cho thực thể `asset`. Giao diện có hẳn thẻ *"Tệp & trao đổi"* ([`assets.md:40`](assets.md)) | Tôi đọc danh sách `NATIVE` ở [`core_comments.rs:28`](../../crates/platform-web/src/core_comments.rs#L28) thấy **không có `asset`** rồi kết luận. Nhưng `NATIVE` **không phải danh sách thực thể bình luận được** — nó là danh sách thực thể **Rust tự quyết quyền**; những thực thể ngoài danh sách thì Rust **chuyển tiếp sang Node**, và Node có. **Đọc đúng tệp, hiểu sai nghĩa của hằng số.** Đây là biến thể mới của quy tắc 3 |
| 2 | *"Không đính kèm được tệp vào tài sản, biên bản, kiểm kê"* | **Đính kèm đủ cả ba.** [`core_files/rules.rs:26`](../../crates/platform-web/src/core_files/rules.rs#L26) khai báo `"asset", "asset_move", "asset_audit"`, mỗi loại có luật `can_view` / `can_attach` riêng ([`:204`](../../crates/platform-web/src/core_files/rules.rs#L204), [`:293`](../../crates/platform-web/src/core_files/rules.rs#L293)) | Tìm `grep -n asset core_files.rs` → 0 kết quả. Nhưng luật nằm ở **`core_files/rules.rs`**, không phải `core_files.rs`. **Tìm sai tệp trong cùng một mô-đun rồi kết luận.** |
| 3 | *"Ta không có kiểm kê — Base có 6 bài, ta chỉ có sổ tài sản"* | **Có đầy đủ**: 3 bảng, 7 đường dẫn, 615 dòng ([`assets_audits.rs`](../../crates/platform-web/src/assets_audits.rs)), quét mã, tài sản thừa, chốt/mở lại, **và biên bản kiểm kê có cột Chênh lệch mà Base không có** | Đề bài liệt kê 4 tệp `assets*.rs`, tôi tin danh sách đó thay vì `ls` thư mục. Thư mục có **8** tệp |
| 4 | *"Không có điều chuyển, chỉ có bàn giao"* | **6 nghiệp vụ**, điều chuyển (`transfer`, tiền tố `DC`) là một trong sáu ([`assets_moves.rs:18`](../../crates/platform-web/src/assets_moves.rs#L18)) | Cùng nguyên nhân #3 |
| 5 | *"Không có trường tùy chỉnh theo loại tài sản"* | **Nửa đúng, và nửa sai quan trọng hơn nửa đúng.** Trường tùy biến **có** (5 kiểu, [`assets_custom.rs:17`](../../crates/platform-web/src/assets_custom.rs#L17)) và đủ cả định nghĩa, nhập, xem ([`assets.md:95`](assets.md)). Cái thiếu thật là **phạm vi**: trường của ta dùng chung cho mọi tài sản, của Base thuộc từng Loại tài sản | Nếu dừng ở "không có" thì đã bỏ mất 224 dòng mã đang chạy, và **ghi sai hẳn việc phải làm**: việc là *thêm `category_id` vào `ast_custom_fields`*, không phải *dựng trường tùy biến* |

**Thêm hai thứ tôi tưởng ta không có:**

- **QR hàng loạt**: tưởng ta chỉ có QR từng cái. Thật ra `/api/assets/labels` in tới **1.000 tem**
  một lần, chọn 2/3/4 cột ([`assets_http.rs:1543`](../../crates/platform-web/src/assets_http.rs#L1543),
  [`assets.md:28`](assets.md)) — ngang Base.
- **Đọc .xlsx**: tưởng ta chỉ nhận CSV. Thật ra `assets_import.rs` đọc thẳng `.xlsx` tại cổng Rust
  ([`assets_import.rs:2`](../../crates/platform-web/src/assets_import.rs#L2)), và `assets.md:139`
  ghi mục này **"Xong"** — chính `assets.md:154` (mục việc cần làm) lại vẫn còn dòng cũ nói Rust
  chưa đọc được xlsx. **Hai chỗ trong cùng một tệp mâu thuẫn nhau** — xem §6.

> **Bài học chung của cả năm lần:** bốn trong năm lần sai **không phải vì đo thiếu Base** mà vì
> **chưa biết rõ chính CloneBase** — đúng như dòng cuối §3 của `00-CHI-MUC-DOI-CHIEU.md`. Lần này
> nguyên nhân cụ thể lại mới: *tin danh sách tệp người khác đưa*, và *đọc đúng tệp nhưng hiểu sai
> nghĩa một hằng số*.

---

## 5. Điều quan trọng nhất rút ra

`payroll` là **khuôn có phần luật lắp sẵn**. `assets` **không phải** — và chỗ khác nhau nằm đúng ở
một điểm:

> **Base Asset bán cái máy để khách tự dựng nghiệp vụ** (tự tạo trạng thái, tự tạo hành động với
> điều kiện và tác động, tự nạp mẫu in .docx).
> **CloneBase `assets` dựng sẵn 6 nghiệp vụ, 6 trạng thái và 6 mẫu biên bản — đúng thể thức hành
> chính nhà nước — rồi đóng cửa lại.**

Với một cơ quan thì đóng cửa là **đúng**: biên bản thanh lý tài sản công không được phép mỗi nơi
một kiểu, và *"lập thành 03 bản"* không phải tùy chọn. Nhưng nó làm `assets` thành phản đề của
`payroll`:

| | `payroll` | `assets` |
|---|---|---|
| Cột / trường | người dùng tự đặt (`pr_columns`) | **47 cột cứng** + trường tùy biến dùng chung |
| Công thức / nghiệp vụ | người dùng tự viết (`formula.rs`) | **6 nghiệp vụ hằng số** |
| Phần luật | **lắp sẵn làm nguồn và làm hàm** | **lắp sẵn làm toàn bộ khung** |
| Mở rộng | sửa công thức là xong | **phải sửa mã Rust** |

Mức mở cửa hợp lý cho `assets` **không phải** là bắt chước Base cho tự tạo nghiệp vụ. Hai chỗ
đáng mở, theo đúng tinh thần `payroll`, là:

1. **Trường tùy biến theo Loại tài sản** (`ast_custom_fields.category_id`) — mở phần *dữ liệu*,
   giữ nguyên phần *thủ tục*. Rẻ, không chạm nghiệp vụ.
2. **Mẫu in .docx người dùng tự nạp**, **đặt cạnh** 6 mẫu dựng sẵn chứ không thay thế —
   `docx_template.rs` đã có sẵn và **6 phân hệ đang dùng**, nên đây là việc nối dây, không phải
   việc dựng mới.

Còn trạng thái và nghiệp vụ thì **nên để đóng**, và ghi rõ lý do vào tài liệu, để lần sau không ai
mở lại bàn luận.

---

## Sửa sau khi phiên điều phối kiểm lại bằng mã

Tài liệu này ban đầu ghi `STATUS` có **6** giá trị. Đếm lại ở [`assets_http.rs:18`](../../crates/platform-web/src/assets_http.rs#L18) thì có **7**: `in_use`, `unused`, `broken`, `repairing`, `pending_disposal`, `disposed`, `lost`. Số 6 là của `MOVE_TYPE` ở [`:28`](../../crates/platform-web/src/assets_http.rs#L28) — đúng 6, nhưng khác hằng số.

**Nội dung kết luận không đổi** (`STATUS` vẫn là hằng số đóng biên dịch vào mã, Base vẫn cho khách tự tạo trạng thái), nhưng con số sai là con số sai. Ghi lại đúng chỗ để lần sau không ai chép tiếp.

---

## 6. Việc tiếp (ghi nhận, chưa làm)

- [ ] **`ast_custom_fields.category_id`** — trường tùy biến theo Loại tài sản. Việc nhỏ, giá trị
      cao, là chỗ hở thật rõ ràng nhất của phân hệ này.
- [ ] **Linh kiện / tồn kho theo số lượng** — *Trong kho / Đang dùng*, xuất dùng, nhập lưu kho,
      **cảnh báo số lượng tối thiểu**. Văn phòng phẩm, mực in của Ban đang không có chỗ quản.
      Đây là **mục nặng nhất** trong danh sách và nên hỏi HCTH có thật sự cần trước khi làm.
- [ ] **Danh mục nhà cung cấp** (`ast_vendors`) thay cho `supplier TEXT` — cần cho theo dõi bảo
      hành và cho đối chiếu mua sắm với `ipm`.
- [ ] **Nối `docx_template.rs` vào `assets`** — mẫu in biên bản biến động và biên bản kiểm kê do
      người dùng nạp, đặt cạnh 6 mẫu cứng. Tham khảo cách `hrm/tpl.rs`, `timeoff/tpl.rs` làm.
- [ ] **Ngày bắt đầu – kết thúc cho đợt kiểm kê** (`ast_audits` hiện chỉ có `audit_date`) — kèm
      quyết định có tự đóng khi quá hạn như Base hay không.
- [ ] **Giao cho người giữ tự kiểm kê** — thêm vai trò thứ tư vào `audit_role`. Nghiệp vụ kiểm kê
      của cơ quan có bước "người sử dụng tự kê khai", hiện phải làm ngoài hệ thống.
- [ ] **Xuất .xlsx cho danh sách tài sản** (hiện chỉ CSV qua Node) — thêm một `layout` vào
      `assets_xlsx.rs`.
- [ ] **Nhãn / Tags** — cân nhắc; với một cơ quan thì `category` + `source` + `department` có thể
      đã đủ, đừng thêm chiều phân loại thứ tư nếu không có người dùng thật yêu cầu.
- [ ] **Rà ba mục khấu hao với Phòng KH-TC** theo Thông tư 23/2023/TT-BTC: một phương pháp đường
      thẳng, tính trên nguyên giá (không trừ giá trị thu hồi), chốt theo năm. Xác nhận rồi thì ghi
      vào tài liệu là **quyết định**, không phải **thiếu**.
- [ ] **Sửa mâu thuẫn trong [`assets.md`](assets.md)**: dòng 139 ghi nhập .xlsx **"Xong"**, dòng
      154 vẫn còn mục việc *"Rust chưa có crate đọc/ghi xlsx"*. Mã hiện tại
      ([`assets_import.rs`](../../crates/platform-web/src/assets_import.rs),
      [`assets_xlsx.rs`](../../crates/platform-web/src/assets_xlsx.rs)) cho thấy dòng 139 đúng.
      **Việc của phiên khác — tôi chỉ ghi nhận, không sửa `assets.md`.**
- [ ] **Hai endpoint API Base chưa mở được thân**: *5.9 Get all Transactions by Asset Code* và
      *5.12 Get List Vendors*. Tôi chỉ xác nhận được tên ở mục lục, **không đoán đường dẫn**.
      Ai đo lại thì bấm riêng hai mục đó trên trang Postman.
