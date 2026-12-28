# KQ w7 — Thông báo (nhóm `notifications`)

Nhánh `core/w7`. Cờ bật: `PORTED_CORE=notifications` — **mặc định vẫn tắt**, chưa thêm vào `.env`.

## Đã port (6/6 tuyến)

`GET /api/notifications`, `/modules`, `/count`; `POST /read-filtered`, `/read-all`, `/{id}/read`.
Mã: `crates/platform-web/src/core_notifications.rs`. Không đổi lược đồ, không migration, không ghi nội dung ra log.
SSE `/api/events`, bộ đẩy thông báo và `/api/chat/presence` vẫn ở Node.

- **Chủ sở hữu:** mọi câu SQL kèm `user_id` của người gọi. Đánh dấu id của người khác (kể cả quản trị `*`) trả
  `200 {ok:true}` và không đổi CSDL — **Node không trả 403/404**, giữ nguyên như Node.
- **Mã truy cập API (Bearer):** chuyển nguyên yêu cầu sang Node (Node sở hữu phạm vi, giới hạn tần suất, nhật ký).
- **Phương thức khác** trên cùng đường dẫn rơi xuống Node, không trả 405.
- **Bảng phân hệ** (nhãn, thứ tự nạp, thứ tự xếp theo tiếng Việt) chép cứng trong tệp; phép thử
  `bang_phan_he_khop_voi_node` bắt lệch khi Node thêm/đổi phân hệ.

## Lệch so với Node

- Yêu cầu bị chặn trước xử lý (thiếu `X-Requested-With`, JSON hỏng): cổng Rust gửi thêm `Cache-Control: no-store`
  (lớp header chung của cổng), Node không gửi. Mã trạng thái và thân giống nhau.
- Lỗi CSDL trả `500 {"error":"Lỗi hệ thống"}`, Node trả thông điệp của thư viện SQLite.

## Kết quả GATE (28/12/2026)

| Cổng | Kết quả |
|---|---|
| (a) `ra-check core-notifications` | **63/71**; 8 ca còn lại đều chỉ lệch header `cache-control` nêu trên |
| (b) `core/notifications.mjs` qua cổng Rust, bật cờ | **41/41** |
| (b) `tests/contract/core` vào Node | **218/218** |
| (b) `tests/contract/core` qua cổng Rust, bật cờ | 189 đạt, **9 lỗi** (xem dưới) |
| (b) như trên, tắt cờ | 189 đạt, **9 lỗi** — cùng danh sách |
| (c) `build.ps1 test` | **428 qua, 0 lỗi**, 1 bỏ qua |

**Cổng (b) chưa 100% qua cổng Rust.** 9 ca lỗi nằm trong `api-test.mjs`, có cả khi tắt cờ, không thuộc gói này:

- 4 ca: xuất `.xlsx` (`?format=csv&as=xlsx`) của `meetings`, `delegation`, `booking/report`, `tasks`;
- 5 ca: mã truy cập API (Bearer) gọi phân hệ đã port (đọc, chỉ-đọc, miễn CSRF, nhật ký, giới hạn tần suất).

Lần chạy này bật đủ 29 phân hệ trong `PORTED_MODULES`, Node và Rust dùng chung `app.db`, cổng 9377/9378.

## Chạy lại

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File platform-rust\scripts\ra\seed-db.ps1
node platform-rust\scripts\ra\seed-notifications.js   # seed gốc không có thông báo nào
$env:PORTED_CORE='notifications'; $env:RA_EXE='<đường dẫn>\platform-web.exe'
powershell -NoProfile -ExecutionPolicy Bypass -File platform-rust\scripts\ra\ra-check.ps1 core-notifications
```

## Cần HCTH quyết

1. 9 lỗi có sẵn ở trên: giao lane nào sửa? Nếu hệ thật có dùng mã API hoặc xuất `.xlsx` thì nên xử lý sớm.
2. **Trước khi bật cờ** trên hệ thật, xem thêm một vấn đề chung của cổng đã báo riêng trong phiên (không ghi vào
   repo công khai).
