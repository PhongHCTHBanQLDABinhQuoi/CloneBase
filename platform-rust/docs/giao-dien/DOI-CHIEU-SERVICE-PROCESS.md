# Đối chiếu Dịch vụ + Liên kết (Base Service / Base Process) ↔ CloneBase `requests` · `workflow` · `automation`

> **Nguồn Base:** 47 bài Base Service + 16 bài Base Process (skill `base-assistant`,
> `references/modules/base-service.md`, `base-process.md`, đọc hết, không chỉ mục lục) +
> **API công khai Base Service** (`service.base.com.vn/extapi/v1/*`), đọc bằng trình duyệt trong app
> 29/12/2026, cuộn hết trang (trang Postman dựng dần — quy tắc 5).
>
> **Nguồn CloneBase:** `requests.rs` + `requests/{flow,fields,docx,extra,util,http_*}.rs` ·
> `workflow.rs` + `workflow/{engine,kit,tpl,jobs,extras,fields,cron,mail}.rs` ·
> `automation.rs` + `automation/{hooks,schedule,watch,overview}.rs` — **17 555 dòng**;
> migration `0021_workflow.sql`, `0123_goi02_workflow.sql`, `0020_automation.sql`.
> `automation.rs` vừa được phiên khác sửa (`abc4f47`) — tài liệu này **chỉ đọc**, không sửa `crates/`.

> ## ⚠️ BẢNG KHÁC BIỆT Ở ĐÂY LỆCH HẲN MỘT PHÍA — VÀ ĐÓ LÀ ĐÚNG
>
> Hai phân hệ này **ta không có đối ứng một-một**. Nhưng **không phải ta không có gì**: việc của Base
> Service và Base Process ở CloneBase nằm rải trong **ba phân hệ đã có** (`requests` đề xuất,
> `workflow` quy trình, `automation` liên kết tự động). Vì vậy câu hỏi đúng không phải *"ta thiếu
> phân hệ nào"* mà **"ba phân hệ của ta phủ được bao nhiêu phần việc của hai phân hệ kia"**.
>
> Và một điều phải nói ngay: **giả thuyết khởi đầu của phiên giao việc là SAI ở phần quan trọng nhất.**
> Giả thuyết: *"Process là tầng vận hành còn thiếu của Quy trình ta đã có; ta chưa thấy cơ chế tự xử
> lý khi một bước tắc."* Kiểm bằng mã: **tầng đó đã có**, nhưng **nằm ở `automation` chứ không ở
> `workflow`**, và `workflow` còn có cơ chế tự chuyển bước riêng mà Base phải lắp bằng Process. Chi
> tiết ở §6. Đây đúng là dạng lỗi quy tắc 3: tìm theo tên phân hệ thì bao giờ cũng ra "không có".

---

## 1. Giới hạn của lần đo này

| | Base Service | Base Process |
|---|---|---|
| Số bài hướng dẫn | **47** (đọc hết) | **16** (đọc hết; bài *"Các mã lỗi"* nằm hai lần trong mục lục — bài thật là **15**) |
| API công khai | **22 endpoint thực** *(28 mục thô; đính chính 30/12 từ con số 11 cũ — xem [DOI-CHIEU-BASE-API.md](DOI-CHIEU-BASE-API.md) §2.18)* | **không có** |
| Thân phản hồi mẫu | *"This request doesn't return any response body"* ở phần lớn endpoint (đã đếm trên 22 endpoint thực ngày 30/12) | — |

> **Đính chính 30/12/2026:** câu cũ *"Base Service là phân hệ Base ĐẦU TIÊN… Mười ba phân hệ đo trước (Booking, Meeting, Table, Request, Workflow, Office…) chỉ hở endpoint đọc"* là **SAI** (xem [DOI-CHIEU-BASE-API.md](DOI-CHIEU-BASE-API.md): `Table` ghi 2, `Workflow` ghi 5, `Request` ghi 3, `Wework` ghi 17, `Goal` ghi 12, `Office` ghi 1 webhook, `Asset` ghi 3 webhook, `Inside` ghi 2). Tổng thực của `service.json` là **22 endpoint thực (13 ghi + 8 đọc + 1 xóa `delete.bulk`)**.

| Nhóm | Endpoint |
|---|---|
| **Ghi (13)** | `ticket/{create,edit,edit.custom.fields,execute,move.back,move.to.block,assign,add.bulk.followers}`, `/webhook/service/start/<key>`, và 4 mục `Finance` gọi `finance.base.com.vn` (`budget/{create,deactivate,allocate,update.followers}`) |
| **Xóa (1)** | `ticket/delete.bulk` |
| **Đọc (2)** | `service/get.stages` (toàn bộ khối của dịch vụ) · `ticket/get.possible.actions` |
| Ngoài ra | `POST /webhook/service/start/<khóa dài>` — **khởi động một dịch vụ bằng webhook**, không cần access token |

`ticket/execute` có tham số **`intent`**: để trống = thực thi hành động của khối; `approve` · `reject`
· `ask` (yêu cầu bổ sung) · `mark_done` · `mark_failed` — **5 ý định có tên + mặc định**.
`move.to.block` nhận `next_block_id` (rẽ nhánh) và `current_ticket_block_id` (xác định khối khi phiếu
đang ở **nhánh song song**).

**Cảnh báo:** trang tài liệu Postman của Base **để lộ access token thật trong ví dụ**. Không chép
token vào kho này (ràng buộc `CLAUDE.md` mục 1); tài liệu chỉ ghi tên endpoint và tham số.

Vì **Base Process không có API công khai**, mọi câu về Process ở đây lấy từ 15 bài hướng dẫn.
Ngược lại, Process **không cần API riêng**: nó gọi chính API công khai của các app Base khác (bài
*"Thiết lập tự động chuyển tiếp nhiệm vụ"* dán thẳng `https://workflow.base.vn/extapi/v1/job/next`
vào ô đường dẫn). **Process là một lớp không-mã bọc ngoài API công khai của Base.**

---

## 2. Base Service có gì

