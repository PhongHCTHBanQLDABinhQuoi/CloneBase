# w2 — Danh bạ + Ảnh đại diện (nhóm `directory`, `avatars`)

> **Đọc `platform-rust/docs/song-song/dot3/00-CHUNG.md` trước.** Mọi luật chung (bảo mật, GATE, không
> chạm cổng 8080/8081, không tự merge, không sửa `config.rs`) nằm ở đó và áp dụng đầy đủ cho gói này.

## Vì sao gói này đi đầu

Đây là nhóm **rủi ro thấp nhất**: chỉ-đọc, tự chứa, không gắn SSE/thư/cache. `CON-ROI-XUONG-NODE.md`
Phần F xếp nó là bước 1 của lộ trình. Bạn cũng là phiên **dựng bộ đồ nghề GATE cho lớp lõi** để 5 phiên
sau dùng lại.

## Tuyến phải port (bản Node là chuẩn)

| # | Tuyến | Node | Nhóm cờ |
|---|---|---|---|
| 1 | `GET /api/directory/users` | `server/core/routes.js:323` | `directory` |
| 2 | `GET /api/directory/departments` | `server/core/routes.js:348` | `directory` |
| 3 | `GET /api/directory/positions` | `server/core/routes.js:359` | `directory` |
| 4 | `GET /api/avatars/{id}` | `server/core/routes.js:293` | `avatars` |

## Việc 1 — Danh bạ (3 tuyến)

Đây là **bộ chọn người** dùng ở hầu hết màn hình (giao việc, trình ký, mời họp, ủy quyền), nên sai một
trường là hỏng nhiều chỗ cùng lúc.

- Đọc kỹ Node: tham số lọc (`q`, phòng, chức vụ, trạng thái nghỉ việc?), **thứ tự sắp xếp**, phân trang
  (có `size`/`page` không, mặc định bao nhiêu), và **chính xác danh sách trường** trả về cho mỗi người.
- Trả **đúng** các trường đó. Đặc biệt chú ý: có trả `avatar_color` không, có trả email/điện thoại không
  (nếu Node **không** trả thì Rust cũng **không** được trả — đó là PII).
- Ai được gọi: đăng nhập là đủ, hay cần quyền? Theo đúng Node.

## Việc 2 — Ảnh đại diện (1 tuyến)

`GET /api/avatars/{id}` trả **ảnh nhị phân**, không phải JSON. Phải khớp: `Content-Type`,
`Cache-Control`/`ETag` (nếu Node có), hành vi khi không có ảnh (404? ảnh mặc định? chuyển hướng?),
và kích thước/biến thể nếu Node hỗ trợ tham số.

## Việc 3 — `GET /api/hrm/meta` (tuyến còn thiếu, ghi ở `THIEU-API.md`)

Giao diện HRM đang **mượn** cờ `can_manage` của `GET /decisions` và `can_review` của `GET /changes` để
hiện/ẩn thẻ Danh mục, Giấy tờ, nút quản lý vị trí. Hãy thêm tuyến `GET /api/hrm/meta` trả cờ quyền
**cấp phân hệ** (đặt trong module `hrm` đã port, **không** thuộc nhóm lõi nào, không cần cờ `PORTED_CORE`).

- Cờ phải tính **từ máy chủ** theo đúng luật quyền 2 lớp, không suy ở trình duyệt.
- Xong thì **xóa dòng hrm tương ứng trong `platform-rust/docs/giao-dien/THIEU-API.md`** và ghi 1 dòng
  trong `KQ-w2.md` nói FE nay dùng được cờ nào.
- **KHÔNG sửa `web/src/`** trong gói này (giao diện là việc của Antigravity ở đợt khác) — chỉ cung cấp
  tuyến và ghi chú.

## Việc 4 — Bộ đồ nghề GATE cho lớp lõi (5 phiên sau dùng lại)

- Viết `platform-rust/scripts/ra/inputs/core-directory.jsonl` và `core-avatars.jsonl` theo chuẩn ở
  `00-CHUNG.md` §5a.
- Nếu `tests/contract/core` chưa có ca cho danh bạ/ảnh đại diện thì **viết thêm**.
- Ghi vào `KQ-w2.md` một mục ngắn **"Cách chạy GATE cho nhóm lõi"** (lệnh thật bạn đã chạy, bẫy đã gặp)
  để w3…w7 khỏi dò lại.

## Hết việc thì dừng

Báo xong, **đừng tự tìm việc ngoài 4 việc trên**.
