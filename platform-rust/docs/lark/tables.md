# Đặc tả thiết kế: Bảng dữ liệu đa chiều (Lark Base / Bitable)

> **Phân hệ:** `tables` (Bảng dữ liệu dùng chung) · **Đích triển khai:** `platform-rust` (`mod-tables`)  
> **Trạng thái đối chiếu:** Kế thừa toàn bộ tính năng đợt 3 (`tables`, `columns`, `records`, `views`, `forms`, `forms/:fid/token`, `formula/check`, `import/parse`, `import`, `records/bulk-delete`, `options`, `members`, `settings`).  
> **Ranh giới bảo mật nghiêm ngặt:** `tables` chỉ dùng cho **danh mục dùng chung & dữ liệu nghiệp vụ non-PII** (nhà thầu, gói thầu, danh mục văn phòng phẩm, thiết bị, theo dõi đầu mục công việc/hợp đồng). **Tuyệt đối không dùng `tables` để lưu dữ liệu công dân/tiếp dân (`citizen`), hồ sơ bồi thường (`gpmb`), CCCD/tài khoản ngân hàng (`hrm`), hay bảng lương (`payroll`).**

---

## 1. Bối cảnh & Mục tiêu nâng cấp

Trong bản Node đợt 3 (`tests/contract/tables-automation/test-tables.js`), phân hệ `tables` đã có cấu trúc rất vững: tạo bảng, định nghĩa cột (văn bản, số, tiền tệ, công thức `ROUND(...)`, chọn đơn/đa), nhập từ Excel có kiểm thử trước (`dry_run`), thùng rác (`trash` + `purge`), biểu mẫu thu thập công khai (`forms` + token + public route có giới hạn tần suất), và dịch vụ `tablesService.options` để làm nguồn chọn cho Đề xuất & Quy trình.

Theo cảm hứng **Lark Base (Bitable)**, bước nâng cấp cho bản Rust tập trung biến `tables` thành **nền tảng dữ liệu không cần lập trình (no-code workspace)** thống nhất nhưng an toàn:
1. **Đa góc nhìn trực tiếp trên một nguồn dữ liệu (Multi-View):** Cùng một bảng dữ liệu có thể chuyển đổi tức thì giữa **Grid (Bảng tính)**, **Kanban (Bảng thẻ theo cột trạng thái)**, **Gallery (Thư viện thẻ hồ sơ/tài sản)**, **Calendar (Lịch theo cột ngày)**, và **Form (Biểu mẫu nhập liệu)**.
2. **Liên kết bảng & Tra cứu (Record Link + Lookup + Rollup):** Cho phép cột ở Bảng A (ví dụ *Hợp đồng / Gói thầu*) liên kết sang dòng của Bảng B (*Danh mục Nhà thầu*) và tự kéo trường `Lookup` (mã số thuế, người liên hệ công việc) hoặc tính `Rollup` (tổng giá trị các hợp đồng của nhà thầu).
3. **Phân quyền chi tiết theo Bảng, Góc nhìn & Cột (Field-level & Record-level Scope):** Cho phép chia sẻ một góc nhìn chỉ đọc (Read-only View) hoặc ẩn một số cột nội bộ (ví dụ cột giá dự toán) với nhóm người xem nhất định.
4. **Sẵn sàng nối `automation` & `requests`:** Mỗi khi dòng được thêm/sửa hoặc đổi trạng thái trên Kanban, phát sự kiện chuẩn (`tables.record.created`, `tables.record.updated`) để `automation` kích hoạt gửi thẻ Chat hoặc tạo việc.

---

## 2. Điểm "Cảm hứng Lark" (Lark Base / Bitable)

