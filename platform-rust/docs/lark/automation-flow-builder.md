# Đặc tả: Trình dựng luồng tự động hóa (Flow Builder)

> **Nhánh thiết kế:** `design/antigravity-process`
> **Phạm vi:** Tài liệu đặc tả giao diện và đối chiếu năng lực máy chủ cho 3 màn hình mới của phân hệ **Tự động hóa** (`platform-rust/mockups/automation-builder.html`, `automation-runs.html`, `automation-steps.html`). Đợt này **không sửa mã nguồn**.
> **Chuẩn giao diện:** `platform-rust/DESIGN.md`, `platform-rust/mockups/00-design-system.html`.
> **Tham chiếu nền:** `docs/07-KHAO-SAT-BO-SUNG-5-UNG-DUNG.md`, `platform-rust/docs/lark/automation.md`.
> **Ranh giới dữ liệu:** Chỉ sử dụng dữ liệu giả lập không chứa thông tin cá nhân thật (`Nguyễn Văn A`, `Trần Thị B`, `Phòng Kỹ thuật`, `Phòng Hành chính – Tổng hợp`); không mô tả nội dung các phân hệ hạn chế.

---

## 1. Bối cảnh & Mục tiêu

Phân hệ **Tự động hóa** hiện tại (`platform-rust/web/src/views/automation/`) vận hành theo mô hình **biểu mẫu tuyến tính**: người quản trị chọn một sự kiện, khai báo mảng điều kiện và danh sách hành động nối tiếp trong `RuleEditor.vue`, xem lịch sử trong một danh sách phẳng (`RunsList.vue`) và mở ngăn bên (`RunDrawer.vue`) để coi từng bước của **một** lượt chạy.

Theo khảo sát tại `docs/07-KHAO-SAT-BO-SUNG-5-UNG-DUNG.md`, cách làm này đáp ứng tốt các luật đơn giản nhưng thiếu ba năng lực chính mà người quản trị cần khi số lượng luồng tăng lên:

1. **Dựng luồng trực quan dạng đồ thị khối** để dễ đọc, kéo nối nhánh điều kiện – hành động và kiểm tra nhanh toàn bộ quy trình.
2. **Tách riêng màn theo dõi lượt chạy theo 3 nhóm** (**Đang chạy** · **Thất bại** · **Đang có hiệu lực**) để phát hiện và xử lý lỗi hằng ngày mà không lẫn với các lượt thành công.
3. **Nhật ký phẳng theo từng bước xuyên suốt các luồng và lượt chạy**, cho phép xem **dữ liệu vào / ra** dạng JSON (đã ẩn trường nhạy cảm) để gỡ lỗi chính xác bước bị vướng.

### Nguyên tắc thiết kế

- **100% nhãn hiển thị bằng tiếng Việt** theo `platform-rust/DESIGN.md`; không chép bố cục, màu sắc, biểu tượng hay tên cổng tiếng Anh của hệ thống tham khảo.
- Không dùng gradient, không dùng emoji làm biểu tượng (chỉ SVG nét đơn), hỗ trợ chế độ Sáng/Tối (`[data-theme="dark"]`), đầy đủ `<label>` hiển thị cho mọi ô nhập, phản hồi tốt ở các độ rộng `375 / 768 / 1024 / 1440`.
- Bám sát các sự kiện và hành động **có thật** trên máy chủ Rust (`platform-rust/crates/platform-web/src/automation.rs`); không tự nghĩ thêm khối kích hoạt chưa được giao.

---

## 2. Ba màn hình thiết kế