Bài *"Tổng quan về app"* nói thẳng mô hình: *"Base Service cung cấp các khối Lego"*. Mỗi quy trình là
một **Service**, gồm chuỗi **Block (khối)**, mỗi lượt chạy là một **Ticket (phiếu)**.

### 2.1 Bộ khối

- **11 khối hành động chung**: Biểu mẫu tuỳ chỉnh · Phê duyệt · Chữ ký điện tử · Bước · Điều kiện ·
  Lựa chọn · Chuyển đổi · Email · Webhook · Hợp nhất · Kết hợp.
  *(Bài đánh chữ cái lộn — a…i, k, rồi f lần thứ hai; đếm theo đầu mục thì là 11.)*
- **5 khối ứng dụng tích hợp**: Base Expense · Income · Asset · Checkin · Timeoff.
- **Khối kết hợp sẵn có** và **khối dịch vụ sẵn có** — khách tự tạo rồi tái dùng; *"tạo ra một Dịch
  vụ bên trong Dịch vụ"*.

Ngữ nghĩa đáng chú ý: **Điều kiện** trả `True/False`, **mỗi khối chỉ một điều kiện**; **Lựa chọn** là
bản nâng cấp, nhiều điều kiện trên một khối + **trường hợp mặc định**; **Hợp nhất** bắt buộc khi gắn
một dịch vụ có sẵn vào dịch vụ hiện tại; **luồng song song** có công tắc *"Chỉ tự động hợp nhất khi
hoàn thành hết các nhánh"*.

### 2.2 Công thức trên DÂY KẾT NỐI — công cụ dựng mạnh nhất

Không phải trên khối, mà trên **dây nối giữa hai khối** (*"Sửa thiết lập ở dây kết nối"*), mục
**Chuyển đổi**: chọn Trường → chọn Nhập = *Công thức* → viết công thức kiểu Excel.

- Biến `$phieu_<mã trường>`; đọc ô của Base Table bằng `$phieu_<khóa>.<cột>.<số dòng>`.
- Hàm thấy trong bài: `CONCATENATE`, `TEXT`, `INT`, `IF`, `WEEKDAY`.
- Ghi được vào: **người theo dõi** (cả phiếu hoặc riêng khối kế), **người duyệt**, **người thực hiện**,
  **thời hạn của bước**.
- Ví dụ trong bài tính hạn: `INT(($phieu_tao_luc + 7*3600)/86400)*86400 + 23*3600 + 59*60` kết hợp
  `IF(WEEKDAY(...)=5, ... +72*3600-1, ... +48*3600-1)` — **tự né cuối tuần bằng công thức**.

### 2.3 Người duyệt, SLA, bỏ qua khi quá hạn

- Người duyệt theo **4 cách**: tất cả người dùng · cố định · chọn từ danh sách cố định · **chỉ quản lý
  trực tiếp**. Thêm: **chọn người duyệt từ trường *From Base Table*** và **chuyển đổi người duyệt theo
  trường tuỳ chỉnh** (gán người duyệt bằng dữ liệu người tạo điền).
- **SLA cho TỪNG NGƯỜI trong khối phê duyệt** (*"Áp dụng SLA và thời hạn cho mỗi người duyệt"*), tính
  khác nhau theo luồng lần lượt / một người / đồng thời.
- **Tự động chuyển phiếu sang khối tiếp theo nếu quá SLA** — bỏ qua người duyệt quá hạn, có **thời
  gian chờ trước khi bỏ bước**, và sinh **một nhánh tự động** với **danh sách người được thay thế**.
- Thao tác của người duyệt: Chấp thuận / Từ chối / **Thêm người duyệt trước** / **Duyệt và chuyển
  tiếp** / Yêu cầu bổ sung. Từ chối có thể cấu hình **kéo ngược về bước trước**.

### 2.4 Trường tuỳ chỉnh ba tầng và tham chiếu chéo

Trường của **dịch vụ** (xuyên suốt phiếu) · của **từng khối** (chỉ hiện ở khối đó) · **riêng cho từng
hành động Duyệt / Từ chối / Bổ sung** của khối phê duyệt.
**Tham chiếu đến biến** nối giá trị Khối↔Khối, Khối↔Dịch vụ, **Dịch vụ liên kết↔Dịch vụ** — sửa một
nơi, nơi kia tự cập nhật. Khối Biểu mẫu nhận cả **biến từ Base Finance** và **Base Table**.

### 2.5 Phân quyền ba lớp

(a) nâng cao toàn dịch vụ: *thành viên xem tất cả phiếu* · *chặn tạo phiếu trực tiếp* · *chặn nhân
bản* · *cho người dùng tự tùy chỉnh hiển thị*; (b) **hành động theo từng khối** — 12 quyền, gồm
*In nhanh*, *Xem trước theo mẫu in*, *Xuất phiếu ra Excel*, **Tải tệp đính kèm kèm mã QR**, *người
được giao / người theo dõi xem lịch sử sửa trường tuỳ chỉnh*; (c) **quyền xem/sửa từng trường tuỳ
chỉnh theo từng bước** (*"cùng 1 trường, bước A được sửa, bước B không"*).

### 2.6 Phần còn lại

Mẫu in `.docx` với biến `${mã api}`, **bảng in nhiều dòng tự động** bằng `${custom.<mã>.<chỉ số cột>}`
(cột 0 = tự đánh số thứ tự) · in phiếu mặc định của hệ thống · **danh sách việc cần làm cố định theo
khối** có SLA và công tắc *"Yêu cầu hoàn thành tất cả việc cần làm trước khi kết thúc bước"* · liên
kết phiếu sẵn có · thêm liên kết sang app khác (tạo công việc) · người theo dõi cố định theo khối (có
*"Giữ danh sách người theo dõi ở giai đoạn liền trước"*) · bật/tắt thông báo theo từng quy trình, và
**cài đặt của cá nhân ghi đè cài đặt của quản trị** · lịch sử hoạt động của phiếu · kanban/danh sách/
tùy chỉnh cột · bản mobile.

## 3. Base Process có gì

