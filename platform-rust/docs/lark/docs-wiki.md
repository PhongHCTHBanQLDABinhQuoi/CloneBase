# Đặc tả thiết kế: Soạn thảo cộng tác & Kho tri thức cây (Lark Docs & Wiki)

> **Phân hệ:** `wiki` / mở rộng phần Tri thức của `news` & soạn thảo cộng tác (phân biệt với nghiệp vụ Văn thư NĐ 30 ở `docs`) · **Đích triển khai:** `platform-rust`  
> **Trạng thái đối chiếu:** Bổ sung trải nghiệm soạn thảo trực tuyến & kho tri thức (`kb`, `pages`, `library`, xác nhận đọc quy chế) đã đề cập trong `08-DOI-CHIEU-CHUC-NANG-CHI-TIET.md`.  
> **Ranh giới bảo mật:** Chỉ phục vụ tài liệu hướng dẫn, quy chế nội bộ, sổ tay quy trình, biên bản ghi nhớ non-PII. Tài liệu mật theo NĐ 30/2020 tiếp tục nằm riêng ở phân hệ Văn thư có kiểm soát dấu chìm & phân quyền chặt; không dùng Wiki để lưu dữ liệu công dân hoặc nhân sự nhạy cảm.

---

## 1. Bối cảnh & Mục tiêu nâng cấp

CloneBase hiện có Kho tri thức (`news/kb`) và Tài liệu dùng chung (`drive`), tuy nhiên việc soạn thảo hướng dẫn nội bộ, quy chế Ban QLDA, hoặc tài liệu dự án vẫn chủ yếu là tải tệp `.docx`/`.pdf` lên để tải về xem. Theo cảm hứng **Lark Docs + Lark Wiki**, bản Rust bổ sung không gian **Docs & Wiki** với các năng lực:
1. **Không gian Wiki dạng cây phân cấp (Wiki Spaces & Page Tree):** Tổ chức tài liệu theo Không gian (Sổ tay HCTH, Quy trình Kỹ thuật, Kho tri thức Đấu thầu) với cây trang con nhiều cấp ở thanh bên.
2. **Trình soạn thảo khối cấu trúc (`/` Slash Command & Embeds):** Hỗ trợ khối tiêu đề, danh sách kiểm tra (checklist), bảng dữ liệu nhúng, hộp cảnh báo (`callout`), và **nhắc `@` chèn thẻ liên kết sống** tới Công việc (`Tasks`), Đề xuất (`Requests`), hoặc Bảng dữ liệu (`Tables`).
3. **Bình luận gắn đoạn (Inline Comments) & Lịch sử phiên bản:** Chọn một đoạn văn bản để góp ý ngay bên lề phải (giống Lark Docs), theo dõi trạng thái *Đang góp ý / Đã giải quyết (Resolved)* và khôi phục bản lưu trước đó.
4. **Xác nhận đã đọc quy chế (Read Receipt):** Cho phép đánh dấu các trang quy chế/hướng dẫn bắt buộc để thống kê tỷ lệ viên chức đã đọc và xác nhận.

---

## 2. Điểm "Cảm hứng Lark" (Lark Docs & Wiki)

| Cơ chế Lark Docs & Wiki | Áp dụng cho Ban QLDA (`CloneBase`) |
|---|---|
| **Wiki Tree Sidebar + Breadcrumb** | Thanh cây trang thu gọn/mở rộng được theo Không gian (`Space`), kéo thả sắp xếp thứ tự trang, và mục lục tự động (Table of Contents) bên phải cho tài liệu dài. |
| **Block-based Content (`blocks_json`)** | Lưu nội dung dạng JSON khối cấu trúc thay vì HTML thô, giúp chống XSS triệt để, dựng mục lục tự động và nhúng khối sống (Live Table / Task Card / Meeting Summary). |
| **Inline Margin Comments** | Bình luận neo vào `block_id` cụ thể ở lề phải; hỗ trợ `@mention` đồng nghiệp và bấm *Đánh dấu đã xử lý* khi hoàn tất chỉnh sửa. |
| **Version Snapshots (Lịch sử sửa đổi)** | Tự động chụp phiên bản mỗi khi có thay đổi lớn hoặc người soạn bấm *"Lưu mốc phiên bản"*, xem lại ai sửa gì và khôi phục an toàn. |
| **Mandatory Read Acknowledgement** | Tích hợp yêu cầu *"Xác nhận đã đọc & nắm rõ quy chế"* ở cuối trang văn bản quy định nội bộ (kết nối sang đào tạo/quy chế). |

---

## 3. Luồng nghiệp vụ chi tiết

```mermaid
flowchart TD
    SP["1. Tạo Không gian Wiki (Phòng ban / Chuyên đề) & Phân quyền"] --> PG["2. Tạo Trang tài liệu (Khối văn bản + Nhúng Task/Table + Callout)"]
    PG --> REV["3. Góp ý & Chỉnh sửa (Inline Comment theo block_id + Lưu Snapshot)"]
    REV --> PUB["4. Xuất bản trang & Bật 'Yêu cầu xác nhận đã đọc' (nếu là quy chế)"]
    PUB --> READ["5. Thành viên đọc, tìm kiếm toàn văn & Bấm xác nhận đã đọc"]
```

---

## 4. Trường dữ liệu đề xuất

