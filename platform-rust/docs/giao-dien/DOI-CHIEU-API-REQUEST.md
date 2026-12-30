# Đối chiếu API Request: Base ↔ CloneBase

Đo 29/12/2026 từ `documenter.getpostman.com/view/1345096/SzzheyWQ`. Mỗi dòng dẫn nguồn.

## **10 endpoint** *(đính chính 30/12 từ con số 9 cũ)*, gốc `https://request.{{domain}}/extapi/v1/`

| Endpoint | Việc |
|---|---|
| `group/get` · `group/list` | Nhóm đề xuất (= "loại đề xuất") |
| `request/direct/create` | Tạo đề xuất **nhóm direct**: `approvers` đặt thẳng trong lời gọi |
| `request/create` | Tạo theo **nhóm cấu hình sẵn**: `group_id`, `direct_managers`, `custom_*` |
| `request/get` · `request/list` | Chi tiết; liệt kê (`group` nhận cả chuỗi `"direct"`) |
| `request/custom.table` | Chi tiết + **bảng trường tuỳ chỉnh** (endpoint riêng, y như Workflow) |
| `request/add.follower` | Thêm người theo dõi — **tối đa 20 người mỗi lần gọi**, quyền phụ thuộc "Advanced settings" của nhóm |
| `request/post/load` · `request/comment/load` | **Bài đăng** và **bình luận của bài đăng** |

Trạng thái: `pending`, `approved`, `rejected`, `overdue`.

## KHÁC BIỆT THẬT

### 1. Đề xuất "direct" — tự đặt người duyệt, KHÔNG cần loại cấu hình sẵn

Base có **hai đường tạo**: `request/create` (theo nhóm đã cấu hình) và
`request/direct/create` (**`approvers` đặt thẳng**, không nhóm nào cả). `request/list` còn
nhận `group="direct"` để lọc riêng chúng.

CloneBase (`requests/flow.rs:870`): mọi đề xuất **bắt buộc** có `type_id` —
`get_type(db, vi(r, "type_id")).await.ok_or_else(|| bad("Loại đề xuất đã bị xóa..."))`.
`grep direct\b` (trừ `direct_manager`) → **0 kết quả**. Không có đường tạo tự do.

**Vì sao đáng kể cho "cái bàn đa năng":** cơ quan mới cài xong, chưa ai cấu hình loại đề
xuất nào, thì ở Base vẫn trình ký được ngay — gõ tên người duyệt là xong. Ở CloneBase thì
phải chờ quản trị dựng loại trước. Đây là khác biệt **dùng được ngày đầu** hay không.

### 2. ~~Bài đăng + bình luận — lại thiếu, và giờ biết là THIẾU TOÀN NỀN TẢNG~~ *(đính chính 30/12 — đã có bình luận 1 tầng qua `core_comments`)*

> **Đính chính (xem [DOI-CHIEU-INSIDE.md](DOI-CHIEU-INSIDE.md) & [DOI-CHIEU-BASE-API.md](DOI-CHIEU-BASE-API.md)):**
> CloneBase **đã có** bảng đa hình `comments` (`0003_comments.sql`) + `core_comments.rs` phủ **31 loại
> thực thể**, gồm **`request`**. Phần còn khác chỉ là tầng *"bài đăng cha"* 2 tầng (`post/load` → `comment/load`).

`request/post/load` + `request/comment/load` giống hệt `job/post/load` +
`job/comment/load` của Workflow: hai tầng, `hid`, 10 bản ghi mỗi trang, `method` =
`page` | `prev`.

Nên **bài đăng/bình luận là mẫu chung của cả nền tảng Base**, không phải nét riêng của
Quy trình. CloneBase không có ở bất cứ phân hệ nào (xem `DOI-CHIEU-API-WORKFLOW.md`).
Ước lượng lại: đây không phải một chỗ thiếu, mà là **một tầng thiếu**.

## Tôi tưởng là thiếu, kiểm lại thì KHÔNG — lần thứ ba trong ngày

**`direct_managers`.** Base có tham số này ("required if group request require direct
managers"), tôi tưởng CloneBase không có khái niệm quản lý trực tiếp.

Kiểm `requests/flow.rs:16` — `APPROVER_TYPES` có **8 loại**:
`direct_manager` ("Quản lý trực tiếp của người đề xuất") · `dept_head` ("Trưởng phòng của
người đề xuất") · `dept_leader` ("Lãnh đạo Ban phụ trách phòng") · `director` · `user` ·
`users` · `role` · `flexible`

CloneBase **đã có**, và còn **nhiều hơn Base** — `dept_head` và `dept_leader` không thấy
trong API của Base.

## Khớp nhau

`custom_{input_key}` + datetime tách `-date`/`-time` — **y hệt Workflow**, nên đây là quy
ước chung của Base, không riêng app nào. ↔ CloneBase `req_data`.

`followers` ↔ `req_followers` · `group_id` ↔ `type_id` · bảng trường tuỳ chỉnh có đường
lấy riêng ↔ CloneBase cũng tách bảng riêng.

## Vụn nhưng đáng ghi

- **Dấu phân tách không nhất quán trong chính API của Base**: Workflow và Account dùng dấu
  phẩy; Request dùng **dấu cách** (`followers=anhtran caonguyen datkhuc`), riêng
  `add.follower` ghi "cách nhau bằng dấu phẩy hoặc dấu cách". Nếu làm cổng tương thích thì
  phải chấp nhận cả hai.
- `add.follower` **giới hạn 20 người mỗi lần gọi**. CloneBase chưa có giới hạn tương ứng —
  chưa kiểm có cần không.

## Việc tiếp

- [ ] Office (văn bản), HRM, Table API
- [ ] Tầng bài đăng/bình luận: ước lượng công sức, vì nó đụng mọi phân hệ
- [ ] Đường tạo đề xuất tự do (không cần loại)
