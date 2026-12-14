# Module requests (Đề xuất – Phê duyệt) — bản Rust

Mã: `crates/platform-web/src/requests.rs` + `requests/` (`util`, `fields`, `flow`, `http_req`, `http_list`, `http_types`).
Schema: `0005_requests.sql` (không thêm migration).

## Rust phục vụ
Loại đề xuất, biểu mẫu trường động (công thức, điều kiện AND/OR, bảng), lập / sửa / xóa / gửi / gửi lại,
duyệt / duyệt hàng loạt / từ chối / trả lại / chuyển tiếp / giao bước / bổ sung người duyệt / hủy / vô hiệu hóa,
thay người duyệt hàng loạt, liên kết, chuyển loại, nhãn, sao, người theo dõi, khóa tệp, thống kê + SLA, CSV.

## Chuyển tiếp Node (tuyến tường minh, cùng `app.db`)
`meta`, `flow-preview`, `types/load-base`, mẫu in Word, `export-group`, `table-parse`, `table-options`,
`{id}/esign`, `{id}/sign-approve`, `{id}/tasks`, mọi `format=xlsx`.
Lý do: cần bộ sinh docx/xlsx (chưa có thư viện nén trong `Cargo.toml`) hoặc gọi dịch vụ phân hệ khác.
Lịch SLA / nhắc hạn, bàn giao, thẻ tổng quan, tìm kiếm, tệp và bình luận vẫn do Node chạy.

## Quyền
Per-request `requests.types.manage` / `view_all` / `invalidate`; per-object thực thể `request`; phạm vi phòng
quản lý; vai trò luồng; ủy quyền (đọc `dl_delegations`). Tệp đang trình ký không mở khóa được, kể cả admin.

## Sự kiện A3
`request.created` (gửi lần đầu), `request.approved|rejected|returned` (như Node), thêm `request.draft_created`,
`request.updated`, `request.deleted`, `request.type.created|updated|deleted`.

## Khác biệt so với Node
- Thao tác ghi được tuần tự hóa bằng một khóa trong tiến trình gateway, không dùng giao dịch CSDL:
  lỗi ghi giữa chừng (đĩa đầy, DB bị khóa lâu) có thể để lại trạng thái dở dang.
- Hình dạng phản hồi đổi theo Node: `GET /api/requests` và `/types` trả **mảng** (bản Rust cũ trả
  `{requests}` / `{types}`).

## Việc cho Nền
- `workspace.html` còn đọc `j.requests` / `j.types` → đổi thành đọc mảng, nếu không tab Đề xuất ở `/app` trống.
- Gateway không khởi động được trên DB mới do Node tạo (migration trùng cột, xem `MODULE-DRIVE.md`).
