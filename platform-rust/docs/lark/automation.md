# Đặc tả thiết kế: Liên kết tự động & Bot (Lark Automation / Bot Builder)

> **Phân hệ:** `automation` (Liên kết tự động & Webhook) · **Đích triển khai:** `platform-rust` (`mod-automation`)  
> **Trạng thái đối chiếu:** Kế thừa đầy đủ các tuyến đợt 3 (`rules`, `meta`, `templates`, `sample`, `test`, `toggle`, `duplicate`, `runs`, `retry`, `secret`, bảo vệ SSRF và chặn vòng lặp chuỗi).  
> **Ranh giới bảo mật:** `automation` chỉ xử lý các sự kiện và dữ liệu non-PII (`tasks`, `requests`, `tables`, `meetings`, `chat`, `workflow`). Tuyệt đối không đưa thông tin công dân (`citizen`), hồ sơ bồi thường (`gpmb`), CCCD/tài khoản ngân hàng (`hrm`), hay bảng lương (`payroll`) vào payload điều kiện, mẫu tin nhắn hoặc webhook ra ngoài.

---

## 1. Bối cảnh & Mục tiêu nâng cấp

Trong bản Node đợt 3 (`tests/contract/tables-automation/test-automation.js`), phân hệ `automation` đã có nền tảng lõi rất chặt chẽ:
- Định nghĩa luật **"Khi – Nếu – Thì"** theo sự kiện chuẩn (`ctx.events.STANDARD`: `task.status`, `task.done`, `request.approved`, `tables.record.created`, `workflow.stage`, …).
- Hỗ trợ nhiều loại hành động: `notify`, `create_task`, `create_record` (vào `tables`), `chat` (gửi tin vào hội thoại), `webhook` (có HMAC secret và kiểm tra chống SSRF), và `workflow` (`advance` / `fail`).
- Có cơ chế kiểm tra quyền ở tài nguyên đích khi chạy, chống vòng lặp vô hạn theo chuỗi (`chain_depth`), chạy thử không ghi thật (`test`), nhân bản luật (`duplicate`), xem nhật ký chạy (`runs`) và chạy lại bước lỗi (`retry`).

**Điểm cần nâng cấp theo cảm hứng Lark Automation & Bot Builder:**
1. **Trình dựng luồng trực quan (Visual Flow Builder):** Trình bày luật thành các khối nối dọc rõ ràng: **Trigger (Sự kiện / Lịch định kỳ / Incoming Webhook)** → **Điều kiện lọc (AND/OR)** → **Chuỗi hành động nhiều bước**, có thẻ hiển thị dữ liệu đầu ra từ bước trước để kéo/chọn làm biến (`{{step1.task_id}}`).
2. **Trigger theo lịch & Sắp đến hạn (Schedule & Time-based Trigger):** Cho phép kích hoạt tự động mỗi sáng thứ Hai, cuối tháng, hoặc **"trước hạn X giờ"** trên bảng dữ liệu `tables` / công việc `tasks` (ví dụ nhắc gói thầu sắp đến hạn nghiệm thu).
3. **Hành động gửi Thẻ Bot tương tác (`chat_card`):** Ngoài tin nhắn văn bản thuần, cho phép Bot gửi thẻ cấu trúc vào kênh Chat kèm nút mở thẳng phiếu hoặc xác nhận.
4. **Giám sát Run History theo từng bước & Chế độ Dry-run trực quan:** Khi bấm *"Chạy thử"* trên giao diện, hiển thị trạng thái từng bước (`Matched`, `Skipped`, `Simulated OK`, `Permission Denied`) giúp cán bộ HCTH kiểm lỗi trước khi bật luật.

---

## 2. Điểm "Cảm hứng Lark" (Lark Automation)

