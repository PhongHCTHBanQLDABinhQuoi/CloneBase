# w6 — Tìm kiếm toàn cục + Tổng hợp trang chủ (nhóm `search`, `home`)

> **Đọc `platform-rust/docs/song-song/dot3/00-CHUNG.md` trước.** Mọi luật chung (bảo mật, GATE, không
> chạm cổng 8080/8081, không tự merge, không sửa `config.rs`) nằm ở đó và áp dụng đầy đủ cho gói này.

## Tuyến phải port

| # | Tuyến | Node | Nhóm cờ |
|---|---|---|---|
| 1 | `GET /api/search` | `server/core/routes.js:467` | `search` |
| 2 | `GET /api/home/summary` | `server/core/routes.js:495` | `home` |

Chỉ 2 tuyến, nhưng là **2 tuyến xuyên suốt mọi phân hệ** — đó là cái khó.

## Việc 1 — `GET /api/search` (tìm toàn cục)

Node gom kết quả từ nhiều phân hệ. Phải làm rõ **trước khi viết**:

- Tìm trong **những phân hệ nào**, bảng nào, cột nào?
- **Lọc quyền thế nào?** Đây là điểm sống còn: tìm kiếm toàn cục mà không lọc per-object thì **tên người
  dân, số CCCD, tiêu đề đơn thư mật sẽ hiện cho người không được xem**. Phải hỏi `EntityRegistry` cho
  **từng kết quả**, đúng như Node — và những thực thể Node **không** đưa vào tìm kiếm thì Rust cũng
  **không** được đưa vào.
- Giới hạn số kết quả mỗi nhóm, thứ tự xếp hạng, cách đánh dấu đoạn khớp (nếu có).

**Không "cải tiến" tìm kiếm.** Thêm một phân hệ vào phạm vi tìm = thay đổi ai thấy được gì = quyết định
của HCTH, không phải của gói này. Nếu thấy Node bỏ sót phân hệ đáng tìm thì **ghi đề xuất vào `KQ-w6.md`**.

## Việc 2 — `GET /api/home/summary` (thẻ tổng quan trang chủ)

- Node tổng hợp số liệu từ nhiều phân hệ (việc đến hạn, đơn chờ duyệt, tệp chờ ký, họp sắp tới…).
  Liệt kê **đúng** các khối Node trả, **đúng** tên trường, **đúng** cách đếm.
- Mỗi con số phải đếm **trong phạm vi quyền của người gọi** — tổng quan mà đếm cả việc người khác là
  rò rỉ thông tin, dù chỉ là con số.
- Đây là tuyến **chạy mỗi lần mở trang chủ**: nếu Node đếm bằng N truy vấn thì Rust đếm bằng N truy vấn
  tương đương; đừng gộp thành một truy vấn "thông minh" rồi lệch kết quả. Ưu tiên **đúng** trước **nhanh**.

## Việc 3 — GATE

`platform-rust/scripts/ra/inputs/core-search.jsonl` và `core-home.jsonl` + ca trong `tests/contract/core`.
**Bắt buộc có ca:**

- tìm một chuỗi khớp bản ghi **bí mật** bằng người **không** được xem → kết quả **không** chứa bản ghi đó
  (so với Node: phải giống hệt);
- tìm bằng chuỗi rỗng / 1 ký tự / ký tự đặc biệt SQL (`%`, `_`, `'`) → không lỗi, không rò;
- `GET /api/home/summary` bằng 2 người khác quyền → **từng con số** khớp Node cho **cả hai**.

## Hết việc thì dừng

Báo xong, đừng tự tìm việc ngoài 3 việc trên.
