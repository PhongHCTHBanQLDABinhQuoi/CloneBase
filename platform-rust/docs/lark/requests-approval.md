# Đặc tả nâng cấp: Đề xuất & Phê duyệt (Lark Approval)

> **Phân hệ:** `requests` (Đề xuất – Phê duyệt) · **Đích triển khai:** `platform-rust` (`mod-requests`)  
> **Trạng thái đối chiếu:** Dựa trên bản Node đợt 3 (`55` tuyến `/api/requests/*`) và kế hoạch chuyển tiếp SQLite chung (`rs_` cho bảng mở rộng mới).  
> **Ranh giới bảo mật:** Tài liệu chỉ mô tả nghiệp vụ non-PII và hợp đồng dữ liệu/API. Toàn bộ logic xác thực, `rbac`, `entity-registry`, kiểm tra chữ ký phiên và mã hóa at-rest do lõi `platform-core` đảm nhiệm.

---

## 1. Bối cảnh & Mục tiêu nâng cấp

Bản Node đợt 3 đã xây dựng được nền tảng rất tốt cho `requests`: loại đề xuất có biểu mẫu động (gồm trường bảng `table`, công thức `formula`, tiền bằng chữ, trường dành riêng cho người duyệt `approver_step`), điều kiện `AND/OR` cho bước duyệt và người theo dõi, `flow-preview`, `bulk-approve`, `replace-approver`, tạo công việc từ đề xuất và liên kết trình ký `esign`.

Tuy nhiên, trải nghiệm phê duyệt hiện còn phân tán giữa nhiều màn hình và thiếu một số cơ chế vận hành nhanh đặc trưng của **Lark Approval**:
1. Người duyệt đi công tác hoặc họp bên ngoài không thấy rõ mình đang duyệt **thay mặt ai** (hoặc ai đang duyệt thay mình) ngay trên danh sách và dòng thời gian.
2. Người liên quan (CC / Đồng-kính) chưa tách rạch ròi theo **thời điểm nhận** (ngay khi tạo, khi đến bước, hay chỉ khi duyệt xong) và chưa gắn liền với thẻ thông báo tương tác.
3. Luồng duyệt mới dừng ở chuỗi tuần tự có điều kiện; chưa hỗ trợ **nhánh song song (All-sign / Any-sign)**, **tự bỏ qua bước trùng người duyệt**, và **chèn bước / xin ý kiến (Add Approver / Consult)** ngay giữa luồng.
4. Nhắc hạn SLA mới ở mức ghi nhận giờ; cần **đồng hồ đếm theo ngày làm việc** (tính ngày lễ nửa ngày, ngày làm bù), cảnh báo 2 mức (sắp hạn / quá hạn), tự leo thang và **duyệt nhanh một chạm ngay trong thông báo hoặc thẻ Chat**.
5. Trạng thái **ký điện tử nội bộ (`esign`)** cần hiện trực tiếp trong từng bước của luồng duyệt và tự động khóa tệp trình ký.

---

## 2. Điểm "Cảm hứng Lark" (Lark Approval)

