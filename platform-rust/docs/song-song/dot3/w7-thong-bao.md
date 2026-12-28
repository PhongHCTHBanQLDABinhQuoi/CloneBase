# w7 — Thông báo (nhóm `notifications`)

> **Đọc `platform-rust/docs/song-song/dot3/00-CHUNG.md` trước.** Mọi luật chung (bảo mật, GATE, không
> chạm cổng 8080/8081, không tự merge, không sửa `config.rs`) nằm ở đó và áp dụng đầy đủ cho gói này.

## Tuyến phải port (6 tuyến)

| # | Tuyến | Node |
|---|---|---|
| 1 | `GET /api/notifications` | `server/core/routes.js:391` |
| 2 | `GET /api/notifications/modules` | `server/core/routes.js:406` |
| 3 | `POST /api/notifications/read-filtered` | `server/core/routes.js:413` |
| 4 | `GET /api/notifications/count` | `server/core/routes.js:418` |
| 5 | `POST /api/notifications/read-all` | `server/core/routes.js:421` |
| 6 | `POST /api/notifications/{id}/read` | `server/core/routes.js:425` |

## Ranh giới phải giữ: ĐỌC ở Rust, ĐẨY vẫn ở Node

Theo WAVE 8.4, Node là worker nền. Gói này port **phía đọc/đánh dấu đã đọc** (6 tuyến trên — rất nóng vì
giao diện poll liên tục). **KHÔNG đụng:**

- `GET /api/events` (SSE) — Node giữ mọi kết nối thời gian thực;
- bộ **đẩy** thông báo (nơi sinh ra bản ghi thông báo) — vẫn ở Node;
- `GET /api/chat/presence` — bắt nguồn từ SSE, cố ý giữ Node.

Hệ quả bạn phải xử lý: **Rust đọc cùng một bảng mà Node đang ghi vào.** Vì vậy:

- Đọc **đúng** lược đồ bảng Node dùng, không thêm cột, không đổi kiểu, **không** chạy migration đổi bảng
  thông báo. Cần cột mới thì **dừng và ghi vào `KQ-w7.md`** — đổi lược đồ bảng mà Node đang ghi là hành
  động dễ gãy, để HCTH quyết.
- Đánh dấu đã đọc ở Rust phải để Node (và SSE) thấy ngay — cùng bảng, cùng cột, cùng giá trị.

## Việc 1 — Port 6 tuyến

- `GET /api/notifications`: phân trang, lọc theo phân hệ / đã-đọc, **thứ tự**, và **chính xác** các trường
  (`id`, phân hệ, tiêu đề, liên kết, thời điểm, đã đọc…). Nội dung thông báo có thể chứa tên người và
  trích yếu đơn thư — **không ghi nội dung ra log**.
- `GET /api/notifications/count`: giao diện gọi tuyến này **liên tục**. Phải khớp con số Node **tuyệt đối**
  (lệch 1 là người dùng thấy chấm đỏ không mất đi). Đếm theo đúng điều kiện Node đếm.
- `GET /api/notifications/modules`: danh sách phân hệ có thông báo + số lượng từng phân hệ.
- `POST /{id}/read`, `/read-all`, `/read-filtered`: khớp **bộ lọc** mà `read-filtered` nhận, và khớp
  **cái gì được trả về** sau khi đánh dấu (số bản ghi? danh sách? rỗng?).

## Việc 2 — Kiểm quyền

Chỉ **chủ nhân** thông báo mới đọc/đánh dấu được. `POST /api/notifications/{id}/read` với `id` của người
khác → phải bị từ chối **đúng mã lỗi như Node** (403 hay 404 — Node trả gì thì Rust trả nấy; 404 còn kín
hơn, nhưng **không tự đổi**). Quản trị `*` **không** đọc hộ thông báo người khác.

## Việc 3 — GATE

`platform-rust/scripts/ra/inputs/core-notifications.jsonl` + ca trong `tests/contract/core`.
**Bắt buộc có ca:**

- đánh dấu đã đọc thông báo **của người khác** → bị từ chối, và CSDL **không đổi** (bước `"db": true`);
- `count` trước và sau `read-all` → khớp Node ở **cả hai** thời điểm;
- `read-filtered` với bộ lọc rỗng, bộ lọc một phân hệ, bộ lọc phân hệ không tồn tại;
- Node **ghi** một thông báo mới trong khi cờ `notifications` đang bật ở Rust → Rust đọc ra ngay
  (kiểm được bằng cách chèn bản ghi qua đường Node rồi gọi `count` ở Rust).

## Hết việc thì dừng

Báo xong, đừng tự tìm việc ngoài 3 việc trên. **Đừng** port SSE.
