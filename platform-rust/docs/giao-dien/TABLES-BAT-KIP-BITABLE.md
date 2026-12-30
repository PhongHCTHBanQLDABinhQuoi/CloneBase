# Bản giao việc kỹ thuật: `tables` bắt kịp `bitable` (Lark)

> Lập ngày **30/12/2026** từ phép đo trực tiếp `bitable.ts` (49) + `base.ts` (3) = **52 endpoint**
> (**24/52 = 46,2%** tạo/sửa/xóa khuôn — [DOI-CHIEU-LARK-CON-LAI.md](DOI-CHIEU-LARK-CON-LAI.md) §2.9)
> đối chiếu với hiện trạng `tables` trong [tables.md](tables.md) và bộ kiểm quyền thực tế
> [test-row-col.js](../../../tests/contract/tables-quyen/test-row-col.js) (commit `fc6c181`).  
> **Nguyên tắc sắp xếp:** xếp theo **giá trị / công sức**, không xếp theo thứ tự phát hiện.

---

## 0. Hiện trạng quyền dòng & quyền cột của ta (đọc trực tiếp `test-row-col.js`)

Trước khi lên danh sách việc, ghi nhận đúng những gì **`tables` ĐÃ XONG ở backend** (chỉ có ở cổng
Rust — bộ kiểm tự bỏ qua khi chạy vào Node):

- **Quyền cấp cột (`column.options.acl`):** `{ editor: 'read' | 'hidden', viewer: 'read' | 'hidden' }`.
  Đã chặn mọi đường vòng: `GET/PUT/POST /records`, `POST /import`, `DELETE/GET /api/files` (tệp ở
  cột chỉ xem/ẩn), `GET /tables/{id}` (`columns`), `?q=`, `?filters=`, `/summary`, `/export`,
  `/api/search`, và **lịch sử bản ghi kể cả sau khi xóa cột ẩn**.
- **Quyền cấp dòng (`GET/PUT /api/tables/{id}/row-rules`):** mảng luật `[{ roles, match, when: [{ col, op, value }] }]`,
  hỗ trợ biến `$my_dept`, `$me`, và cột hệ thống `_created_by`. Đã chặn mọi đường vòng: `record_count`,
  `row_restricted`, `/summary` (`values` + `groups`), `sort`/phân trang, `filters` (kể cả `match=any`),
  `?q=`, `/api/search`, `/export`, `/options`, `GET/PUT/DELETE` (404), `bulk-delete`, thùng rác,
  tệp & bình luận của dòng (403), ghi đẩy dòng ra ngoài phạm vi (403/`import` báo lỗi), **bảng liên
  kết thứ 2** (che nhãn `hidden: true`, `lookup`/`rollup` chỉ tính dòng được xem, chặn nối mới 400,
  ẩn nhãn trong lịch sử), và **khóa xóa/đổi kiểu cột đang dùng trong luật** (400).
- **Phần còn thiếu so với `bitable/v1` + `base/v2`:** nhóm điều kiện lồng nhau (`condition_groups[]`),
  quyền `other_perm` / phân tách đọc–sửa–xóa chi tiết theo từng luật, và **giao diện cấu hình
  `row-rules` / `options.acl`** trong `/ui` (`tables.md` lập ngày 25–26/12 chưa có hai màn này).

---

## 1. Bảng việc cần làm — xếp theo **giá trị / công sức**

