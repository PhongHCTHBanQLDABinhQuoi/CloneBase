# Đối chiếu API Workflow: Base ↔ CloneBase

Đo 29/12/2026 từ **tài liệu API công khai của Base**
(`documenter.getpostman.com/view/1345096/SWE84Hd1`), không phải từ giao diện.
Mỗi dòng dẫn nguồn. Không dòng nào do đoán.

## Toàn bộ bề mặt API Workflow của Base: **14 endpoint** *(đính chính 30/12 từ con số 12 cũ)*

Gốc: `https://workflow.{{domain}}/extapi/v1/...`, xác thực bằng `access_token` trong
thân yêu cầu, `Content-Type: application/x-www-form-urlencoded`.

| Nhóm | Endpoint | Việc |
|---|---|---|
| Job | `job/post/load` | Lấy **bài đăng** của phiếu, 10 mỗi lần, phân trang bằng `last_id` |
| Job | `job/comment/load` | Lấy **bình luận của một bài đăng** (`hid`), 10 mỗi lần, `method` = `page` \| `prev` |
| Job | `job/get` | Thông tin phiếu + quy trình, **todos, activities, files, stages** |
| Job | `job/custom.table` | Phiếu + quy trình + stages + **bảng trường tuỳ chỉnh** (endpoint RIÊNG) |
| Job | `job/create` | Tạo: `creator_username`, `username` (người nhận), `followers`, `workflow_id`, `name`, `content`, `tags`, `custom_*` |
| Job | `job/edit` | Sửa — **chỉ** `name`, `content`, `tags`, `custom_*` |
| Job | `job/next` | Chuyển bước: `mover_username`, `note`, `assignee`, `deadline-date`, `deadline-time`, `custom_*` |
| Job | `job/back` | Lùi: bắt buộc `stage_id` đích |
| Job | `job/fail` | Đánh hỏng: bắt buộc **`failed_reason_id`** |
| Jobs | `jobs/get` | Liệt kê, lọc `workflow_id`, `username`, `creator_username`, `q`, `status`, 9 mốc ngày, `limit` ≤ 500 |
| Workflow | `workflow/get` | Quy trình + **stages và form** |
| Workflow | `workflow/jobs`, `workflow/stages` | Phiếu theo quy trình; danh sách giai đoạn |
| Workflows | `workflows/get` | Liệt kê quy trình |

## Khác biệt THẬT, đã kiểm trong mã CloneBase

### 1. ~~Bài đăng + bình luận hai tầng — CloneBase KHÔNG CÓ~~ *(đính chính 30/12 — đã có bình luận 1 tầng qua `core_comments`)*

> **Đính chính (xem [DOI-CHIEU-INSIDE.md](DOI-CHIEU-INSIDE.md) & [DOI-CHIEU-BASE-API.md](DOI-CHIEU-BASE-API.md)):**
> câu cũ *"CloneBase không có bình luận ở bất cứ phân hệ nào"* là **SAI**. CloneBase có bảng đa hình
> `comments` (`0003_comments.sql`) + `core_comments.rs` phủ **31 loại thực thể**, gồm **`workflow_job`**.
> Phần còn khác chỉ là tầng *"bài đăng cha bọc bình luận"* (`post/load` → `comment/load`) 2 tầng.

Base: phiếu có **bài đăng** (`job/post/load`), và **bình luận lồng dưới từng bài đăng**
(`job/comment/load` nhận `hid` của một bài đăng). Hai tầng, 10 bản ghi mỗi trang.

CloneBase: `grep wf_posts|wf_comments` → **0 kết quả**; không bảng nào trong migrations.
Chỉ có `wf_history` — **nhật ký hoạt động**, không phải chỗ trao đổi.

Đây là tính năng **cộng tác**, không phải động cơ quy trình — nên nhìn trang cài đặt giai
đoạn cả ngày cũng không thấy. Chỉ API mới lộ ra.

### 2. Lý do thất bại: Base là DANH MỤC, CloneBase là văn bản tự do

Base: `job/fail` bắt buộc `failed_reason_id` (ví dụ `lhvfaeljfjcrqrhqdqyuvlakmamvlxyz`) —
tức có **danh mục lý do đăng ký sẵn**, chọn theo id. `note` chỉ là mô tả thêm.

CloneBase (`engine.rs:1092`): `fail(..., reason: &str, note: &str)` — `reason` là chuỗi tự
do, chỉ kiểm không rỗng.

Hệ quả: Base thống kê được "hỏng vì lý do gì, bao nhiêu lần"; CloneBase thì không, vì mỗi
người gõ một kiểu.

### 3. Hạn có GIỜ PHÚT, và đặt lúc chuyển bước

`job/next` nhận `deadline-date` (dd/mm/YYYY) **và** `deadline-time` (H:i), "required or not
by stage setting".

Hôm nay tôi làm `assign_sla_days` theo **NGÀY làm việc** (commit `85bffdc`) và đã nói rõ là
lệch với Base. **Đây là bằng chứng cứng cho chỗ lệch đó**: Base đến mức giờ phút.
Lý do kỹ thuật vẫn đúng (`Db` bọc transaction nên không gọi được `add_working_hours`),
nhưng giờ HCTH có số liệu để quyết có đáng sửa không.

### 4. Người được định danh bằng `username`, không phải id số

Mọi endpoint: `creator_username`, `username`, `mover_username`, `followers`, `assignee` —
đều là **chuỗi username**. CloneBase dùng `user_id` số.

Không phải thiếu, nhưng nếu làm cổng API tương thích Base thì phải ánh xạ username → id.

## Tôi tưởng là khác, kiểm lại thì KHÔNG khác

**`overdue`.** Base cho `status` nhận `{active, done, failed, overdue}`, thoạt nhìn như
`overdue` là trạng thái lưu sẵn còn CloneBase chỉ suy ra. Kiểm `jobs.rs:92`:

```rust
if tab == "overdue" { add("j.status = 'active' AND j.step_due_at < ?", ...) }
```

CloneBase lọc **y hệt ý nghĩa đó**, đặt cạnh các trạng thái thật. Chỉ khác cách trình bày.
**Không phải thiếu** — suýt nữa thành lần thứ bảy trong ngày tôi ghi nhầm.

## Khớp nhau

`job/next` ↔ `engine::forward` · `job/back` + `stage_id` ↔ `engine::back(to)` ·
`job/fail` ↔ `engine::fail` · trường tuỳ chỉnh `custom_{input_key}` ↔ `wf_data` ·
`tags` ↔ `wf_job_tags` · `followers` ↔ `set_followers` ·
form thuộc **quy trình** (không phải từng giai đoạn) ↔ `wf_fields` theo `template_id`.

Mô hình lõi khớp. Khác biệt nằm ở **cộng tác** (bài đăng/bình luận) và **danh mục**
(lý do thất bại).

## Việc tiếp

- [ ] Account API — dính thẳng việc đa đơn vị đang làm
- [ ] Request, Office, HRM, Table API
- [ ] Bộ cặp webhook liên-app, đối chiếu với `automation`