| Cơ chế Lark Automation | Áp dụng cho Ban QLDA (`CloneBase`) |
|---|---|
| **No-Code Visual Flow Canvas** | Giao diện 2 vùng: danh sách luật + bộ đếm chạy bên trái (hoặc bảng tổng hợp), và **khung thiết kế luồng dọc** với nút `+ Thêm hành động` nối tiếp giữa các khối. |
| **3 nhóm Trigger chuẩn hóa** | (1) *Sự kiện hệ thống* (`request.approved`, `task.done`, `tables.record.created`, `meeting.created`…); (2) *Theo lịch định kỳ* (`cron` / nhắc trước hạn ngày); (3) *Webhook nhận từ ngoài* (có xác thực HMAC & giới hạn tần suất). |
| **Variable Picker (`{{field\|pipe}}`)** | Hộp chọn biến thông minh gắn ngay cạnh các ô nhập tiêu đề/nội dung: liệt kê sẵn trường mẫu của sự kiện đang chọn (nhờ `/api/automation/sample?event=...`), hỗ trợ bộ lọc an toàn như `\|name`, `\|date`, `\|money` (không dùng `eval` hay `regex` tùy ý). |
| **Template Gallery (Thư viện mẫu sẵn)** | Kho mẫu bật 1 chạm cho Ban QLDA: *Đề xuất được duyệt → Tạo việc trên Tasks & báo nhóm Chat*, *Gói thầu sắp đến hạn trên Bảng dữ liệu → Nhắc phòng phụ trách*, *Cuộc họp mới tạo → Gửi thẻ RSVP vào kênh phòng*. |
| **Step-level Run Inspector** | Nhật ký chạy hiển thị cây kết quả từng hành động trong 1 lần kích hoạt (bước 1 thành công, bước 2 lỗi kết nối webhook → cho phép bấm **Thử lại bước lỗi**), kèm mã theo dõi `trace_id` và `chain_depth`. |

---

## 3. Luồng nghiệp vụ chi tiết

```mermaid
flowchart TD
    TR["1. Nguồn kích hoạt (Event Bus / Cron Schedule / Incoming Webhook)"] --> GUARD["2. Bộ chặn an toàn (Enabled? Chain depth <= 5? Rate limit?)"]
    GUARD -->|Vi phạm / Đã tắt| SKIP["Bỏ qua & Ghi vết nếu vượt độ sâu"]
    GUARD -->|Hợp lệ| COND["3. Đánh giá Điều kiện (AND/OR an toàn, không regex động)"]
    COND -->|Không khớp| NOOP["Kết thúc (Không chạy hành động)"]
    COND -->|Khớp| EXEC["4. Thực thi tuần tự chuỗi hành động"]
    EXEC --> ACL["Kiểm tra quyền thực tế của chủ luật trên đích (Tables/Chat/Tasks)"]
    ACL -->|Thiếu quyền hoặc URL SSRF| FAIL["Ghi Run = Failed + Bước lỗi + Cho phép Retry"]
    ACL -->|Hợp lệ| OK["Ghi Run = Success + Phát sự kiện kế tiếp (depth + 1)"]
```

---

## 4. Trường dữ liệu đề xuất

> Kế thừa bảng gốc Node (`automation_rules`, `automation_runs`, …). Phần mở rộng cho Lark Flow Builder, Schedule Trigger và nhật ký từng bước dùng tiền tố `rs_`:

### 4.1. Mở rộng luật tự động (`rs_auto_rule_ext`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `rule_id` | `INTEGER` / `BIGINT` | `PK`, tham chiếu `automation_rules.id` | ID luật tự động |
| `trigger_kind` | `TEXT` | `NOT NULL DEFAULT 'event'` | `event` \| `schedule` \| `incoming_webhook` |
| `schedule_cron` | `TEXT` | `NULL` | Biểu thức lịch (ví dụ `0 8 * * 1` mỗi sáng thứ Hai) |
| `date_offset_json` | `TEXT` / `JSONB` | `NULL` | Cấu hình nhắc trước hạn (vd: `{ table_id, date_col_id, days_before: 3 }`) |
| `incoming_token_hash` | `TEXT` | `NULL` | Hash SHA-256 của token nhận webhook đến (không lưu plaintext) |
| `flow_layout_json` | `TEXT` / `JSONB` | `NULL` | Siêu dữ liệu hiển thị các khối trên visual canvas |
| `max_chain_depth` | `INTEGER` | `NOT NULL DEFAULT 5` | Độ sâu chuỗi tối đa chống vòng lặp |
| `last_run_at` | `TEXT` / `TIMESTAMPTZ` | `NULL` | Thời điểm chạy gần nhất |
| `last_run_status` | `TEXT` | `NULL` | `success` \| `partial` \| `failed` |