| Cơ chế Lark Approval | Cách áp dụng cho Ban QLDA (`CloneBase`) |
|---|---|
| **Unified Approval Inbox** | Gom 4 góc nhìn rõ ràng: *Cần tôi duyệt* (gồm cả phiếu được ủy quyền thay mặt), *Tôi đã gửi*, *CC / Đồng-kính gửi tôi*, *Tôi đã xử lý* — kèm bộ lọc khẩn/quá hạn SLA và nhóm loại đề xuất. |
| **Delegation (Ủy quyền minh bạch)** | Tích hợp dịch vụ ủy quyền (`delegation` scope `requests`): hiển thị huy hiệu **"Thay mặt [Tên người ủy quyền]"** trên thẻ phiếu và dòng lịch sử; chặn ủy quyền bắc cầu (`A -> B -> C`); người ủy quyền vẫn xem được nhưng thao tác ghi nhận rõ `actor_id` và `principal_id`. |
| **CC / Đồng-kính theo ngữ cảnh** | Hỗ trợ 3 loại CC: **CC tĩnh** theo mẫu, **CC động theo điều kiện** biểu mẫu (ví dụ tổng dự toán > 5 triệu gửi KH-TC), và **CC theo mốc** (khi tạo / khi bước X hoàn tất / khi đã duyệt cuối). Người nhận CC có quyền xem & bình luận trao đổi, không thể bấm Duyệt/Từ chối. |
| **Dynamic Conditional & Parallel Branching** | Trình dựng luồng trực quan dạng cây/nút dọc: nút **Điều kiện (If / Else If / Else)** dùng nhóm `AND/OR` và biểu thức; nút **Duyệt song song** hỗ trợ `ALL` (đồng thuận mọi người) hoặc `ANY` (chỉ cần 1 người duyệt); tùy chọn **tự bỏ qua người duyệt trùng lặp** (nếu đã duyệt bước trước hoặc chính là người tạo). |
| **Actionable Notification & Interactive Card** | Thông báo cần xử lý (`action: true`) và thẻ gửi vào Chat hiển thị tóm tắt 3–5 trường trọng tâm (số tiền, lý do, người trình, hạn SLA) kèm nút **Duyệt nhanh** / **Từ chối** / **Xem chi tiết**. Từ chối hoặc Trả lại bắt buộc mở hộp nhập lý do ngắn. |
| **Inline E-Sign Step** | Cho phép cấu hình một bước trong luồng là **"Trình ký điện tử"**: tự động đẩy tệp đính kèm sang `esignService`, khóa xóa tệp (`isFileLocked`), hiển thị tiến độ ký nháy / ký chính và mã QR xác minh ngay trong timeline của đề xuất. |

---

## 3. Luồng nghiệp vụ chi tiết

### 3.1. Vòng đời trạng thái của một Đề xuất

```mermaid
flowchart TD
    D["Nháp (draft)"] -->|Gửi trình| P["Chờ duyệt (pending)"]
    P -->|Chạy trình giải điều kiện & sinh bước| RUN["Đang xử lý (in_progress)"]
    RUN -->|Bước hiện tại = Duyệt| CHK{"Còn bước kế tiếp?"}
    CHK -->|Có & thỏa điều kiện| RUN
    CHK -->|Có bước Ký điện tử| ES["Chờ ký điện tử (signing)"]
    ES -->|Hoàn tất ký số nội bộ| CHK
    CHK -->|Không còn bước| APP["Đã duyệt (approved)"]
    RUN -->|Trả lại bổ sung| RET["Trả lại (returned)"]
    RET -->|Người tạo sửa & gửi lại| RUN
    RUN -->|Từ chối| REJ["Từ chối (rejected)"]
    P -->|Người tạo thu hồi khi chưa ai duyệt| CAN["Đã hủy (cancelled)"]
    APP -->|Hủy hiệu lực có lý do| VOID["Vô hiệu hóa (voided)"]
```

### 3.2. Quy tắc vận hành các điểm mới
1. **Xem trước luồng động (`flow-preview`)**: Khi người tạo nhập biểu mẫu (hoặc sửa số liệu bảng/tiền), giao diện gọi xem trước để hiển thị ngay các nhánh sẽ đi qua, bước nào sẽ bị bỏ qua do không đạt điều kiện hoặc trùng người duyệt, và danh sách CC dự kiến.
2. **Xử lý bước song song (`ALL` / `ANY`)**:
   - Với `ALL`: tất cả người duyệt trong nhánh đều phải bấm Duyệt thì mới mở khóa bước tiếp theo; nếu bất kỳ ai Từ chối hoặc Trả lại, nhánh dừng ngay lập tức.
   - Với `ANY`: người đầu tiên bấm Duyệt (hoặc người được ủy quyền hợp lệ của họ) hoàn tất bước, các tác vụ chờ của người còn lại trong cùng nhánh chuyển sang trạng thái `skipped_by_any`.
