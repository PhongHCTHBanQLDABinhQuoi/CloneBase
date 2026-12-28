# w4 — Tệp đính kèm dùng chung (nhóm `files`)

> **Đọc `platform-rust/docs/song-song/dot3/00-CHUNG.md` trước.** Mọi luật chung (bảo mật, GATE, không
> chạm cổng 8080/8081, không tự merge, không sửa `config.rs`) nằm ở đó và áp dụng đầy đủ cho gói này.

## ⚠️ Gói nhạy cảm nhất đợt này

Tuyến tệp phục vụ **cả hồ sơ công dân và tài liệu trình ký**. Sai luật ở đây là **lộ PII** hoặc **xóa mất
tệp đang trình ký**. Đọc hết `server/core/files.js` trước khi viết dòng Rust đầu tiên.

## Tuyến phải port

| # | Tuyến | Node |
|---|---|---|
| 1 | `POST /api/files` | `server/core/routes.js:431` |
| 2 | `GET /api/files?entity=&entity_id=` | `server/core/routes.js:443` |
| 3 | `GET /api/files/{id}` | `server/core/routes.js:448` |
| 4 | `DELETE /api/files/{id}` | `server/core/routes.js:449` |

## Ba luật BẮT BUỘC giữ nguyên (lệnh thường trực §2)

1. **Thực thể tự quyết xóa.** Thực thể khai `canDeleteFile` thì **chính nó** quyết; quản trị `*`
   **KHÔNG vượt** (vd `citizen`, `chat` khai `() => false`).
2. **Tệp đang trình ký khóa xóa KỂ CẢ ADMIN** (`isFileLocked`). Không có ngoại lệ, không có cờ bỏ qua.
3. **`canViewFile` cho hồ sơ bí mật.** `citizen/mod.rs` còn TODO chỗ này và đang dựa vào Node:
   *tệp của bản ghi bí mật chỉ người được xem danh tính mới tải được*. Khi port `GET /api/files/{id}`
   **phải cài đúng luật này ở Rust**, nếu không bật cờ `files` là lộ hồ sơ công dân.

Nếu không chắc một luật nào trong ba luật trên: **dừng, ghi vào `KQ-w4.md`, đừng đoán.**

## Việc 1 — Port 4 tuyến

- `GET /api/files` trả: `id, original_name, mime, size, created_at, uploaded_by, uploaded_by_name`
  (đúng tên, đúng kiểu).
- `GET /api/files/{id}` trả **nhị phân**: khớp `Content-Type`, `Content-Disposition` (tên tệp tiếng Việt
  phải mã hóa đúng), `Content-Length`, hành vi `Range` nếu Node có.
- `POST /api/files`: giới hạn kích thước phải **khớp Node**. Lưu ý bẫy đã ghi ở `THIEU-API.md`:
  axum mặc định `DefaultBodyLimit` 2 MB trong khi Node nhận 5 MB — phải đặt rõ, đừng để mặc định.
- `DELETE /api/files/{id}`: xóa mềm như Node (`softDelete`), không xóa cứng.

## Việc 2 — Bổ sung cờ `can_delete` + cờ khóa trình ký

Cùng một lỗi giao diện như bình luận, ghi ở `THIEU-API.md`: `AttachmentsPanel.vue` không có cờ nên hiện
nút xóa sai người. Thêm vào `GET /api/files`:

- `can_delete` (boolean) theo **từng tệp**, tính bằng **đúng hàm** mà `DELETE` dùng;
- cờ cho biết tệp **đang bị khóa vì trình ký** (tên trường tự đặt cho rõ, ghi vào `KQ-w4.md`) để giao diện
  nói được lý do thay vì báo 403 trống.

## Việc 3 — GATE (khắt khe hơn các gói khác)

`platform-rust/scripts/ra/inputs/core-files.jsonl` + ca trong `tests/contract/core`. **Bắt buộc có ca:**

- tải tệp của bản ghi **bí mật** bằng người **không** được xem danh tính → phải bị từ chối;
- quản trị `*` xóa tệp của `citizen` → **phải bị từ chối**;
- xóa tệp **đang trình ký** bằng admin → **phải bị từ chối**;
- tải lên tệp 1 MB, 4 MB, 6 MB → so **đúng** ranh giới của Node.

Không có đủ 4 ca này thì **chưa được báo xong**.

## Hết việc thì dừng

Báo xong, đừng tự tìm việc ngoài 3 việc trên.