Bài *"Tổng quan giao diện"* nói rõ: *"Process là ứng dụng giúp hỗ trợ kết nối – chuyển tiếp thông tin
giữa các ứng dụng thuộc hệ thống Base."* **Không phải phân hệ nghiệp vụ.** Bốn màn:

1. **Bước thực thi** — mọi lần truyền dữ liệu, lọc theo luồng / nguồn gửi / nguồn nhận / quy trình /
   trạng thái; ba tab **Bước thực thi · Bước thất bại · Bước thành công**; mỗi bước thất bại **ghi lý
   do**, có **Xem** và **Thử lại**.
2. **Luồng thực thi** — *Luồng thực thi · Luồng thất bại · Luồng có hiệu lực*.
3. **Quy trình** — nơi vẽ liên kết, kéo thả app nguồn → app đích.
4. Cài đặt: **Gửi thông báo khi bước thực thi thất bại** (người nhận: quản trị ứng dụng + người dùng
   cụ thể, hoặc **chỉ** người dùng cụ thể, kèm người bổ sung).

**17 sự kiện nguồn** đo được (đếm theo bài *"Thiết lập quy trình chi tiết"*):

| Nguồn | Sự kiện |
|---|---|
| Request (3) | `requestCreated` · `requestApproved` · `requestRejected` |
| Wework (6) | `taskCreated` · `taskDone` · `taskStatusUpdate` · `subtaskCreated` · `subtaskDone` · `subtaskStatusUpdate` |
| Workflow – phiếu (4) | `jobCreated` · `jobDone` · `jobFailed` · `jobForwarded` |
| Workflow – giai đoạn (4) | `jobNext` · `jobBack` · `jobIn` · `jobReassign` |

Ba cơ chế cốt lõi:

- **Khớp khóa**: dữ liệu chỉ chảy khi `key` trường tuỳ chỉnh hai đầu **trùng nhau**.
- **Transformer**: `final key` (app đích, không ngoặc) ← `{original key}` (app nguồn, trong ngoặc
  nhọn); trường tuỳ chỉnh thêm tiền tố `custom`, biến hệ thống thì không. Dùng để **đổi người tạo /
  người duyệt / người thực thi** cho hợp quyền ở đầu nhận.
- **Điều kiện gửi**: **nhóm điều kiện lồng nhau** với VÀ / HOẶC, hai vế đều dùng biến `{key}`; bảng
  thì thêm tiền tố `table_`. Bài ghi **10 phép toán** và liệt kê đúng 10 (bằng · không bằng · nằm
  trong · không nằm trong · lớn hơn · nhỏ hơn hoặc bằng · nhỏ hơn · lớn hơn hoặc bằng · chứa · không
  chứa), rồi nói thêm **Rỗng / Không rỗng** — tức dùng được **12**.

**Hai mươi mốt mã lỗi có tên** được giải thích kèm cách xử lý, trong đó
`WEBHOOK_QUOTA_EXCEED: 100 OBJECTS / MINUTE` — **chặn vòng lặp vô hạn bằng hạn mức 100 đối tượng/phút**.

Và chi tiết quan trọng nhất của cả phân hệ: **Process không có engine riêng.** Để tự chuyển bước, nó
dán `https://workflow.base.vn/extapi/v1/job/next` vào ô *Service đầu ra* và bắt buộc hai transformer
`mover_username = {username}` + `access_token`. **Nó tự động hoá Base bằng chính API công khai của Base.**

---

## 4. CloneBase có gì ở ba phân hệ tương ứng

### 4.1 `requests` — đề xuất, phê duyệt tuyến tính

