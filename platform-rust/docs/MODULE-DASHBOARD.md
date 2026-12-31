# Module Bảng điều hành (dashboard) — WAVE 4

Mã: `platform-web/src/dashboard.rs`. Bảng riêng: `dash_boards`, `dash_board_shares` (migration 0023,
không đổi). Số liệu khác chỉ ĐỌC từ bảng phân hệ chủ quản.

## Phạm vi (ngang Node, 8/8 tuyến)
- `GET /api/dashboard`: công việc, đề xuất, quy trình theo bước, văn bản đến, lịch họp, nghỉ phép; kèm liên kết.
- `/widgets`, CRUD `/boards`, `/boards/{id}/data` (tính theo quyền người XEM).
- Nhật ký `audit_logs` + sự kiện `dashboard.board.created|updated|deleted` (`{id, actor_id}`).

## Kiểm quyền
- `dashboard.view` (phòng phụ trách) / `dashboard.view_all` (toàn Ban); khách chỉ khi được mở module.
- Danh sách đề xuất/văn bản/cuộc họp gọi lại `can_view` của phân hệ chủ quản.
- Bảng tùy chỉnh: chủ sở hữu hoặc người được chia sẻ; quản trị không vượt quyền.

## `my_work` (cập nhật 31/12)
**Tuyến lõi `home` đã bật** (`PORTED_CORE` có `home`) ⇒ Rust **tự tính tại chỗ** bằng
`core_home::blocks()` — đúng hàm phục vụ `GET /api/home/summary` — nên không còn gọi vòng sang Node
trên đường người dùng nhìn thấy. Quyền vẫn do **từng phân hệ tự kiểm theo chính người xem**
(`<module>/overview.rs::summary` nhận `&User` của người gọi), không phải quyền của chủ bảng.

**Chưa bật `home`** ⇒ giữ nguyên cách cũ: hỏi `GET /api/home/summary` của Node bằng cookie phiên
người xem; Node tắt/lỗi ⇒ `my_work: []` kèm `my_work_error`.

Hai đường phải cho **cùng một kết quả**. Bộ `dashboard` có phép buộc điều đó: *"Việc cần tôi xử lý
khớp đúng thẻ của trang chủ"* — so `my_work` với đúng các thẻ **không phải `kind: "info"`** của
`/api/home/summary` theo cùng một phiên, và **bắt buộc có ít nhất một thẻ** để phép so không "đạt
rỗng".

## Kiểm thử (14/12)
- `node tests/contract/run.mjs dashboard` (Node): 38/38. Bộ `core` trên Node: 177/177.
- Qua cổng Rust (`/api/dashboard*` → Rust, còn lại → Node): dashboard 38/38.
- `kiem-tuyen-gateway.mjs dashboard`: sạch. Unit test: 3/3.

## Lỗi LÕI cần lane Nền xử lý (ngoài phạm vi module)
1. Cổng không khởi động trên DB mới do Node tạo: `ADD COLUMN` trùng cột (migration 0006/0010/0011…).
   Kiểm thử phải bỏ cột trùng trên DB tạm.
2. `/api/auth/*` qua cổng không chạy được với bộ test (xem thêm `MODULE-DRIVE.md`).
3. Cổng chưa nhận mã truy cập API (Bearer): bật `dashboard` thì gọi API bằng mã bị 401
   (bộ `core` qua cổng: 152 đạt, 5 lỗi, đều do mã truy cập).
4. `auth_middleware` chưa chặn `must_change_password` / bắt buộc 2FA như Node.