3. **Chèn người duyệt / Xin ý kiến giữa luồng**:
   - **Chèn trước (`add_before`)**: tạm dừng bước hiện tại, chuyển sang người được chèn duyệt trước rồi quay lại người duyệt hiện tại.
   - **Chèn sau (`add_after`)**: người duyệt hiện tại đồng ý xong sẽ qua người được chèn rồi mới đi tiếp bước gốc.
   - **Xin ý kiến (`consult`)**: gửi yêu cầu cho ý kiến ngoài luồng; người được hỏi chỉ gửi bình luận đánh dấu "Đã góp ý", không thay đổi quyền quyết định của bước chính.
4. **Đếm SLA theo lịch làm việc cơ quan**:
   - Chỉ cộng thời gian trong khung giờ hành chính dựa trên `calendar` (bỏ qua thứ 7, CN, ngày lễ toàn phần; tính hệ số `0.5` cho ngày lễ nửa ngày và tính đủ cho ngày làm bù).
   - Mốc `75%` SLA: phát thông báo nhắc lần 1 ("Sắp đến hạn duyệt").
   - Mốc `100%` SLA: đánh dấu `sla_breached = 1`, phát thông báo quá hạn; nếu loại đề xuất cấu hình `escalate_after_hours`, hệ thống gửi cảnh báo lên cấp quản lý kế tiếp hoặc người theo dõi SLA (không tự ý duyệt thay).
5. **Tạo việc & Ký điện tử sau duyệt**:
   - Khi đạt `approved`: tự động phát sự kiện `request.approved` cho `automation`, kích hoạt tạo công việc giao phòng/cá nhân (nếu loại đề xuất cấu hình) hoặc đóng gói mẫu in Word (`.docx`) / mở khóa liên kết tệp đã ký QR.

---

## 4. Trường dữ liệu đề xuất

> **Quy ước giai đoạn chuyển tiếp SQLite chung:** Các bảng gốc của Node (`request_types`, `requests`, `request_steps`, …) giữ nguyên lược đồ để đảm bảo tương thích ngược 100% với Node. Mọi phần mở rộng mới phục vụ cơ chế Lark Approval đặt trong các bảng tiền tố `rs_` (chỉ Rust đọc/ghi cho đến mốc cắt sang PostgreSQL).

### 4.1. Cấu hình mở rộng loại đề xuất (`rs_req_type_ext`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `type_id` | `INTEGER` / `BIGINT` | `PK`, tham chiếu `request_types.id` | ID loại đề xuất |
| `flow_mode` | `TEXT` | `NOT NULL DEFAULT 'linear'` | `linear` (cũ) \| `tree` (rẽ nhánh & song song) |
| `flow_tree_json` | `TEXT` / `JSONB` | `NULL` | Cây luồng điều kiện/song song chuẩn hóa |
| `auto_skip_creator` | `INTEGER` / `BOOLEAN` | `NOT NULL DEFAULT 0` | Tự bỏ qua bước nếu người duyệt trùng người tạo |
| `auto_skip_duplicate` | `INTEGER` / `BOOLEAN` | `NOT NULL DEFAULT 1` | Tự bỏ qua nếu người duyệt đã duyệt ở bước trước |
| `allow_add_approver` | `INTEGER` / `BOOLEAN` | `NOT NULL DEFAULT 1` | Cho phép người duyệt chèn bước / xin ý kiến |
| `allow_quick_action` | `INTEGER` / `BOOLEAN` | `NOT NULL DEFAULT 1` | Cho phép duyệt nhanh từ thẻ thông báo / Chat |
| `cc_rules_json` | `TEXT` / `JSONB` | `NULL` | Danh sách rule CC tĩnh + động (`trigger`: `on_submit` \| `on_step` \| `on_approve`) |
| `esign_config_json` | `TEXT` / `JSONB` | `NULL` | Cấu hình tự đẩy `esign` tại bước hoặc sau duyệt (`mode`, `file_field_key`) |
| `sla_warn_pct` | `INTEGER` | `NOT NULL DEFAULT 75` | Ngưỡng % SLA phát nhắc nhở lần đầu |
| `updated_at` | `TEXT` / `TIMESTAMPTZ` | `NOT NULL` | Thời điểm cập nhật cấu hình |