> Bảng mới đặt tiền tố `rs_` (non-PII, tương thích SQLite chung và PostgreSQL `JSONB`).

### 4.1. Không gian tri thức (`rs_wiki_spaces`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `INTEGER` / `BIGINT` | `PK AUTOINCREMENT` | ID không gian |
| `name` | `TEXT` | `NOT NULL` | Tên không gian (vd: "Sổ tay Quy trình Ban QLDA") |
| `slug` | `TEXT` | `NOT NULL UNIQUE` | Định danh URL |
| `visibility` | `TEXT` | `NOT NULL DEFAULT 'org'` | `org` \| `dept` \| `members` |
| `owner_id` | `INTEGER` / `BIGINT` | `NOT NULL` | Người quản lý không gian |
| `created_at` | `TEXT` / `TIMESTAMPTZ` | `NOT NULL` | Thời điểm tạo |

### 4.2. Trang tài liệu Wiki (`rs_wiki_pages`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `INTEGER` / `BIGINT` | `PK AUTOINCREMENT` | ID trang |
| `space_id` | `INTEGER` / `BIGINT` | `NOT NULL`, index | ID không gian chứa trang |
| `parent_id` | `INTEGER` / `BIGINT` | `NULL` | ID trang cha (cây phân cấp) |
| `title` | `TEXT` | `NOT NULL` | Tiêu đề trang |
| `blocks_json` | `TEXT` / `JSONB` | `NOT NULL DEFAULT '[]'` | Mảng khối nội dung chuẩn hóa (`heading`, `para`, `callout`, `checklist`, `embed`) |
| `require_ack` | `INTEGER` / `BOOLEAN` | `NOT NULL DEFAULT 0` | Bật nút "Xác nhận đã đọc quy chế" |
| `version` | `INTEGER` | `NOT NULL DEFAULT 1` | Số phiên bản hiện hành |
| `sort_order` | `INTEGER` | `NOT NULL DEFAULT 0` | Thứ tự trong cây |
| `updated_by` | `INTEGER` / `BIGINT` | `NOT NULL` | Người sửa cuối |
| `updated_at` | `TEXT` / `TIMESTAMPTZ` | `NOT NULL` | Thời điểm sửa cuối |
| `deleted_at` | `TEXT` / `TIMESTAMPTZ` | `NULL` | Xóa mềm (Thùng rác) |

### 4.3. Bình luận neo khối & Xác nhận đọc (`rs_wiki_comments`, `rs_wiki_acks`)

- `rs_wiki_comments`: `id`, `page_id`, `block_id`, `author_id`, `body`, `status` (`open` \| `resolved`), `created_at`.
- `rs_wiki_acks`: `(page_id, user_id)` PK, `version`, `acked_at`.
- `rs_wiki_revisions`: `id`, `page_id`, `version`, `blocks_json`, `editor_id`, `note`, `created_at`.

---

## 5. API đề xuất

| Method | Đường dẫn | Quyền kiểm tra | Mục đích |
|---|---|---|---|
| `GET` / `POST` | `/api/wiki/spaces` | Đăng nhập (lọc theo quyền xem space); Tạo space cần quyền `wiki.manage` | Danh sách và tạo Không gian Wiki. |
| `GET` | `/api/wiki/spaces/:sid/tree` | Thành viên xem được không gian | Trả về cây thư mục trang (`id`, `parent_id`, `title`, `sort_order`). |
| `GET` / `POST` | `/api/wiki/pages` | Quyền xem / biên tập không gian | Đọc hoặc tạo trang mới. |
| `PUT` / `DELETE` | `/api/wiki/pages/:pid` | Quyền biên tập trên trang/không gian | Lưu `blocks_json` (kiểm tra optimistic concurrency qua `version`), tự tạo revision hoặc xóa mềm. |
| `GET` / `POST` | `/api/wiki/pages/:pid/comments` | Quyền xem / bình luận | Đọc hoặc thêm bình luận gắn với `block_id`. |
| `POST` | `/api/wiki/comments/:cid/resolve` | Quyền biên tập hoặc tác giả | Đánh dấu bình luận đã xử lý. |
| `GET` | `/api/wiki/pages/:pid/revisions` | Quyền xem trang | Xem danh sách mốc lịch sử phiên bản và khôi phục. |
| `POST` | `/api/wiki/pages/:pid/ack` | Thành viên xem được trang | Ghi nhận người dùng đã đọc phiên bản hiện hành của trang quy chế. |

---

## 6. Ràng buộc bảo mật & Lưu ý triển khai Rust

1. **Chống XSS tuyệt đối:** Không lưu hay render HTML tự do; mọi khối trong `blocks_json` phải đi qua schema validator (chỉ cho phép các `block_type` định nghĩa sẵn và URL nội bộ hợp lệ ở khối `embed`).
2. **Kiểm soát xung đột ghi đồng thời:** Khi hai người cùng sửa một trang, `PUT /api/wiki/pages/:pid` kiểm tra `expected_version == current_version`; nếu lệch trả về `409 Conflict` kèm bản mới để tránh ghi đè mất nội dung.
3. **Không trộn với tài liệu mật NĐ 30:** Tài liệu có độ mật hoặc văn bản đi/đến pháp lý giữ nguyên ở phân hệ `docs`; Wiki chỉ dành cho tri thức nội bộ và quy chế dùng chung.