[`requests/flow.rs:16`](../../crates/platform-web/src/requests/flow.rs#L16) `APPROVER_TYPES` — **8 cách
xác định người duyệt**: quản lý trực tiếp · trưởng phòng · lãnh đạo Ban phụ trách phòng · giám đốc ·
người cụ thể · nhiều người cố định · người có vai trò · **người đề xuất tự chọn từ danh sách cho trước**.
[`:26`](../../crates/platform-web/src/requests/flow.rs#L26) `STEP_MODES` — **3 luồng duyệt**:
`sequential` lần lượt · `parallel` tất cả phải đồng ý · `any` một người là đủ.
[`:31`](../../crates/platform-web/src/requests/flow.rs#L31) `STATUS` — **7 trạng thái**, có
`returned` (trả lại bổ sung) và **`invalidated` (vô hiệu)**.
[`requests/fields.rs:9`](../../crates/platform-web/src/requests/fields.rs#L9) `FIELD_TYPES` — **15 kiểu
trường**, gồm `formula`, `money` (kèm đọc thành chữ), `table`, **`table_ref` (từ bảng dữ liệu)**.
Mẫu in `.docx` native ([`requests/docx.rs`](../../crates/platform-web/src/requests/docx.rs), 582 dòng).

### 4.2 `workflow` — quy trình nhiều bước, CÓ TỰ CHUYỂN BƯỚC

Bảng: `wf_templates`, `wf_steps`, `wf_jobs`, `wf_visits` (**lượt xử lý**), `wf_history`, `wf_links`,
`wf_job_tags`, `wf_checklist`, `wf_print_templates`, `wf_locked_files`, `wf_job_followers`.

`wf_steps` có `step_no` + `is_final` → **chuỗi bước tuyến tính**, không có đồ thị. Nhưng
`wf_steps.config` mang cả bộ công tắc, đọc ở `engine.rs`:

| Khóa trong `config` | Nghĩa | Nơi dùng |
|---|---|---|
| **`jumps`** | **Tự chuyển bước theo điều kiện khi phiếu vừa vào bước, tối đa 10 lần**, ghi nhật ký lý do bằng tiếng Việt | [`engine.rs:783`](../../crates/platform-web/src/workflow/engine.rs#L783) `auto_jump` |
| `sla_rules` | **Hạn bước theo điều kiện** (điều kiện → số ngày), nếu không khớp thì `duration_days` | [`engine.rs:292`](../../crates/platform-web/src/workflow/engine.rs#L292) `due_for` |
| `checklist` + `checklist_required` | **Việc cần làm mặc định của bước** + **bắt làm hết mới được chuyển bước** | [`engine.rs:684`](../../crates/platform-web/src/workflow/engine.rs#L684) `require_checklist`, `:716` |
| `mode: parallel` | Bước nhiều người cùng xử lý | [`engine.rs:1019`](../../crates/platform-web/src/workflow/engine.rs#L1019) |
| `require_sign` | **Bước bắt buộc ký số** trước khi chuyển | [`engine.rs:975`](../../crates/platform-web/src/workflow/engine.rs#L975) |
| `assign_sla_days` | Hạn riêng cho việc phân công | [`engine.rs:706`](../../crates/platform-web/src/workflow/engine.rs#L706) |

Điều kiện ở `workflow` là **cây điều kiện có nhóm lồng nhau**, `match` = `all`/`any`, **tối đa 10 nhóm
× 20 mục** ([`kit.rs:885`](../../crates/platform-web/src/workflow/kit.rs#L885) `norm_cond_tree`), ba
loại mục: `field` · **`expr` (công thức thật, kiểm mã trường tham chiếu)** · `tag` (theo nhãn phiếu).

Khác: `assignee_types()` **8 cách** · `assign_kinds()` **4 cách giao việc** gồm **`random`** và
**`least_busy` (người đang ít phiếu nhất)** · `prev_edit` **4 mức khóa sửa bước trước** ·
`back_modes` **4 mức kéo ngược** · `counter_resets` **4 cách đánh số** (năm/tháng/ngày/liên tục) ·
`visit_results` **7 kết quả lượt** gồm `auto` ([`workflow.rs:58`](../../crates/platform-web/src/workflow.rs#L58)–`:75`).

**Tác vụ nền** ([`workflow/cron.rs`](../../crates/platform-web/src/workflow/cron.rs)):
`archive_all` tự lưu trữ theo cấu hình từng quy trình (01:35) · `remind_overdue` nhắc quá hạn bước
**chỉ ngày làm việc**, chống nhắc đôi với Node · `soon_and_escalate` nhắc **sắp đến hạn** và **leo
thang lên quản lý quy trình sau 2 ngày làm việc quá hạn**, mỗi lượt bước đúng một lần
([`cron.rs:73`](../../crates/platform-web/src/workflow/cron.rs#L73) `ESCALATE_AFTER_DAYS`).

### 4.3 `automation` — đây mới là chỗ tương ứng với Base Process

[`automation.rs:52`](../../crates/platform-web/src/automation.rs#L52) `EVENTS` — **19 sự kiện** (đếm
từng dòng: task 3 · request 4 · workflow 4 · docs 2 · esign 1 · timeoff 1 · meeting 1 · citizen 1 ·
gpmb 1 · tables 1), cộng nhóm theo lịch ở `automation/schedule.rs` (10 mục, gồm `on.booking_created`,
`on.task_overdue`, `on.webhook`).
[`:104`](../../crates/platform-web/src/automation.rs#L104) `OPS` — **10 phép so sánh**.
[`:106`](../../crates/platform-web/src/automation.rs#L108) `ACTIONS` — **8 hành động**: `create_task` ·
`notify` · `workflow` (chuyển bước / đánh dấu thất bại) · `create_workflow_job` · `create_request` ·
`create_record` · `chat` · `webhook` (ký **HMAC-SHA256**).

Và đúng bộ màn hình của Base Process:

| Base Process | CloneBase |
|---|---|
| Bước thực thi / thất bại / thành công + bộ lọc | `GET /api/automation/runs` — bảng `auto_runs` có `status`, `reason`, `depth`, `trigger`, `retry_of`, `retried_at`, `duration_ms`, `run_as`; lọc theo luật / sự kiện / trạng thái / khoảng ngày + **đếm theo trạng thái** ([`automation.rs:1681`](../../crates/platform-web/src/automation.rs#L1681)) |
| Xem chi tiết một bước | `GET /api/automation/runs/{runId}` |
| **Thử lại** | `POST /api/automation/runs/{runId}/retry` — **chạy lại được cả MỘT bước cụ thể** (`step`), và **chỉ cho chạy lại lần chạy `failed`/`partial`** ([`:1106`](../../crates/platform-web/src/automation.rs#L1106)) |
| Thông báo quản trị khi bước thất bại | **tự động**, không phải bật: `notify_failure` báo mọi người có `automation.manage` + vai trò admin + người lưu luật, **gộp trùng theo thông báo chưa đọc** ([`:752`](../../crates/platform-web/src/automation.rs#L752)) |
| Nhân bản luồng | `POST /api/automation/rules/{id}/duplicate` |
| Ngừng kích hoạt / xóa | `POST /rules/{id}/toggle`, `DELETE /rules/{id}` |
| Hạn mức chống vòng lặp 100 đối tượng/phút | **`MAX_DEPTH = 3`** — chặn theo **độ sâu dây chuyền**, không theo tần suất ([`:42`](../../crates/platform-web/src/automation.rs#L42)) |
| Webhook đầu vào khởi động luồng | `POST /api/public/automation/hooks/{id}` — khóa **băm SHA-256**, so sánh **hằng thời gian**, **30 lần/phút** ([`automation/hooks.rs:8`](../../crates/platform-web/src/automation/hooks.rs#L8)) |

Thêm hai thứ Base Process không có: **chạy thử trước khi lưu** (`POST /api/automation/test` — đánh giá
điều kiện + xem trước hành động, không ghi gì) và **tự xóa nhật ký cũ** theo `automation.log_days`
(mặc định 180 ngày, tối thiểu 30 — `purge_old_runs`).

---

## 5. KHÁC BIỆT THẬT

### 5.1 Base Service có, CloneBase KHÔNG có

| # | Thiếu | Base (bằng chứng) | CloneBase (bằng chứng) |
|---|---|---|---|
| 1 | **Lưu đồ là ĐỒ THỊ, khách tự vẽ** | 11 khối hành động chung, kéo thả, nối dây; `service/get.stages` | `wf_steps.step_no` + `is_final` = **chuỗi tuyến tính**; `jumps` chỉ nhảy **tiến** (`step_no > cur.step_no`, [`engine.rs:798`](../../crates/platform-web/src/workflow/engine.rs#L798)) |
| 2 | **Nhánh song song thật + khối hợp nhất** | *"luồng song song"*, *"Chỉ tự động hợp nhất khi hoàn thành hết các nhánh"*; API có `current_ticket_block_id` để trỏ khối trong nhánh phụ | `config.mode = parallel` là **nhiều người trong MỘT bước**, không phải nhiều nhánh. Không có khối hợp nhất |
| 3 | **Dịch vụ lồng dịch vụ** (khối kết hợp, khối dịch vụ sẵn có) | *"tạo ra một Dịch vụ bên trong Dịch vụ"*; liên kết quy trình A ⇄ B rồi hợp nhất | `wf_links` chỉ **ghi quan hệ giữa hai phiếu** (`kind='forward'`), phiếu con không chảy ngược vào luồng cha |
| 4 | **Công thức trên dây nối, ghi được vào người duyệt / người thực hiện / người theo dõi / thời hạn** | `CONCATENATE`, `TEXT`, `INT`, `IF`, `WEEKDAY`; `$phieu_x`, `$phieu_key.cot.3` | Công thức của ta **chỉ ra số** và chỉ dùng để **so sánh trong điều kiện** hoặc tính trường `formula`. `sla_rules` chọn **số ngày theo điều kiện**, không tính hạn bằng công thức |
| 5 | **Đọc ô của bảng dữ liệu trong công thức** | `$phieu_danh_sach_quan_ly_kho.nguoi_quan_ly.1` | `table_ref` cho **chọn** từ bảng; không tham chiếu được **ô thứ N** trong công thức |
| 6 | **SLA cho TỪNG NGƯỜI duyệt trong một khối** | *"Áp dụng SLA và thời hạn cho mỗi người duyệt"* | `wf_visits.due_at` một hạn cho **cả lượt bước** |
| 7 | **Tự bỏ qua người duyệt quá SLA** + thời gian chờ + **danh sách người thay thế** | *"Tự động chuyển phiếu sang khối tiếp theo nếu quá SLA"* | Quá hạn thì **nhắc rồi leo thang**, **không tự đi tiếp** ([`cron.rs:37`](../../crates/platform-web/src/workflow/cron.rs#L37), `:74`) |
| 8 | **Trường riêng cho từng HÀNH ĐỘNG Duyệt / Từ chối / Bổ sung** | *"Riêng với Khối phê duyệt…"* | Trường theo **mẫu quy trình**, có phạm vi vào/ra theo bước, nhưng không theo từng hành động |
| 9 | **Tham chiếu biến chéo Khối↔Dịch vụ↔Dịch vụ liên kết** | *"Tham chiếu đến biến"*, đổi một nơi cập nhật nơi kia | Không có cơ chế trường tham chiếu |
| 10 | **Quyền hành động theo TỪNG KHỐI** (12 quyền), gồm **tải tệp kèm mã QR**, *xuất phiếu ra Excel* | Bảng phân quyền hành động theo khối | Quyền của ta ở mức **mẫu quy trình + vai trò trong phiếu**, không phân theo bước |
| 11 | **Người dùng tự ghi đè cài đặt thông báo của quản trị** | *"khi bật cài đặt của tôi… ghi đè lên cài đặt của quản trị quy trình"* | `email_rules` do quản trị đặt ở mẫu; không có lớp cá nhân |
| 12 | **Bảng in tự trải nhiều dòng theo chỉ số cột** | `${custom.<mã>.<chỉ số cột>}`, cột 0 tự đánh số thứ tự | `requests/docx.rs` có khối lặp; **chưa đo** cú pháp theo chỉ số cột ⇒ ghi là *chưa rõ*, không ghi là thiếu |
| 13 | **API công khai GHI** | **13 endpoint ghi + 1 xóa hàng loạt** *(sửa từ "9 endpoint ghi" cũ; xem §1)*, kể cả `ticket/execute` với `intent` | Ta không công bố API ngoài cho `requests`/`workflow`; chỉ có `automation` webhook vào, **và nó chỉ nhận `title` + `body`** ([`hooks.rs:40`](../../crates/platform-web/src/automation/hooks.rs#L40)) |

### 5.2 Base Process có, CloneBase KHÔNG có

| # | Thiếu | Base | CloneBase |
|---|---|---|---|
| 14 | **Phép "nằm trong / không nằm trong"** | 10 phép toán của Process có *nằm trong* / *không nằm trong* | `OPS` của `automation` **10 phép nhưng khác bộ**: có `empty`/`not_empty`, **thiếu in-list**. `workflow/kit.rs` còn hẹp hơn: **7 phép** (`>`, `>=`, `<`, `<=`, `=`, `!=`, `contains`) |
| 15 | **Chọn đích thông báo lỗi** (quản trị app / chỉ người cụ thể / người bổ sung) | Công tắc *"Gửi thông báo khi bước thực thi thất bại"* | `notify_failure` **cố định** gửi cho nhóm `automation.manage` + admin + người lưu luật; không chọn được |
| 16 | **Hạn mức theo tần suất để chặn vòng lặp** | `WEBHOOK_QUOTA_EXCEED: 100 OBJECTS / MINUTE` | Chặn theo **độ sâu** `MAX_DEPTH = 3`. Dây chuyền ngắn mà **lặp nhanh** thì ta không có hạn mức tương đương (webhook vào có 30/phút, nhưng sự kiện nội bộ thì không) |
| 17 | **Màn "Luồng thất bại / Luồng có hiệu lực"** — gộp theo LUỒNG | Ba tab ở mức luồng | Ta đếm theo trạng thái lần chạy, **không có khái niệm luồng hỏng** |
| 18 | **Bộ mã lỗi có tên, giải thích, cách xử lý** | 21 mã, từ `access_token_invalid_1` tới `ERROR_CURRENT_STAGE_IS_DONE`, mỗi mã một cách khắc phục | `auto_runs.reason` là **câu tiếng Việt tự do**, không phân loại mã ⇒ không lọc/thống kê theo loại lỗi được |

### 5.3 CloneBase có, Base (theo 62 bài) KHÔNG có

| # | Chức năng | Bằng chứng |
|---|---|---|
| A | **Người duyệt theo CƠ CẤU cơ quan dựng sẵn**: lãnh đạo Ban phụ trách phòng, giám đốc, trưởng phòng của phòng chỉ định | [`flow.rs:16`](../../crates/platform-web/src/requests/flow.rs#L16), [`workflow.rs:58`](../../crates/platform-web/src/workflow.rs#L58). Base chỉ có *quản lý trực tiếp* + người cố định + Base Table |
| B | **Trạng thái "Đã vô hiệu"** và quyền `requests.invalidate` riêng | [`flow.rs:31`](../../crates/platform-web/src/requests/flow.rs#L31). Nghiệp vụ hành chính: văn bản đã duyệt vẫn có thể bị tuyên vô hiệu |
| C | **Giao việc `random` và `least_busy`** (người đang ít phiếu nhất) | `assign_kinds()` ([`workflow.rs:65`](../../crates/platform-web/src/workflow.rs#L65)) |
| D | **Số phiếu theo mẫu, đặt lại theo năm / tháng / ngày** | `counter_resets()`, `wf_jobs.counter_no`, `code_prefix/code_year/code_seq` |
| E | **Bốn mức khóa sửa bước trước và bốn mức kéo ngược** | `prev_edit()`, `back_modes()` — gồm *"Không cho kéo ngược"* |
| F | **Hạn bước tính theo NGÀY LÀM VIỆC, biết ngày lễ và buổi nghỉ nửa ngày** | [`engine.rs:303`](../../crates/platform-web/src/workflow/engine.rs#L303): nghỉ chiều thì hạn là 11:30 |
| G | **Leo thang tự động lên quản lý quy trình sau 2 ngày làm việc quá hạn**, đúng một lần mỗi lượt bước | [`cron.rs:73`](../../crates/platform-web/src/workflow/cron.rs#L73)–`:112` |
| H | **Tự lưu trữ phiếu đã kết thúc** theo số ngày cấu hình từng quy trình, có lý do lưu trữ | `tpl_options` `auto_archive_days`, [`cron.rs:19`](../../crates/platform-web/src/workflow/cron.rs#L19) |
| I | **Điều kiện theo NHÃN phiếu** (`tag`), ngoài theo trường và theo công thức | [`kit.rs:903`](../../crates/platform-web/src/workflow/kit.rs#L903), `wf_job_tags` |
| J | **Khóa tệp đang trình ký — admin cũng không xóa được** | `wf_locked_files`; ràng buộc `CLAUDE.md` mục 2 |
| K | **Luật tự động chạy DƯỚI DANH NGHĨA người lưu luật**, kiểm lại quyền mỗi lần chạy, **admin không tự vượt quyền thực thể** | Ghi chú đầu [`automation.rs:5`](../../crates/platform-web/src/automation.rs#L5)–`:12` |
| L | **Lọc khóa nhạy cảm khỏi payload / nhật ký / biến mẫu — 33 mẫu khóa** (mật khẩu, token, lương, CCCD, tài khoản ngân hàng…) | [`automation.rs:125`](../../crates/platform-web/src/automation.rs#L125) `is_sensitive` |
| M | **Sự kiện công dân / GPMB KHÔNG đọc lại đối tượng** (PII) — `table: ""` | [`automation.rs:98`](../../crates/platform-web/src/automation.rs#L98) `OBJECTS` |
| N | **Chạy thử luật chưa lưu** (đánh giá điều kiện + xem trước hành động, không ghi) | `POST /api/automation/test` |
| O | **Chạy lại ĐÚNG MỘT BƯỚC** của lần chạy hỏng | `retry_run` nhận `step` ([`automation.rs:1722`](../../crates/platform-web/src/automation.rs#L1722)) |
| P | **Webhook ra ký HMAC-SHA256; khóa ký không bao giờ lộ trong danh sách**, chỉ qua `/rules/{id}/secret` và có ghi nhật ký | `ACTIONS` + ghi chú đầu tệp |
| Q | **Tự dọn nhật ký thực thi cũ** (mặc định 180 ngày, sàn 30) | `purge_old_runs` ([`automation.rs:1755`](../../crates/platform-web/src/automation.rs#L1755)) |
| R | **Việc cần làm của bước có SLA giao việc riêng và chặn chuyển bước**, giới hạn 50 mục/lượt | `checklist_required`, `assign_sla_days`, [`extras.rs:159`](../../crates/platform-web/src/workflow/extras.rs#L159) |

---

## 6. Tôi tưởng là thiếu, kiểm lại thì KHÔNG

Mục này dài hơn thường lệ vì **giả thuyết giao việc sai ở phần cốt lõi**, và vì đây là phân hệ dễ kết
luận hụt nhất: ba phân hệ của ta chia nhau việc của hai phân hệ Base.

| # | Tôi (hoặc đề bài) định viết | Thực tế, đọc bằng mã |
|---|---|---|
| 1 | *"Process là tầng vận hành CÒN THIẾU; ta chưa có cơ chế tự xử lý khi một bước tắc"* | **Tầng đó đã có, ở `automation`**: `auto_runs` (status/reason/depth/trigger/retry_of/duration_ms), `GET /runs` lọc + đếm theo trạng thái, `POST /runs/{id}/retry` chạy lại **từng bước**, `notify_failure` báo quản trị **tự động**. Tìm trong `workflow.rs` thì ra "không có" — đúng cái bẫy quy tắc 3 |
| 2 | *"Quy trình của ta không tự chuyển bước được, phải lắp Process như Base"* | **`auto_jump`** ([`engine.rs:783`](../../crates/platform-web/src/workflow/engine.rs#L783)): phiếu vừa vào bước thì xét `config.jumps`, khớp điều kiện là tự nhảy, **tối đa 10 lần**, ghi lịch sử *"Tự chuyển bước theo điều kiện: …"*, `visit_results` có hẳn kết quả `auto`. **Base phải dựng một app riêng (Process) + access token + 2 transformer để làm đúng việc này** |
| 3 | *"Base Process tự chuyển tiếp nhiệm vụ khi QUÁ HẠN"* (nguyên văn đề bài) | **Không.** Cả 5 bài *"tự động chuyển tiếp"* của Process đều theo **SỰ KIỆN**: khi nhiệm vụ gốc hoàn thành · khi đề xuất được duyệt · bị từ chối · được xử lý · khi job vào giai đoạn (`jobIn`). **Tự bỏ bước khi quá SLA là của Base SERVICE**, không phải Process. Hai thứ khác nhau, đừng gộp |
| 4 | *"Điều kiện của ta chỉ so sánh trường, không có nhóm VÀ/HOẶC như Process"* | **`norm_cond_tree`** ([`kit.rs:885`](../../crates/platform-web/src/workflow/kit.rs#L885)): nhóm lồng nhau, `match` `all`/`any`, **tối đa 10 nhóm × 20 mục**, ba loại mục `field`/`expr`/`tag` |
| 5 | *"Điều kiện của ta không dùng được công thức"* | Loại mục **`expr`** parse bằng `parse_formula` và **kiểm từng mã trường tham chiếu có trong biểu mẫu không** ([`kit.rs:918`](../../crates/platform-web/src/workflow/kit.rs#L918)) |
| 6 | *"Bước của ta không có việc cần làm cố định như khối Service"* | `config.checklist` sinh sẵn khi vào bước ([`engine.rs:716`](../../crates/platform-web/src/workflow/engine.rs#L716)) và `checklist_required` **chặn chuyển bước** — đúng thông điệp lỗi Base *"There are 3 todos left uncompleted"* |
| 7 | *"Không có bước bắt buộc ký số như khối Chữ ký điện tử"* | `config.require_sign` ([`engine.rs:975`](../../crates/platform-web/src/workflow/engine.rs#L975)), nối sang `esign` |
| 8 | *"Không có khối Email"* | `email_rules` trong `tpl_options`, 4 sự kiện (`enter`/`done`/`failed`/`overdue`) × 4 nhóm người nhận × 9 biến mẫu ([`tpl.rs:74`](../../crates/platform-web/src/workflow/tpl.rs#L74)–`:77`). Gửi thật vẫn ở Node (`workflow/mail.rs` chỉ xếp hàng) |
| 9 | *"Không có webhook đầu vào khởi động luồng"* | `POST /api/public/automation/hooks/{id}` — nhưng **chỉ nhận `title` + `body`**, nên đây là *có một phần*, ghi ở khác biệt #13 |
| 10 | *"Không có SLA theo điều kiện như công thức thời hạn của Service"* | `config.sla_rules`: điều kiện → số ngày ([`engine.rs:292`](../../crates/platform-web/src/workflow/engine.rs#L292)). Khác Base ở chỗ **chọn số ngày**, không **tính** hạn |
| 11 | *"`automation` chỉ có 6 hành động"* (số cũ ở `DOI-CHIEU-LIEN-APP.md`) | **8** sau bản vá của phiên khác: thêm `create_workflow_job` và `create_request` ([`automation.rs:108`](../../crates/platform-web/src/automation.rs#L108)). Số 6 trong tài liệu cũ nay đã lạc hậu |

### Một chỗ phải ghi là THIẾU THẬT, dù nó nằm ngay cạnh mục 1

Hành động `workflow` (chuyển bước / đánh dấu thất bại) **đã khai báo nhưng chưa chạy được ở bản Rust**:
`unsupported()` trả lỗi cho mọi hành động ngoài `notify`, `create_task`, `create_record`, `chat`,
`create_workflow_job`, `create_request`, và `webhook` chỉ khi là `http://`
([`automation.rs:765`](../../crates/platform-web/src/automation.rs#L765)). Ghi chú đầu tệp nói rõ:
*"NỢ: `workflow` (cần `workflow.rs` mở hàm chuyển bước dùng chung) và webhook HTTPS (reqwest chưa bật
TLS) → 400."* Tức là **ở cổng Rust, luật "khi X thì chuyển bước phiếu quy trình" bị từ chối; chỉ Node
chạy được.** Đây là chỗ thiếu thật, và nó không mâu thuẫn với mục 2 ở trên: `auto_jump` nằm **trong
engine quy trình**, không đi qua `automation`.

### Phát hiện phụ: **bốn** bản công thức, không phải hai

> Đã kiểm xong, xem [BON-DONG-CO-CONG-THUC.md](BON-DONG-CO-CONG-THUC.md). Ca "`avg` với 0 tham số"
> nêu dưới đây **không xảy ra được**: cả hai tệp chặn `avg()` ngay khi phân tích.

`BON-DONG-CO-CONG-THUC.md` kết luận có **hai** động cơ công thức (`payroll`, `tables`) và không gộp
được. Đọc thêm hai tệp nữa thì thấy:

| Nơi | Bộ hàm | Dòng |
|---|---|---|
| `payroll/formula.rs` | **19 hàm**, có `THUE_TNCN`, tên tiếng Việt song song | (đo ở `DOI-CHIEU-PAYROLL.md`) |
| `requests/fields.rs` | **10 hàm**: `if`, `count`, `round`, `min`, `max`, `sum`, `avg`, `abs`, `ceil`, `floor` | [`:288`](../../crates/platform-web/src/requests/fields.rs#L288) bảng số tham số, `:381` phần tính |
| `workflow/kit.rs` | **cùng 10 hàm đó, bản sao thứ hai** | [`:115`](../../crates/platform-web/src/workflow/kit.rs#L115) `fn_arity`, `:374` phần tính |
| `tables` | — | (đo ở `BON-DONG-CO-CONG-THUC.md`) |

`requests` và `workflow` **trùng khít bộ hàm** — hai bản sao của cùng một động cơ, không phải hai động
cơ khác nhau. **Chưa kiểm** hai bản có khớp từng ca biên (làm tròn số âm, `avg` khi rỗng — `requests`
dùng `len().max(1)`, `workflow/kit.rs` dùng `len()` ⇒ **chia 0 khi không có tham số**: khác nhau thật
sự ở một ca). Đây là ghi nhận, **không** phải kết luận thay cho `BON-DONG-CO-CONG-THUC.md`.

---

## 7. Điều quan trọng nhất rút ra

**Base Service và Base Process không phải hai phân hệ ta thiếu. Chúng là hai lớp CÔNG CỤ DỰNG nằm
trên cùng những việc ta đã làm cứng.**

- `requests` của ta ≈ **một Service có sẵn hình dạng "đề xuất – phê duyệt"**.
- `workflow` của ta ≈ **một Service có sẵn hình dạng "chuỗi bước có hạn"**, cộng `auto_jump` làm
  việc của khối Điều kiện.
- `automation` của ta ≈ **toàn bộ Base Process**, kể cả nhật ký, thử lại và báo lỗi.

Khác biệt nằm ở **ai vẽ hình**. Base giao cho khách 11 khối Lego và một ô công thức trên mỗi dây nối;
ta giao cho khách một biểu mẫu khai báo bước, với **cơ cấu cơ quan, ngày làm việc, ngày lễ, số văn bản
và quyền hạn đã nối sẵn**. Đó là lý do cùng một việc *"gửi đề xuất, trưởng phòng duyệt, lãnh đạo Ban
duyệt nếu quá 50 triệu"*: trên Base là **tạo trường tuỳ chỉnh → kéo khối Điều kiện → kéo khối Duyệt →
cài chuyển đổi người duyệt**; trên CloneBase là **chọn `dept_head`, chọn `dept_leader`, đặt một `jump`
có điều kiện**.

Và có một điểm **Base mạnh hơn hẳn mà ta chưa đo thấy ở bất kỳ phân hệ nào trước đây**: **API công
khai ghi được**. Chín *(`[ĐÍNH CHÍNH 30/12: dòng :266 cùng tệp đã đo lại là 13 endpoint ghi + 1 xóa hàng loạt]`)* endpoint ghi của Service nghĩa là một hệ thống bên ngoài — kể cả phần mềm của
tỉnh, của Sở — **lái được phiếu đi hết quy trình mà không cần người mở trình duyệt**. Ta chưa công bố
cổng nào tương đương; webhook vào của `automation` chỉ nhận `title` và `body`. Với một cơ quan phải
nối sang hệ thống dùng chung của cấp trên, đây **không phải tiện nghi mà là điều kiện cần**.

Chỗ **đáng bán** của ta, ngược lại, không nằm ở lưu đồ mà ở **những thứ không vẽ được bằng khối**:
luật chạy dưới danh nghĩa người lưu luật và không cho admin vượt quyền thực thể, 33 mẫu khóa nhạy cảm
bị lọc khỏi mọi payload và nhật ký, sự kiện công dân/GPMB không đọc lại đối tượng, tệp đang trình ký
khóa xóa với tất cả mọi người. Base cho khách **tự dựng** một quy trình lộ dữ liệu; ta **không cho dựng**
ra nó.

---

## 8. Việc tiếp (ghi nhận, chưa làm)

- [ ] **Mở hành động `workflow` ở bản Rust** — `automation.rs` đang trả 400, chờ `workflow.rs` mở hàm
      chuyển bước dùng chung. Đây là **chỗ thiếu thật duy nhất trong nhóm "tầng vận hành"**, và nó
      chặn luật *"khi X thì chuyển bước phiếu quy trình"* ở cổng Rust.
- [ ] **Bật TLS cho `reqwest`** để hành động `webhook` chạy được với `https://` (hiện chỉ `http://`).
- [ ] **Thêm phép "nằm trong / không nằm trong"** vào `automation::OPS`; cân nhắc gộp bộ phép so sánh
      **ba nơi** đang lệch nhau (`automation` 10, `workflow/kit` 7, `requests/fields` 7). Chạm cả ba
      là chạm cổng đối chiếu Node↔Rust — **phải có phép thử hợp đồng trước**.
- [ ] **Phân loại mã lỗi cho `auto_runs.reason`** — Base có 21 mã có tên; ta có câu tiếng Việt tự do,
      nên không lọc hay thống kê theo loại lỗi được. Thêm cột `reason_code` là việc rẻ, lợi ngay cho
      màn nhật ký.
- [ ] **Hạn mức theo tần suất cho sự kiện nội bộ**, không chỉ `MAX_DEPTH = 3`: dây chuyền ngắn lặp
      nhanh hiện không bị chặn (Base chặn 100 đối tượng/phút).
- [ ] **Cho chọn đích thông báo khi luật chạy lỗi** — hiện cố định là nhóm `automation.manage` + admin.
- [ ] **Webhook đầu vào nhận được trường tuỳ chỉnh**, không chỉ `title`/`body` — điều kiện để một hệ
      thống ngoài khởi động được một quy trình có dữ liệu.
- [ ] **Quyết định có mở API ghi cho `requests`/`workflow` hay không.** Đây là câu hỏi cho HCTH, không
      phải việc kỹ thuật: mở thì nối được hệ thống cấp trên, nhưng mở một cổng ghi vào quy trình nội
      bộ là **mở rộng bề mặt tấn công** — cần bàn cùng ràng buộc `CLAUDE.md` mục 1 và 2 trước.
- [x] Đã kiểm hai bản sao công thức `requests/fields.rs` ↔ `workflow/kit.rs`, đã vá chỗ lệch Node.
      Việc gộp chờ HCTH quyết: [BON-DONG-CO-CONG-THUC.md](BON-DONG-CO-CONG-THUC.md) mục 6.
- [ ] **Chưa đo:** cú pháp bảng nhiều dòng trong mẫu in `.docx` của `requests`/`workflow` so với
      `${custom.<mã>.<chỉ số cột>}` của Base (khác biệt #12 đang ghi là *chưa rõ*, không phải *thiếu*).