### 4.2. Chi tiết nhật ký từng bước (`rs_auto_run_steps`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `INTEGER` / `BIGINT` | `PK AUTOINCREMENT` | ID bước thực thi |
| `run_id` | `INTEGER` / `BIGINT` | `NOT NULL`, index | ID lần chạy (`automation_runs.id`) |
| `step_index` | `INTEGER` | `NOT NULL` | Thứ tự bước hành động (`0..n`) |
| `action_type` | `TEXT` | `NOT NULL` | `notify` \| `create_task` \| `create_record` \| `chat` \| `chat_card` \| `webhook` \| `workflow` |
| `status` | `TEXT` | `NOT NULL` | `success` \| `failed` \| `skipped` |
| `duration_ms` | `INTEGER` | `NOT NULL DEFAULT 0` | Thời gian xử lý (ms) |
| `output_summary_json` | `TEXT` / `JSONB` | `NULL` | ID bản ghi mới tạo hoặc mã HTTP phản hồi (đã lược bỏ dữ liệu nhạy cảm) |
| `error_message` | `TEXT` | `NULL` | Thông báo lỗi thân thiện khi thất bại |
| `executed_at` | `TEXT` / `TIMESTAMPTZ` | `NOT NULL` | Thời điểm hoàn thành bước |

---

## 5. API đề xuất

### 5.1. Tuyến kế thừa từ Node (`tests/contract/tables-automation/test-automation.js`)
- Metadata & Mẫu: `GET /api/automation/meta`, `GET /api/automation/templates`, `GET /api/automation/sample?event=`
- Quản lý luật: `GET/POST /api/automation/rules`, `GET/PUT/DELETE /api/automation/rules/:id`, `POST /api/automation/rules/:id/toggle`, `POST /api/automation/rules/:id/duplicate`, `GET /api/automation/rules/:id/secret?action=`
- Chạy thử & Nhật ký: `POST /api/automation/test`, `POST /api/automation/rules/:id/test`, `GET /api/automation/runs`, `GET /api/automation/runs/:rid`, `POST /api/automation/runs/:rid/retry`

### 5.2. Tuyến mở rộng cho Lark Automation

| Method | Đường dẫn | Quyền kiểm tra | Mục đích |
|---|---|---|---|
| `GET` | `/api/automation/rules/:id/steps` | Quyền xem luật (`automation.manage` hoặc chủ luật) | Lấy cấu hình chuỗi bước kèm schema biến đầu ra của từng bước trước để làm nguồn cho bước sau. |
| `PUT` | `/api/automation/rules/:id/schedule` | `automation.manage` | Thiết lập trigger theo lịch (`cron` hoặc nhắc trước hạn `tables`), kiểm tra múi giờ VN (`Asia/Ho_Chi_Minh`). |
| `POST` | `/api/automation/rules/:id/incoming-token/rotate` | `automation.manage` | Sinh mới hoặc xoay vòng token nhận Incoming Webhook; chỉ trả về plaintext token **1 lần duy nhất** lúc tạo. |
| `GET` | `/api/automation/runs/:rid/steps` | Quyền xem luật | Trả về chi tiết kết quả từng bước (`rs_auto_run_steps`) phục vụ giao diện Step Inspector. |
| `POST` | `/api/automation/templates/:tid/instantiate` | `automation.manage` | Tạo nhanh luật nháp từ Thư viện mẫu Lark Automation đã chọn. |

---

## 6. Ràng buộc bảo mật & Lưu ý triển khai Rust

1. **Chặn SSRF & URL nguy hiểm cho Webhook đi:** Kiểm tra nghiêm ngặt scheme (`https://` trong môi trường sản xuất; chặn `ftp://`, `file://`, thông tin `user:pass@` trong URL, dải IP nội bộ/metadata cloud `169.254.169.254`, `127.0.0.0/8` trừ khi whitelist cấu hình dev nội bộ).
2. **Kiểm tra quyền tài nguyên đích tại thời điểm chạy:** Nếu người tạo luật bị thu hồi quyền trên Bảng dữ liệu hoặc Hội thoại Chat đích, bước hành động **phải bị chặn (`failed`)** — không chạy bằng đặc quyền hệ thống.
3. **Không lưu/xuất PII & Secret:** Webhook secret hoặc incoming token lưu dạng mã hóa/hash tại lõi; không trả secret trong danh sách `GET /api/automation/rules`, chỉ trả thông qua route chuyên biệt `secret` có kiểm quyền chủ luật. Không cho phép luật tự động đăng ký lắng nghe các sự kiện PII nhạy cảm (`citizen`, `gpmb`, `hrm`, `payroll`).
4. **Chống DoS & Vòng lặp:** Giới hạn `max_chain_depth` (mặc định 5), chặn toán tử `regex` tùy ý từ phía người dùng để tránh ReDoS (như contract test đã khóa).
