# w3 — Bình luận dùng chung (nhóm `comments`)

> **Đọc `platform-rust/docs/song-song/dot3/00-CHUNG.md` trước.** Mọi luật chung (bảo mật, GATE, không
> chạm cổng 8080/8081, không tự merge, không sửa `config.rs`) nằm ở đó và áp dụng đầy đủ cho gói này.

## Tuyến phải port

| # | Tuyến | Node |
|---|---|---|
| 1 | `GET /api/comments?entity=&entity_id=` | `server/core/routes.js:456` |
| 2 | `POST /api/comments` | `server/core/routes.js:459` |
| 3 | `PUT /api/comments/{id}` | `server/core/routes.js:463` |
| 4 | `DELETE /api/comments/{id}` | `server/core/routes.js:464` |

Luật thật nằm ở `server/core/services.js` → `comments.list` / `comments.remove`. **Đọc trước khi viết.**

## Vì sao gói này khả thi

`CON-ROI-XUONG-NODE.md` Phần F xếp `/api/comments/*` là bước 2 vì Rust **đã có sổ thực thể**
(`EntityRegistry`) — đúng thứ mà luật per-object của bình luận cần.

## Việc 1 — Port 4 tuyến, giữ nguyên hợp đồng

Trả **đúng** cấu trúc Node: `c.*`, `user_name`, `avatar_color`, `files[]`. Giữ nguyên thứ tự sắp xếp,
phân trang, mã lỗi.

## Việc 2 — Kiểm quyền 2 lớp (phần quan trọng nhất)

Bình luận là **xuyên module**: cùng một tuyến phục vụ bình luận của việc, của đơn thư, của hồ sơ nhân sự.
Vì vậy:

- **Xem** một bình luận ⇔ xem được **thực thể chứa nó**. Hỏi `EntityRegistry`, đừng tự suy theo tên bảng.
- **Xóa**: theo Node, chỉ **người viết** hoặc quyền `*` — nhưng người có `*` **còn phải xem được thực thể**.
  Thực thể nào khai `() => false` (vd `citizen`, `chat`) thì **từ chối kể cả quản trị**.
- **Sửa**: theo đúng Node (ai, trong bao lâu, có giới hạn không).

## Việc 3 — Bổ sung cờ `can_delete` theo từng bình luận

Đây là lỗi đang thấy trên giao diện, đã ghi ở `platform-rust/docs/giao-dien/THIEU-API.md`:
`GET /api/comments` **không trả `can_delete`**, nên `CommentsPanel.vue` tự so người đăng với người đăng
nhập → nút xóa **hiện cho người không đủ quyền** (bấm vào 403, trông như hỏng) và **bị giấu với người có
quyền**. Giao diện **không thể** suy đúng luật per-object ở trình duyệt.

- Thêm `can_delete` (boolean) cho **từng bình luận** trong `GET /api/comments`, tính bằng **đúng cùng một
  hàm** mà `DELETE` dùng để quyết — không viết lại luật lần hai (lệch là chắc chắn).
- `can_edit` nếu Node có luật sửa riêng.
- Xong thì cập nhật dòng tương ứng trong `THIEU-API.md` (ghi "đã có ở bản Rust, nhóm `comments`";
  **đừng xóa trắng** vì bản Node vẫn chưa có — giao diện còn chạy qua Node khi cờ tắt).

## Việc 4 — GATE

`platform-rust/scripts/ra/inputs/core-comments.jsonl` + ca trong `tests/contract/core`. Phủ cho được:
bình luận trên thực thể mình **không** xem được → 403/404 đúng như Node; xóa bình luận người khác;
quản trị `*` xóa bình luận trên `citizen` → **phải bị từ chối**.

## Hết việc thì dừng

Báo xong, đừng tự tìm việc ngoài 4 việc trên.