| Cơ chế Lark Base | Áp dụng cho Ban QLDA (`CloneBase`) |
|---|---|
| **View Switcher (Grid / Kanban / Gallery / Calendar / Form)** | Thanh chuyển góc nhìn ngay dưới tên bảng; mỗi góc nhìn lưu cấu hình bộ lọc (`filters`), sắp xếp (`sort`), nhóm dòng (`group_by`), cột hiển thị (`visible_cols`) và thuộc tính riêng (ví dụ cột chia làn của Kanban, cột ngày của Calendar). |
| **Relation, Lookup & Rollup Columns** | Bổ sung 3 kiểu cột liên kết giữa các bảng: `link` (trỏ bản ghi bảng khác, hỗ trợ chọn 1 hoặc nhiều), `lookup` (hiển thị giá trị cột từ bảng đích), `rollup` (tổng hợp `SUM` / `COUNT` / `MIN` / `MAX` theo liên kết). |
| **Inline Cell Editing & Summary Bar** | Trong góc nhìn Grid: sửa trực tiếp tại ô (inline edit), đổi độ rộng cột, cố định cột đầu tiên (`freeze column`), và **thanh tổng hợp cuối bảng** (Count, Sum, Avg cho các cột số/tiền). |
| **Shareable Form with Field Rules** | Góc nhìn Form hỗ trợ bật/tắt công khai qua token (`/api/public/tables/:token`), ẩn/hiện trường có điều kiện đơn giản, giới hạn lượt gửi chống spam (`limiter`), và không lộ dữ liệu các dòng đã gửi trước đó. |
| **View-scoped & Column-level ACL** | Người quản lý bảng (`manager`) có thể khóa chỉnh sửa trên một số cột tính toán/quan trọng và giới hạn nhóm người dùng chỉ thấy một góc nhìn cụ thể. |

---

## 3. Luồng nghiệp vụ chi tiết

```mermaid
flowchart TD
    T["1. Tạo Bảng & Định nghĩa Cột (Text, Number, Money, Select, Date, User, Link, Lookup, Formula)"] --> V["2. Cấu hình Đa góc nhìn (Grid / Kanban / Gallery / Calendar / Form)"]
    V --> IN{"3. Nguồn nhập dữ liệu"}
    IN -->|Nhập trực tiếp Grid / Kéo thẻ Kanban| REC["Lưu Bản ghi + Tính Formula/Lookup"]
    IN -->|Nhập Excel dry_run -> import| REC
    IN -->|Public Form qua token + rate-limit| REC
    REC -->|Phát event sau commit| AUTO["Automation / Chat Card / Tạo Task"]
    REC -->|Cung cấp API /options| REQ["Làm nguồn dữ liệu cho Đề xuất & Quy trình"]
```

### Xử lý tính toán Formula / Lookup / Rollup
- **Kiểm tra vòng lặp DAG:** Khi tạo hoặc sửa cột `formula`, `lookup`, hoặc `rollup`, backend dựng đồ thị phụ thuộc giữa các cột (và giữa 2 bảng liên kết) để **chặn công thức vòng tròn** (kế thừa và mở rộng kiểm thử hiện có tại `POST /api/tables/:id/formula/check`).
- **Đánh giá an toàn (No-eval):** Toàn bộ biểu thức công thức dùng bộ phân tích cú pháp an toàn (`parser` + AST trong Rust), tuyệt đối không dùng `eval` hay SQL động ghép chuỗi.

---

## 4. Trường dữ liệu đề xuất

> Kế thừa các bảng Node hiện có (`tables`, `table_columns`, `table_records`, `table_views`, `table_forms`, `table_members`). Các phần mở rộng Lark Base dùng tiền tố `rs_`:

### 4.1. Mở rộng cấu hình Góc nhìn (`rs_table_view_ext`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `view_id` | `INTEGER` / `BIGINT` | `PK`, tham chiếu `table_views.id` | ID góc nhìn |
| `view_kind` | `TEXT` | `NOT NULL DEFAULT 'grid'` | `grid` \| `kanban` \| `gallery` \| `calendar` \| `form` |
| `group_by_col_id` | `INTEGER` / `BIGINT` | `NULL` | Cột nhóm dòng (Grid) hoặc cột chia làn (Kanban) |
| `date_col_id` | `INTEGER` / `BIGINT` | `NULL` | Cột ngày hiển thị lên Calendar |
| `cover_col_id` | `INTEGER` / `BIGINT` | `NULL` | Cột ảnh đính kèm hiển thị trên Gallery |
| `card_fields_json` | `TEXT` / `JSONB` | `NULL` | Danh sách ID cột hiển thị trên thẻ Kanban/Gallery |
| `col_widths_json` | `TEXT` / `JSONB` | `NULL` | Bản đồ `col_id -> width_px` cho Grid |
| `frozen_cols` | `INTEGER` | `NOT NULL DEFAULT 1` | Số cột cố định bên trái trong Grid |
| `summary_row_json` | `TEXT` / `JSONB` | `NULL` | Cấu hình phép tính cuối cột (`sum`, `avg`, `count`) |
| `allowed_roles_json` | `TEXT` / `JSONB` | `NULL` | Giới hạn vai trò/nhóm người dùng được xem góc nhìn này |

### 4.2. Liên kết giữa các bảng & Cột suy diễn (`rs_table_column_relations`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `column_id` | `INTEGER` / `BIGINT` | `PK`, tham chiếu `table_columns.id` | ID cột hiện tại |
| `relation_kind` | `TEXT` | `NOT NULL` | `link` \| `lookup` \| `rollup` |
| `target_table_id` | `INTEGER` / `BIGINT` | `NOT NULL` | ID bảng đích |
| `link_column_id` | `INTEGER` / `BIGINT` | `NULL` | Cột `link` trung gian (với `lookup`/`rollup`) |
| `target_column_id` | `INTEGER` / `BIGINT` | `NULL` | Cột đích cần kéo giá trị hoặc tổng hợp |
| `allow_multi` | `INTEGER` / `BOOLEAN` | `NOT NULL DEFAULT 0` | Cho phép liên kết nhiều dòng |
| `rollup_agg` | `TEXT` | `NULL` | `count` \| `sum` \| `avg` \| `min` \| `max` |

### 4.3. Chỉ mục liên kết bản ghi (`rs_table_record_links`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `source_record_id` | `INTEGER` / `BIGINT` | `NOT NULL` | ID dòng chứa cột `link` |
| `column_id` | `INTEGER` / `BIGINT` | `NOT NULL` | ID cột `link` |
| `target_record_id` | `INTEGER` / `BIGINT` | `NOT NULL`, index | ID dòng ở bảng đích |
| `sort_order` | `INTEGER` | `NOT NULL DEFAULT 0` | Thứ tự liên kết |

*(Khóa chính ghép `(source_record_id, column_id, target_record_id)` giúp truy vấn đảo chiều và tính `lookup`/`rollup` nhanh, không phải quét toàn bộ JSON).*

### 4.4. Quyền theo cột (`rs_table_column_acl`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `table_id` | `INTEGER` / `BIGINT` | `NOT NULL` | ID bảng |
| `column_id` | `INTEGER` / `BIGINT` | `NOT NULL` | ID cột |
| `role_scope` | `TEXT` | `NOT NULL` | `viewer` \| `editor` |
| `can_read` | `INTEGER` / `BOOLEAN` | `NOT NULL DEFAULT 1` | Được xem giá trị cột |
| `can_write` | `INTEGER` / `BOOLEAN` | `NOT NULL DEFAULT 1` | Được sửa giá trị cột |

---

## 5. API đề xuất

### 5.1. Tuyến kế thừa từ Node (`tests/contract/tables-automation/test-tables.js`)
- Bảng & Cài đặt: `GET/POST /api/tables`, `GET/PUT/DELETE /api/tables/:id`, `GET/PUT /api/tables/settings`, `GET/POST /api/tables/:id/members`
- Cột & Công thức: `POST/PUT/DELETE /api/tables/:id/columns...`, `POST /api/tables/:id/formula/check`
- Bản ghi & Nhập xuất: `GET/POST /api/tables/:id/records`, `GET/PUT/DELETE /api/tables/:id/records/:rid`, `DELETE /api/tables/:id/records/:rid/purge`, `POST /api/tables/:id/records/bulk-delete`, `GET /api/tables/:id/options`, `POST /api/tables/:id/import/parse`, `POST /api/tables/:id/import`
- Góc nhìn & Biểu mẫu: `GET/POST/PUT/DELETE /api/tables/:id/views...`, `GET/POST/PUT/DELETE /api/tables/:id/forms...`, `POST /api/tables/:id/forms/:fid/token` + route công khai `POST /api/public/tables/:token`