### 4.2. Thực thi nhánh & bước mở rộng (`rs_req_step_exec`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `INTEGER` / `BIGINT` | `PK AUTOINCREMENT` | ID bản ghi thực thi |
| `request_id` | `INTEGER` / `BIGINT` | `NOT NULL`, index | ID đề xuất (`requests.id`) |
| `step_key` | `TEXT` | `NOT NULL` | Mã nút bước trong luồng |
| `parent_branch_key` | `TEXT` | `NULL` | Nhóm nhánh song song (nếu thuộc khối `parallel`) |
| `join_mode` | `TEXT` | `NOT NULL DEFAULT 'sequential'` | `sequential` \| `parallel_all` \| `parallel_any` |
| `step_kind` | `TEXT` | `NOT NULL DEFAULT 'approve'` | `approve` \| `esign` \| `consult` \| `add_before` \| `add_after` |
| `assigned_user_id` | `INTEGER` / `BIGINT` | `NOT NULL` | Người duyệt gốc được gán |
| `delegated_to_id` | `INTEGER` / `BIGINT` | `NULL` | Người đang nhận ủy quyền hợp lệ tại thời điểm mở bước |
| `acted_by_id` | `INTEGER` / `BIGINT` | `NULL` | Người thực tế bấm thao tác |
| `acted_as_delegate` | `INTEGER` / `BOOLEAN` | `NOT NULL DEFAULT 0` | `1` nếu duyệt thay mặt |
| `approver_fields_json` | `TEXT` / `JSONB` | `NULL` | Giá trị trường chỉ định riêng cho người duyệt ở bước này |
| `esign_doc_id` | `INTEGER` / `BIGINT` | `NULL` | ID hồ sơ trình ký liên kết trong module `esign` |
| `status` | `TEXT` | `NOT NULL` | `waiting` \| `active` \| `approved` \| `rejected` \| `returned` \| `skipped_cond` \| `skipped_dup` \| `skipped_by_any` |
| `due_at` | `TEXT` / `TIMESTAMPTZ` | `NULL` | Hạn SLA tính theo lịch làm việc |
| `warned_at` | `TEXT` / `TIMESTAMPTZ` | `NULL` | Thời điểm đã gửi cảnh báo sắp hạn |
| `breached_at` | `TEXT` / `TIMESTAMPTZ` | `NULL` | Thời điểm ghi nhận quá hạn SLA |
| `acted_at` | `TEXT` / `TIMESTAMPTZ` | `NULL` | Thời điểm hoàn tất bước |

### 4.3. Đồng-kính CC thực tế (`rs_req_cc_recipients`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `INTEGER` / `BIGINT` | `PK AUTOINCREMENT` | ID bản ghi CC |
| `request_id` | `INTEGER` / `BIGINT` | `NOT NULL`, index | ID đề xuất |
| `user_id` | `INTEGER` / `BIGINT` | `NOT NULL` | Người nhận CC |
| `source_kind` | `TEXT` | `NOT NULL` | `static` \| `conditional` \| `manual` \| `step_cc` |
| `trigger_stage` | `TEXT` | `NOT NULL` | `on_submit` \| `on_step` \| `on_approve` |
| `notified_at` | `TEXT` / `TIMESTAMPTZ` | `NULL` | Thời điểm đã phát thông báo CC |
| `seen_at` | `TEXT` / `TIMESTAMPTZ` | `NULL` | Thời điểm người nhận CC đã mở xem |