| Hạng | Mục | Lark làm thế nào (endpoint + hình dạng dữ liệu) | Ta đang có gì | Phải thêm gì (bảng / cột / tuyến / UI) | Công sức | Lý do xếp hạng |
|---:|---|---|---|---|---|---|
| **1** | **UI cấu hình quyền dòng & quyền cột** | `POST/PUT /bitable/v1/apps/:id/roles` (`rec_rule`, `field_perm`, `block_roles`) và `/base/v2/.../roles` | **Backend ĐÃ XONG & có test chống rò rỉ** (`PUT /api/tables/{id}/row-rules`, `column.options.acl`) | **Chỉ thêm UI** trong tab *Phân quyền* (`MembersTab`) & hộp thoại cột (`ColumnModal`): trình dựng `when[]` (`$me`, `$my_dept`, `_created_by`), lưới ma trận vai trò × cột (`Sửa / Chỉ xem / Ẩn`) | **Nhỏ** | **Tỷ lệ giá trị/công sức cao nhất:** biến năng lực backend đã có thành thứ dùng được ngay cho nhiều phòng chung 1 bảng |
| **2** | **Liên kết hai chiều (`DuplexLink`)** | `POST /tables/:id/fields` với `ui_type: "DuplexLink"`, `property: { table_id, back_field_name }` tự sinh cột ngược ở bảng đích | Cột `link` **1 chiều** (`options.table_id`, `lookup_cols`) — [DOI-CHIEU-LARK.md](DOI-CHIEU-LARK.md) §4.3 | Cột `options.two_way` + `options.back_col_id` trên `tbl_columns`; khi tạo/sửa/xóa bản ghi đồng bộ hai đầu trong cùng transaction; tôn trọng kiểm quyền 2 lớp ở cả hai bảng (giữ mẫu `hidden: true` từ `test-row-col.js`) | **Vừa** | Mở khóa nghiệp vụ quản lý quan hệ cha–con hai chiều (dự án ↔ gói việc, hợp đồng ↔ chứng từ) |
| **3** | **Dạng xem Gantt (`gantt`)** | `POST /tables/:id/views` với `view_type: "gantt"` (4 dạng xem kia: `grid`, `kanban`, `gallery`, `form`) | 4 dạng xem: `grid`, `kanban`, `calendar`, `gallery` (`tbl_views.config.mode`, [tables.md](tables.md):57) | Mở `config.mode = "gantt"` + `start_col`, `end_col`, `color_col?` trong `tbl_views`; 1 thành phần Gantt trên `/ui` dùng lại lọc khoảng ngày của `calendar` và sửa ngày kéo thả qua `PUT /records/{id}` | **Vừa** | Khớp trực tiếp nhu cầu theo dõi tiến độ kế hoạch/công việc của cơ quan nhà nước |
| **4** | **Nhóm trường (`field_groups`)** | `POST /bitable/v1/apps/:id/tables/:id/field_groups` | `tbl_columns` phẳng (tối đa 100 cột), chỉ có `sort_order` và `hidden` | Bảng `tbl_column_groups(id, table_id, name, sort_order, collapsed)` + cột `group_id` ở `tbl_columns`; tuyến CRUD `/api/tables/{id}/column-groups`; gom nhóm trên lưới & ngăn chi tiết | **Nhỏ–Vừa** | Rất hữu ích khi bảng có >15–20 cột, chi phí thấp, không đụng kiểm quyền dòng/cột |
| **5** | **Chỉnh từng trường trong Biểu mẫu công khai** | `PATCH /tables/:id/forms/:id` + `PATCH /tables/:id/forms/:id/fields/:id` (bật/tắt, nhãn, mô tả, bắt buộc theo từng trường) | `tbl_forms.fields` là 1 khối JSON sửa cả cụm, chỉ 9 loại trường `PUBLIC_FORM_TYPES` | Giữ `tbl_forms`, thêm tuyến `PATCH /api/tables/{id}/forms/{fid}/fields/{col_id}` (cập nhật 1 mục an toàn thay vì ghi đè cả mảng JSON) + cải thiện `FormModal` (ẩn/hiện, bắt buộc, thứ tự) | **Nhỏ** | Giảm rủi ro ghi đè lẫn nhau khi nhiều quản trị cùng sửa biểu mẫu |
| **6** | **Số tự tăng (`AutoNumber`) + `Url` / `Phone` / `Progress` / `Rating`** | `ui_type` có `AutoNumber` (`property.auto_serial`: `system_number` / `fixed_text` / `created_time`), `Url`, `Phone`, `Progress`, `Rating` | 14 kiểu cột (`TYPES` 12 + `lookup`/`rollup`), chưa có 5 kiểu này | Bổ sung từng kiểu vào `EXTRA_TYPES` (không phá dạng `/meta` cũ) + bộ đếm `auto_serial` theo năm/bảng; hiển thị an toàn ở `CellValue` | **Vừa** | `AutoNumber` đặc biệt thực dụng cho sổ theo dõi hành chính; 4 kiểu còn lại dễ làm dần |
| **7** | **Nhân bản bảng (schema ± dữ liệu)** | `POST /bitable/v1/apps/:id/copy` | Chưa có tuyến nhân bản bảng | Tuyến `POST /api/tables/{id}/clone` `{ include_records: bool, name }` — chép `tbl_columns`, `tbl_views`, `row-rules` (bỏ qua `tbl_forms` token cũ, đặt lại người gọi làm `manager`) | **Nhỏ–Vừa** | Nhân nhanh mẫu bảng dùng chung cho nhiều phòng/cơ quan (hợp Phase B) |
| **8** | **Nhóm điều kiện lồng nhau trong `row-rules`** | `base/v2`: `rec_rule.condition_groups[]` + `other_perm` | `row-rules` phẳng (`when[]` + `match: 'all'`) — [test-row-col.js](../../../tests/contract/tables-quyen/test-row-col.js):111 | Mở rộng schema JSON `row-rules` nhận `groups: [{ match: 'all'|'any', when: [...] }]` (tương thích ngược mảng `when[]` cũ), giữ nguyên lớp chặn đường vòng hiện có | **Vừa** | Giải quyết trường hợp *"thấy dòng của phòng mình HOẶC dòng do mình phụ trách"* |
| **9** | **Dashboard gắn ngay trong bảng** | `GET /apps/:id/dashboards` + `POST .../copy` + `block_roles` | Phân hệ `dashboard` tách rời, widget chọn từ danh mục cứng | Thêm tab *Tổng quan* cho bảng dùng lại API `/api/tables/{id}/summary` (đếm, tổng, nhóm theo cột — đã tự lọc theo quyền dòng/cột!) | **Lớn** | Tiện lợi nhưng đã có `/summary` + `dashboard` riêng; nên làm sau #1–#8 |
| **10** | **Nâng trần công thức (>12 hàm)** | `property.formula_expression` (nhận biểu thức tự do của Lark Base) | 12 hàm (`SUM/AVG/MIN/MAX/ROUND/ABS/CEIL/FLOOR/IF/AND/OR/NOT` + bí danh Việt) | Cân nhắc dùng chung/bổ sung hàm văn bản & ngày (`CONCAT`, `DATEDIF`, `TODAY`) — cẩn trọng giữ tương thích Node (`BON-DONG-CO-CONG-THUC.md`) | **Vừa–Lớn** | Chỉ thêm khi có nghiệp vụ thật cần công thức chữ/ngày |