### 5.2. Tuyến mở rộng cho Lark Base

| Method | Đường dẫn | Quyền kiểm tra | Mục đích |
|---|---|---|---|
| `GET` | `/api/tables/:id/views/:vid/data` | Thành viên xem được bảng & thuộc `allowed_roles` của view | Trả dữ liệu đã lọc, sắp xếp, phân nhóm (hoặc chia làn Kanban / khung ngày Calendar) kèm dòng tổng hợp `summary` và danh sách cột được phép xem (`can_read`). |
| `PATCH` | `/api/tables/:id/records/:rid/cell` | Thành viên có quyền ghi bảng & quyền ghi cột (`can_write`) | Sửa nhanh 1 ô trong Grid hoặc kéo thẻ sang cột trạng thái mới trên Kanban, tự động tính lại `formula`/`rollup` liên quan. |
| `PUT` | `/api/tables/:id/views/:vid/layout` | Quản lý bảng (`owner` / `manager`) | Lưu cấu hình giao diện góc nhìn (`col_widths_json`, `frozen_cols`, `group_by_col_id`, `card_fields_json`, `summary_row_json`). |
| `GET` | `/api/tables/:id/columns/:cid/link-candidates` | Quyền đọc bảng hiện tại VÀ quyền đọc bảng đích | Tìm kiếm nhanh bản ghi ở bảng đích để gắn vào cột `link` (trả `id`, nhãn chính và 1–2 cột phụ). |
| `PUT` | `/api/tables/:id/columns/:cid/acl` | Quản lý bảng | Thiết lập quyền đọc/ghi cấp cột (`can_read`, `can_write`) theo vai trò trên bảng. |
| `GET` | `/api/tables/:id/export` | Quyền xem bảng (chỉ xuất cột `can_read = 1`) | Xuất bảng hoặc góc nhìn hiện tại ra `.xlsx` thật (`?format=xlsx`) theo đúng bộ lọc đang mở. |

---

## 6. Ràng buộc bảo mật & Lưu ý triển khai Rust

1. **Chống rò dữ liệu qua `link` và `lookup`:** Khi người dùng xem Bảng A có cột `lookup` kéo từ Bảng B, server phải kiểm tra người dùng có quyền xem Bảng B (hoặc bảng B được đánh dấu `shared_lookup = true` bởi quản lý bảng B) trước khi trả về giá trị cột `lookup`; không cho phép lợi dụng cột `lookup` để đọc trộm bảng riêng tư.
2. **Tuyến công khai biểu mẫu (`/api/public/tables/:token`):** Bắt buộc đi qua rate-limiter của `platform-core`, kiểm tra `X-Requested-With: qtdh`, không trả về bất kỳ dữ liệu dòng nào đã có trong bảng, và chỉ chấp nhận các trường đã khai báo trong `table_forms.fields`.
3. **Không lưu PII công dân / nhân sự nhạy cảm:** Hệ thống cần hiển thị cảnh báo hướng dẫn ngay khi tạo bảng mới hoặc tạo biểu mẫu công khai nhắc cán bộ Ban QLDA không thu thập CCCD, thông tin người dân tố cáo hay số tài khoản ngân hàng qua `tables` (các nghiệp vụ đó thuộc phân hệ chuyên biệt có mã hóa và phân quyền cô lập).
4. **Quyền admin không vượt quyền bảng riêng tư & cột ẩn:** Theo chuẩn `01-BAN-GIAO-TU-NODE-DOT3.md`, việc kiểm quyền đọc bảng/cột kiểm tra membership và ACL của chính bảng đó, không mặc định bypass mọi bảng nội bộ.