### 4.4. Nhật ký nhắc hạn & Thẻ duyệt nhanh (`rs_req_sla_events`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `INTEGER` / `BIGINT` | `PK AUTOINCREMENT` | ID sự kiện |
| `request_id` | `INTEGER` / `BIGINT` | `NOT NULL` | ID đề xuất |
| `step_exec_id` | `INTEGER` / `BIGINT` | `NOT NULL` | ID bước thực thi |
| `event_type` | `TEXT` | `NOT NULL` | `warn_75` \| `breach_100` \| `manual_nudge` \| `escalate` |
| `recipient_ids_json` | `TEXT` / `JSONB` | `NOT NULL` | Danh sách ID người nhận (gồm cả người được ủy quyền) |
| `card_ref_id` | `TEXT` | `NULL` | Tham chiếu thẻ tương tác gửi sang Chat/Thông báo |
| `created_at` | `TEXT` / `TIMESTAMPTZ` | `NOT NULL` | Thời điểm phát sự kiện |

---

## 5. API đề xuất

### 5.1. Tuyến kế thừa từ bản Node (bắt buộc đủ 100% trước khi bật `PORTED_MODULES=requests`)

Các tuyến đã đối chiếu trong `01-BAN-GIAO-TU-NODE-DOT3.md` và `tests/contract/requests-workflow/api-test.mjs` phải giữ nguyên đường dẫn và hợp đồng đầu ra:
- `GET /api/requests/meta`, `GET /api/requests/types`, `GET /api/requests/types/:tid`, `POST /api/requests/types`, `PUT /api/requests/types/:tid`, `DELETE /api/requests/types/:tid`, `POST /api/requests/types/load-base`
- `GET /api/requests`, `POST /api/requests`, `GET /api/requests/:id`, `PUT /api/requests/:id`, `DELETE /api/requests/:id`
- `POST /api/requests/flow-preview`, `POST /api/requests/bulk-approve`, `POST /api/requests/replace-approver`
- `GET /api/requests/labels`, `POST /api/requests/labels`, `GET /api/requests/report`, `GET /api/requests/export-group`
- `GET /api/requests/link-search`, `GET /api/requests/table-options`, `POST /api/requests/table-parse`

> **Lưu ý routing Axum:** Toàn bộ route tĩnh (`/meta`, `/types`, `/flow-preview`, `/bulk-approve`, `/replace-approver`, `/labels`, `/report`, `/export-group`, `/link-search`, `/table-options`, `/table-parse`) phải khai báo **trước** `/{id}` và `PUT`/`DELETE` trên `/{id}` và `/types/{tid}` phải đầy đủ để không phát sinh lỗi nuốt nhầm hoặc `405`.

### 5.2. Tuyến mở rộng cho Lark Approval