---

## 2. Những mục **KHÔNG nên đuổi theo** (và vì sao)

| Mục của Lark `bitable` | Vì sao **bỏ qua** |
|---|---|
| **`GroupChat`** (cột nhóm chat) | Ràng buộc chặt vào sản phẩm chat riêng của Lark; không mang giá trị cho bảng dữ liệu nội bộ cơ quan nhà nước. |
| **`Barcode` / quét mã camera & `Location` GPS** | Chỉ hợp kho vận/bán lẻ; nghiệp vụ tài sản công đã có QR SVG/tem nhãn riêng ở phân hệ `assets`. |
| **Tạo 100% luật tự động hóa trong `tables`** | Ngay cả Lark `bitable` cũng **không mở API tạo luật** (`PUT /workflows/:id` chỉ bật/tắt `status`); CloneBase đã có phân hệ **`automation`** dùng chung cho cả 29 phân hệ — không nhân đôi động cơ. |
| **Mở 100% API `bitable` cho đối tác ngoài** | Ưu tiên số 1 của dự án là **T1 (đa cơ quan)** và **T2 (nhân khuôn + UX trong `/ui`)**, không phải xây hệ sinh thái marketplace bên thứ ba. |
| **Ô `Currency` đa ngoại tệ & `Rating` trang trí** | Cơ quan nhà nước chủ yếu dùng VND; có thể giữ `currency` VND hiện tại, không cần chạy theo danh sách ngoại tệ dài. |
| **Sửa xóa hàng loạt 20+ kiểu cột cùng lúc** | Phá ổn định `/api/tables/meta` và bộ kiểm đối chiếu Node↔Rust; làm theo từng mục #1 → #7 là đủ thắng ở bối cảnh cơ quan nhà nước. |

---

## 3. Ba mục chọn dựng mockup ở Việc 2

Theo đúng bảng xếp hạng giá trị / công sức ở §1:
1. **Hạng #1:** UI cấu hình **Quyền dòng (`row-rules`) & Quyền cột (`options.acl`)** — [tables-quyen-dong-cot.html](../../../mockups/tables-quyen-dong-cot.html)
2. **Hạng #2:** Thiết lập & xem trước **Liên kết hai chiều (`DuplexLink`)** — [tables-lien-ket-hai-chieu.html](../../../mockups/tables-lien-ket-hai-chieu.html)
3. **Hạng #3:** **Dạng xem Gantt** trong `TableWorkspace` — [tables-dang-xem-gantt.html](../../../mockups/tables-dang-xem-gantt.html)
