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

## `my_work`
Cổng Rust hỏi `GET /api/home/summary` của Node bằng cookie phiên người xem. Node tắt/lỗi ⇒
`my_work: []` kèm `my_work_error`. Khi bỏ Node phải port `summary()` của từng phân hệ.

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