| Màn hình | Tệp bản vẽ | Mục đích chính |
|---|---|---|
| **Trình dựng luồng** | [automation-builder.html](file:///D:/code%20banqlda/CloneBase-ag/platform-rust/mockups/automation-builder.html) | Canvas lưới chấm có phóng to/thu nhỏ/vừa màn hình, kéo thả khối từ bảng bên trái, nối dây `Cổng ra` → `Cổng vào`, thanh thuộc tính bên phải, công tắc bật/tắt luồng, nút **Lưu lại**, **Chạy thử** và trạng thái rỗng. |
| **Theo dõi luồng** | [automation-runs.html](file:///D:/code%20banqlda/CloneBase-ag/platform-rust/mockups/automation-runs.html) | 3 thẻ KPI và 3 thẻ chuyển nhóm (**Đang chạy** · **Thất bại** mặc định · **Đang có hiệu lực**), lọc theo Luồng/Trạng thái/Từ ngày/Đến ngày/Tìm kiếm, ngăn chi tiết lượt chạy, nút **Chạy lại** và liên kết sang từng bước. |
| **Theo dõi từng bước** | [automation-steps.html](file:///D:/code%20banqlda/CloneBase-ag/platform-rust/mockups/automation-steps.html) | Bảng phẳng mọi bước xuyên suốt luồng và lượt chạy; hỗ trợ đọc `?run={id}` để lọc nhanh từ màn Theo dõi luồng; bấm một dòng mở ngăn chi tiết hiển thị **Dữ liệu vào / ra** JSON đã ẩn trường nhạy cảm, nút **Sao chép** và **Chạy lại bước**. |

### 2.1. Danh mục 12 sự kiện kích hoạt trong bản vẽ

Bản vẽ `automation-builder.html` sử dụng **đúng 12 sự kiện** theo yêu cầu cộng khối **Webhook đến** (`Service đầu vào`):

| STT | Mã sự kiện | Nhãn tiếng Việt | Có trong `EVENTS` Rust (`automation.rs`)? |
|---|---|---|---|
| 1 | `request.created` | Đề xuất được gửi | Có (dòng 54) |
| 2 | `request.approved` | Đề xuất được duyệt | Có (dòng 55) |
| 3 | `request.rejected` | Đề xuất bị từ chối | Có (dòng 56) |
| 4 | `workflow.created` | Phiếu quy trình được tạo | Có (dòng 58) |
| 5 | `workflow.done` | Phiếu quy trình hoàn thành | Có (dòng 60) |
| 6 | `workflow.failed` | Phiếu quy trình thất bại | Có (dòng 61) |
| 7 | `task.created` | Công việc được giao | Có (dòng 51) |
| 8 | `task.done` | Công việc hoàn thành | Có (dòng 53) |
| 9 | `esign.completed` | Hồ sơ ký số hoàn tất | Có (dòng 64) |
| 10 | `meeting.created` | Cuộc họp được tạo | Có (dòng 66) |
| 11 | `timeoff.approved` | Đơn nghỉ phép được duyệt | Có (dòng 65) |
| 12 | `automation.failed` | Luồng tự động chạy lỗi | **Chưa có** trong `EVENTS` — xem mục 6 |
| — | `hook.incoming` | Webhook đến (`Service đầu vào`) | Đã có tuyến tại `automation.rs` dòng 1609–1610 (`hooks.rs`) |

### 2.2. Khối điều kiện và 6 hành động có thật (`automation.rs` dòng 106–113)

| Loại khối | Mã backend | Nhãn tiếng Việt | Ghi chú hỗ trợ trên Rust |
|---|---|---|---|
| Điều kiện | `condition` | Kiểm tra điều kiện | Toán tử `OPS` (`automation.rs` dòng 104) |
| Hành động | `create_task` | Tạo công việc | Hỗ trợ trực tiếp (dòng 751) |
| Hành động | `notify` | Gửi thông báo trong hệ thống | Hỗ trợ trực tiếp (dòng 751) |
| Hành động | `workflow` | Chuyển bước, đánh dấu thất bại phiếu quy trình | **Chặn ở bản Rust** (`unsupported()` dòng 755) |
| Hành động | `create_record` | Tạo bản ghi bảng dữ liệu | Hỗ trợ trực tiếp (dòng 751) |
| Hành động | `chat` | Gửi tin vào kênh Tin nhắn | Hỗ trợ trực tiếp (dòng 751) |
| Hành động | `webhook` | Gọi webhook ngoài (ký HMAC-SHA256) | Chỉ `http://`; **chặn `https://`** ở bản Rust vì `reqwest` chưa bật TLS (dòng 752–754) |

---

## 3. Mô hình dữ liệu đề xuất

### 3.1. Lưu bố cục đồ thị luồng

Hiện tại bảng `auto_rules` (`automation.rs` dòng 1439, 1466) chỉ lưu `{ event, schedule, conditions, actions }` dạng phẳng. Đề xuất bổ sung một cột JSON (hoặc bảng phụ `rs_auto_rule_layout` để tránh ảnh hưởng lược đồ lõi):

```json
{
  "version": 1,
  "viewport": { "x": 0, "y": 0, "zoom": 1.0 },
  "nodes": [
    {
      "id": "n1",
      "kind": "trigger",
      "key": "request.approved",
      "label": "Đề xuất được duyệt",
      "x": 120,
      "y": 140,
      "config": {}
    }
  ],
  "edges": [
    { "id": "e1", "from": "n1", "to": "n2", "branch": "default" }
  ]
}
```

- Khi lưu, máy chủ **vẫn đồng bộ** mảng `event`, `conditions`, `actions` chuẩn hóa để bộ thực thi hiện có tiếp tục hoạt động tương thích ngược.
- Tọa độ `x, y` và `viewport` chỉ phục vụ hiển thị; không ảnh hưởng quyền chạy hay logic đánh giá điều kiện.

### 3.2. Bảng bước thực thi phẳng (`auto_run_steps`)

Hiện tại kết quả từng bước chỉ nằm trong mảng JSON `auto_runs.results` (`automation.rs` dòng 941). Đề xuất thêm bảng `auto_run_steps` để lọc, phân trang và tra cứu **Dữ liệu vào / ra** xuyên suốt các luồng:

| Cột | Kiểu đề xuất | Mô tả |
|---|---|---|
| `id` | INTEGER PK | Mã bước tự tăng |
| `run_id` | INTEGER NOT NULL | Tham chiếu `auto_runs.id` |
| `rule_id` | INTEGER NOT NULL | Tham chiếu `auto_rules.id` (phi chuẩn hóa để lọc nhanh) |
| `step_index` | INTEGER NOT NULL | Thứ tự bước trong lượt chạy (`0, 1, 2...`) |
| `step_name` | TEXT NOT NULL | Tên bước tiếng Việt tại thời điểm chạy |
| `step_type` | TEXT NOT NULL | `condition`, `create_task`, `notify`, `chat`, `create_record`, `webhook`, `workflow` |
| `status` | TEXT NOT NULL | `running`, `success`, `partial`, `failed`, `skipped` |
| `duration_ms` | INTEGER | Thời lượng thực thi (ms) |
| `actor_summary` | TEXT | Chuỗi hiển thị ngắn (người gửi/nhận hoặc đơn vị, không ghi dữ liệu mật) |
| `ref_object` | TEXT | Đối tượng liên quan (ví dụ `DX-2026-0142`) |
| `error_message` | TEXT | Thông báo lỗi thân thiện khi `failed`/`partial` |
| `input_json` | TEXT | Bản chụp **đã lọc khóa nhạy cảm** (`is_sensitive()`) |
| `output_json` | TEXT | Kết quả trả về **đã lọc khóa nhạy cảm** |
| `started_at` | TEXT NOT NULL | Thời điểm bắt đầu |
| `finished_at` | TEXT | Thời điểm kết thúc |

**Chỉ mục đề xuất:**
- `(started_at DESC, id DESC)` phục vụ phân trang mặc định.
- `(rule_id, status, started_at DESC)` phục vụ lọc theo luồng và trạng thái lỗi.
- `(run_id, step_index)` phục vụ hiển thị chi tiết lượt chạy cha.

---

## 4. Hợp đồng API

### 4.1. Tuyến API hiện có (`automation.rs` dòng 1592–1611)

| Phương thức | Đường dẫn | Vai trò hiện tại |
|---|---|---|
| `GET` | `/api/automation/meta` | Trả `events`, `ops`, `actions`, `max_depth`, `listen_mode` (dòng 1320–1325) |
| `GET` | `/api/automation/schedule-meta` | Danh mục sự kiện theo lịch (`schedule.rs`) |
| `GET` | `/api/automation/templates`, `/templates-more` | Kho mẫu luật |
| `GET` | `/api/automation/sample` | Dữ liệu mẫu theo sự kiện |
| `POST` | `/api/automation/test` | Chạy thử luật chưa lưu |
| `GET/POST` | `/api/automation/rules` | Liệt kê / tạo luật |
| `GET/PUT/DELETE` | `/api/automation/rules/{id}` | Xem / sửa / xóa mềm luật |
| `POST` | `/api/automation/rules/{id}/toggle` | Bật/tắt luật |
| `POST` | `/api/automation/rules/{id}/duplicate` | Nhân bản luật |
| `GET` | `/api/automation/rules/{id}/secret` | Lấy bí mật webhook (có ghi nhật ký kiểm toán, dòng 1517) |
| `POST` | `/api/automation/rules/{id}/test` | Chạy thử luật đã lưu |
| `GET` | `/api/automation/runs` | Lọc lượt chạy theo `rule_id`, `status`, `event`, `from`, `to`; trả `counts` theo `status` (dòng 1543–1563) |
| `GET` | `/api/automation/runs/{runId}` | Chi tiết một lượt chạy kèm `retries` |
| `POST` | `/api/automation/runs/{runId}/retry` | Chạy lại bước lỗi |
| `POST` | `/api/automation/rules/{id}/hook` | Tạo token webhook đến (chỉ hiển thị một lần, `hooks.rs` dòng 24) |
| `POST` | `/api/public/automation/hooks/{id}` | Điểm nhận webhook công khai xác thực `x-hook-token` (`hooks.rs` dòng 32–50) |

### 4.2. Tuyến API đề xuất bổ sung

| Phương thức | Đường dẫn | Mục đích |
|---|---|---|
| `GET/PUT` | `/api/automation/rules/{id}/layout` | Đọc và lưu `flow_layout_json` (tọa độ khối, dây nối, khung nhìn). Kiểm tra quyền chỉnh sửa luật giống `PUT /rules/{id}`. |
| `GET` | `/api/automation/steps` | Nhật ký bước phẳng xuyên suốt các luồng. Tham số: `rule_id`, `run_id`, `status`, `step_type`, `q`, `from`, `to`, `limit`, `offset`. |
| `GET` | `/api/automation/steps/{stepId}` | Chi tiết một bước gồm `input_json` và `output_json` đã ẩn trường nhạy cảm. |
| `POST` | `/api/automation/steps/{stepId}/retry` | Chạy lại một bước lỗi (gọi lại logic `retry_run` với tập `only` chỉ chứa `step_index` tương ứng). |
| `GET` | `/api/automation/runs?group=running\|failed\|active` | (Tùy chọn) Gộp sẵn nhóm trạng thái phía máy chủ (`failed` gồm `failed` + `partial`) để khớp 3 thẻ của `automation-runs.html`. |

---

## 5. Các trạng thái

### 5.1. Trạng thái luồng (`auto_rules`)
- **Đang bật** (`enabled = 1`): sẵn sàng kích hoạt khi sự kiện phát sinh hoặc webhook đến.
- **Đang tắt** (`enabled = 0`): không tự chạy; vẫn cho phép chỉnh sửa và bấm **Chạy thử**.
- **Lưu nháp trên bản vẽ**: thay đổi chưa bấm **Lưu lại** cần cảnh báo khi rời trang.

### 5.2. Trạng thái lượt chạy (`auto_runs`) và bước (`auto_run_steps`)
Khớp với `web/src/views/automation/meta.js`:

| Mã | Nhãn tiếng Việt | Nhóm hiển thị trên `automation-runs.html` |
|---|---|---|
| `running` | Đang chạy | Đang chạy |
| `failed` | Lỗi | Thất bại |
| `partial` | Lỗi một phần | Thất bại |
| `success` | Thành công | Đang có hiệu lực |
| `skipped` | Bỏ qua | Chỉ hiển thị ở `automation-steps.html` / bộ lọc nâng cao |

### 5.3. Trạng thái giao diện (chuẩn D1)
Cả ba màn hình đều phải xử lý đầy đủ:
- **Đang tải**: khung xương (`skeleton`) cho bảng/thẻ.
- **Rỗng**: thông điệp hướng dẫn + nút hành động tiếp theo (tạo khối đầu tiên trên builder, hoặc **Xóa bộ lọc** trên runs/steps).
- **Lỗi tải**: băng cảnh báo rõ nguyên nhân + nút **Tải lại**.
- **Thiếu quyền (`403`)**: ẩn/khóa nút sửa và chạy lại theo cờ quyền từ backend.

---

## 6. Cần máy chủ làm gì thêm (Đối chiếu P1–P6)

| Hạng mục | Yêu cầu | Kết luận | Căn cứ xác minh trong mã nguồn |
|---|---|---|---|
| **P1** | Trình dựng luồng dạng đồ thị khối | **Chưa có** | Giao diện dùng biểu mẫu tuyến tính; `auto_rules` (`automation.rs` L1439, L1466) chỉ lưu `{ event, schedule, conditions, actions }`, chưa có cột/bảng lưu tọa độ node, cạnh nối (`edges`) hay tuyến `PUT /rules/{id}/layout`. |
| **P2** | Sự kiện chuyển tiếp việc (`workflow.forwarded`) | **Chưa có** | `EVENTS` (`automation.rs` L58–61) chỉ khai báo 4 sự kiện quy trình: `workflow.created`, `workflow.stage`, `workflow.done`, `workflow.failed`. Chưa có sự kiện riêng `workflow.forwarded` khi chuyển tiếp phiếu sang quy trình khác. |
| **P3** | Màn Luồng thất bại riêng + lọc theo luồng/trạng thái | **Đã có một phần** | Backend `list_runs` (`automation.rs` L1543–1563) đã hỗ trợ lọc `rule_id`, `status`, `event`, `from`, `to` và trả `counts` theo từng `status`. Còn thiếu trên UI (`RunsList.vue` mới là danh sách phẳng, chưa tách 3 thẻ **Đang chạy** · **Thất bại** · **Đang có hiệu lực**) và có thể bổ sung tham số gộp nhóm `failed` + `partial`. |
| **P4** | Màn Bước thực thi (xuyên suốt các lượt, xem vào/ra) | **Chưa có** | Mỗi lượt chỉ ghi mảng JSON `auto_runs.results` (`automation.rs` L941); `RunDrawer.vue` chỉ xem được bước của 1 lượt đang mở. Chưa có bảng phẳng `auto_run_steps`, chưa có tuyến `GET /api/automation/steps`, và chưa lưu bản chụp `input_json` / `output_json` đã lọc nhạy cảm cho từng bước. |
| **P5** | Service đầu ra (gửi dữ liệu ra hệ thống ngoài) | **Đã có một phần** | Đã khai báo hành động `webhook` (`automation.rs` L112), cài đặt `call_webhook()` (L857–895) ký `HMAC-SHA256` (`x-qtdh-signature` tại L879), timeout 10 giây, thử lại theo chuỗi trễ và có `GET /rules/{id}/secret` (L1517). **Giới hạn:** `unsupported()` (L752–754) chặn `https://` ở cổng Rust vì `reqwest` chưa bật TLS — chỉ gọi được `http://`. |
| **P6** | Khối Công việc làm nguồn kích hoạt | **Đã có đủ** | `EVENTS` (`automation.rs` L51–53) có sẵn `task.created`, `task.status`, `task.done`; `schedule.rs` L15–16 có `schedule.date_reminder` và `schedule.on.task_overdue`. (Lưu ý phụ thuộc cầu nối `onAny` bên dưới.) |

### Phát hiện bổ sung cần xử lý trước khi nối giao diện

1. **`automation.failed` chưa phải sự kiện kích hoạt thật:** Trong `automation.rs`, `automation.failed` chỉ xuất hiện như **loại thông báo** trong `notify_failure()` (dòng 735–744, cụ thể dòng 739 và 742), **không** nằm trong danh mục `EVENTS` (dòng 50–70) hay `schedule::EVENTS` (`schedule.rs` dòng 11–22). Nếu muốn dùng làm khối kích hoạt trên Trình dựng luồng, máy chủ phải thêm vào `EVENTS` và kèm cơ chế chặn đệ quy (tránh luồng bắt lỗi chính nó tạo vòng lặp vô hạn).
2. **Phụ thuộc cầu nối sự kiện `onAny`:** Tại `automation.rs` dòng 1324–1325, chú thích nêu rõ bộ nghe sự kiện vẫn nằm ở Node (`"listen_mode": "onAny" | "none"`). Các sự kiện thời gian thực (bao gồm `task.*`) chỉ chạy khi cầu nối sự kiện đang bật.
3. **Hành động `workflow` bị chặn ở bản Rust:** `unsupported()` (`automation.rs` dòng 755) trả lỗi chưa hỗ trợ cho hành động `workflow` (chuyển bước / đánh dấu thất bại phiếu quy trình) — giao diện cần hiển thị cảnh báo rõ khi người dùng kéo khối này.
4. **Dịch vụ đầu vào (`Webhook đến`) đã sẵn sàng:** `automation/hooks.rs` đã cài đặt token chỉ hiện 1 lần (lưu băm SHA-256 trong `auto_hooks`, dòng 24), so khớp hằng thời gian `platform_core::security::ct_eq` (dòng 33) và cập nhật `last_used_at` (dòng 50).

---

## 7. Ràng buộc bảo mật & Lưu ý triển khai Rust

- **Chống vòng lặp vô hạn:** Giữ nguyên giới hạn độ sâu chuỗi luật `MAX_DEPTH = 3` (`automation.rs` dòng 40) và không phát ngược sự kiện qua cầu nối khi hành động chạy trong `do_action()` (dòng 758–759).
- **Lọc dữ liệu nhạy cảm trước khi lưu bước:** Khi bổ sung `auto_run_steps.input_json` và `output_json`, bắt buộc đi qua hàm `is_sensitive()` (`automation.rs` dòng 121) để loại bỏ `token`, `secret`, chữ ký HMAC và khóa nhạy cảm trước khi ghi vào cơ sở dữ liệu.
- **Chạy theo quyền người lưu luật (`run_as`):** Mỗi bước vẫn phải kiểm tra phạm vi quyền của `run_as` trên đối tượng đích. Khi một người khác sửa luật có webhook đến, vô hiệu hóa hoặc yêu cầu cấp lại token để tránh leo thang quyền.
- **Webhook ra ngoài (SSRF & TLS):** Bật TLS cho `reqwest` nếu cần gỡ giới hạn `http://` ở `unsupported()` (dòng 752–754), đồng thời giữ kiểm tra chặn địa chỉ nội bộ nhạy cảm và giới hạn thời gian chờ 10 giây.
- **Ranh giới dữ liệu non-PII:** Không lưu hoặc hiển thị thông tin cá nhân của các phân hệ hạn chế trong nhật ký bước, dữ liệu mẫu hay tài liệu thiết kế.
