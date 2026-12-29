# Đối chiếu API Account: Base ↔ CloneBase

Đo 29/12/2026 từ `documenter.getpostman.com/view/1623302/T1Dv6u6m`. Mỗi dòng dẫn nguồn.

## 13 endpoint, gốc `https://account.base.vn/extapi/v1/`

Xác thực bằng **`access_token_v2`** — khác Workflow (`access_token`). Token theo từng app
và có đánh phiên bản.

| Endpoint | Việc |
|---|---|
| `users` | Mọi người dùng |
| `units` | Mọi nhóm ("Get All Groups (Units)") |
| `group/get` | Chi tiết nhóm **theo `path`** |
| `group/revoke` | Gỡ người khỏi nhóm, theo `username` + `network` (path) |
| `network/create` | Tạo nhóm: `path`, `name`, **`leader`** (bắt buộc), `about`, `users` |
| `network/members.add` | Thêm thành viên: `usernames` (phân tách `,` hoặc `;`), `network` (id) |
| `user/create` | `last_name`, `first_name`, `username`, `email`, `title` |
| `user/edit` | **formdata** — thêm `address`, `image` (tệp ảnh), `dob_day`/`dob_month`/`dob_year` |
| `user/deactivate` · `user/deactivate.multiple` · `user/reactivate.multiple` | Vô hiệu hoá / mở lại |
| `user/search.by.email` · `user/search.by.username` | Tìm người |
| `syslogs/get` | Nhật ký: `action` (vd `account.create`), `label` (vd `account.{id}`), `user`, `page` (50/trang) |

## Chi tiết quan trọng cho việc đa đơn vị HCTH vừa chốt

**Mọi endpoint của Workflow là `https://workflow.{{domain}}/...` — tên miền là BIẾN.**
Còn Account thì cố định `https://account.base.vn/...`.

Đọc thẳng ra: Base có **định danh tập trung** (một `account.base.vn`) và **các app chạy
theo tên miền của từng khách**. Đúng hình dạng mà HCTH mô tả: admin tổng ở trung tâm, dữ
liệu từng cơ quan tách riêng.

**Nhưng chưa chắc.** `{{domain}}` cũng có thể chỉ là `base.vn` / `base.com` theo vùng, chứ
không phải mỗi khách một tên miền. Tài liệu không nói rõ. **Ghi là nghi vấn, không phải
kết luận** — đúng bài học hôm nay. Muốn chắc thì phải xem một khách khác có tên miền khác
không; chưa kiểm được.

Thêm một điều chắc chắn: **Account API không có khái niệm "nhiều cơ quan"** — không
endpoint nào nhận mã cơ quan. Một access token là một khách. Tức Base **không** dùng kiểu
"chung CSDL rồi lọc theo `org_id`" (cách B). Việc này củng cố hướng đã chốt.

## Khớp nhau

| | Base | CloneBase |
|---|---|---|
| Xoá người dùng | **Không có** — chỉ deactivate / reactivate | `grep "DELETE FROM users"` → **0 kết quả** |
| Nhật ký | `action` + `label` = `account.{id}` | `audit_logs(action, entity, entity_id)` — cùng mô hình, tách 2 cột thay vì tách chuỗi |
| Cơ cấu tổ chức là cây | Nhóm lồng nhau theo `path` | `departments.parent_id` + `platform_core::scope::with_descendants` |

Nhật ký: CloneBase tách `entity` + `entity_id` thành hai cột, Base gộp thành chuỗi
`account.{id}` rồi phải tách khi đọc. **Cách của CloneBase gọn hơn**, không phải thiếu.

## Khác biệt thật

### Base gộp một khái niệm, CloneBase tách hai

Base: **một** thứ gọi là "network"/"group"/"unit" — vừa là sơ đồ tổ chức vừa là nhóm tuỳ
ý, phân biệt bằng `path`. Một `leader`.

CloneBase: **hai** thứ
- `departments` — cây: `parent_id`, `code`, **`head_user_id`, `deputy_user_id`,
  `leader_user_id`** (ba vai trò lãnh đạo, Base chỉ có một)
- `user_groups` — phẳng: `kind`, cho nhóm tuỳ ý

Không phải thiếu. CloneBase **giàu hơn** ở vai trò lãnh đạo, và tách bạch sơ đồ tổ chức
khỏi nhóm tạm.

### Định địa chỉ nhóm bằng `path` thay vì id

Base dùng đường dẫn người đọc được, xuất hiện ngay trên URL:
`account.base.vn/company/g/forfun` → path là `forfun`. Tài liệu nói thẳng điều này ở
`group/revoke`.

CloneBase dùng id số (`user_groups.id`), có thêm `departments.code` nhưng không bảo đảm duy
nhất hay phân cấp.

Chỉ thành vấn đề nếu làm cổng API tương thích Base. Ghi lại để khỏi quên.

### Hồ sơ người dùng

`user/edit` nhận **tệp ảnh đại diện** và ngày sinh tách ba tham số
(`dob_day`/`dob_month`/`dob_year`), gửi bằng `formdata` chứ không `urlencoded`.
Chưa đối chiếu với `hrm` của CloneBase — để lần sau, **không đoán**.

## Việc tiếp

- [ ] Request, Office, HRM, Table API
- [ ] Bộ cặp webhook liên-app, đối chiếu với `automation`
- [ ] Kiểm `{{domain}}` có thật là mỗi khách một tên miền không