| Method | Đường dẫn | Quyền kiểm tra | Mục đích |
|---|---|---|---|
| `GET` | `/api/requests/inbox` | Đăng nhập + phạm vi người dùng (`approver` / `delegate` / `cc` / `mine`) | Lấy hộp thư phê duyệt hợp nhất theo tab (`to_approve`, `created_by_me`, `cc_to_me`, `processed`), trả kèm cờ `acted_as_delegate`, `principal_name`, `sla_state`. |
| `POST` | `/api/requests/:id/quick-action` | Đăng nhập + `X-Requested-With: qtdh` + kiểm người duyệt/ủy quyền bước hiện tại | Duyệt / Từ chối / Trả lại nhanh từ thẻ thông báo hoặc thẻ Chat (bắt buộc `comment` khi `action` là `reject` hoặc `return`, kiểm tra bắt buộc điền `approver_fields` nếu bước có trường bắt buộc). |
| `POST` | `/api/requests/:id/steps/:stepId/add-approver` | Người duyệt bước hiện tại (hoặc người được ủy quyền hợp lệ) + loại đề xuất bật `allow_add_approver` | Chèn người duyệt (`add_before` / `add_after`) hoặc gửi xin ý kiến (`consult`) cho 1 hoặc nhiều người. |
| `POST` | `/api/requests/:id/nudge` | Người tạo hoặc người theo dõi đang xem phiếu ở trạng thái `in_progress` | Gửi nhắc duyệt thủ công tới người duyệt hiện tại (và người nhận ủy quyền), giới hạn tần suất tối đa 1 lần / 4 giờ mỗi bước. |
| `POST` | `/api/requests/:id/cc` | Người tạo, người duyệt, hoặc vai trò có quyền thêm CC theo cấu hình loại đề xuất | Thêm người nhận CC/đồng-kính phát sinh ngay trên phiếu đang chạy và phát thông báo. |
| `POST` | `/api/requests/:id/esign/trigger` | Người duyệt bước `esign` hoặc người tạo khi bước chuyển sang trình ký | Khởi tạo hồ sơ ký điện tử qua `esignService`, khóa xóa tệp nguồn và gắn `esign_doc_id` vào bước. |
| `GET` | `/api/requests/:id/timeline` | Quyền xem phiếu (tạo / duyệt / ủy quyền / CC / theo dõi / `requests.view_all`) | Trả chuỗi sự kiện hợp nhất gồm bước duyệt, ủy quyền thay mặt, CC, bình luận, nhắc hạn SLA và tiến độ `esign`. |
| `PUT` | `/api/requests/types/:tid/lark-flow` | Quản trị loại đề xuất (`requests.manage_types`) | Lưu cấu hình cây điều kiện/song song (`flow_tree_json`), quy tắc CC theo mốc, tự bỏ qua trùng lặp và cấu hình `esign`. |
| `GET` | `/api/requests/delegation-summary` | Đăng nhập | Trả danh sách các ủy quyền đang hiệu lực liên quan đến user (ai đang ủy quyền cho tôi, tôi đang ủy quyền cho ai) ở scope `requests` để hiển thị banner trên UI. |

---

## 6. Ràng buộc bảo mật & Lưu ý triển khai Rust

1. **Không tự động nâng quyền quản trị (Anti-Admin-Bypass):** Quản trị hệ thống không mặc định được xem hoặc thao tác thay các đề xuất nhạy cảm nếu không nằm trong quyền `requests.view_all` hoặc luồng duyệt; tệp đã chuyển sang `esign` bị khóa xóa tuyệt đối kể cả với admin (`isFileLocked`).
2. **Kiểm tra ủy quyền tại Backend:** Mọi endpoint hành động (`approve`, `reject`, `return`, `quick-action`, `add-approver`) đều phải gọi dịch vụ `delegation` ở tầng Rust (`can_act_for(actor_id, assigned_user_id, "requests")`) và ghi nhật ký `ctx.audit.log` kèm cả `actor_id` và `principal_id`.
3. **Chống lạm dụng Duyệt nhanh (`quick-action`):** Không dùng link GET không cần xác thực để duyệt; mọi hành động duyệt nhanh vẫn đi qua phiên đăng nhập hiện hành (`qtdh_sid` + header `X-Requested-With: qtdh`) và kiểm tra lại xem bước còn đang `active` hay không (tránh double-submit bằng giao dịch SQLite `UPDATE ... WHERE status = 'active'`).
4. **Hạn chế rò rỉ dữ liệu trong thông báo/Chat card:** Tiêu đề thẻ chỉ hiển thị mã phiếu, tên loại đề xuất, tên người trình và tóm tắt chi phí/thời gian theo các trường được đánh dấu `show_in_card = true`; tuyệt đối không đưa trường chứa thông tin cá nhân nhạy cảm (nếu loại đề xuất liên quan nhân sự) vào nội dung email hoặc thẻ Chat công khai.
