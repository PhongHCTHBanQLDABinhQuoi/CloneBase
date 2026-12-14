# HRM H3 — Hồ sơ nhân sự trên Rust (nhánh `module/hrm-h3`, 14/12/2026)

## Đã port
| Tệp | Nội dung |
|---|---|
| `platform-web/src/hrm/h3.rs` | loại hợp đồng, lý do nghỉ việc, trường tùy chỉnh, vị trí việc làm + định biên, người phụ thuộc, đề xuất cập nhật, quy định tự cập nhật |
| `platform-web/src/hrm/h4.rs` | loại giấy tờ, giấy tờ (kể cả tải hàng loạt, nhắc hạn), quyết định nhân sự, tạm nghỉ, báo cáo biến động |

Không thêm migration (bảng đã có trong `0013_hrm.sql`). Không đụng `main.rs`, `PORTED_MODULES`, giao diện.

## Còn ở Node (qua proxy)
Mẫu văn bản `.docx` (`templates`), nhập Excel, mọi `?format=xlsx`, bàn giao nhân sự. Tác vụ hằng ngày
(áp dụng quyết định 07:00, nhắc việc 07:45/07:50) do bộ lập lịch Node chạy.

## Quyền (không nới so với Node)
- Trường nhạy cảm, người phụ thuộc, giấy tờ, duyệt đề xuất: chính chủ hoặc người có **đúng** `hrm.manage`; admin `*` không tự có.
- Đề xuất: người không có quyền xem nhạy cảm chỉ thấy `***`; trường tùy chỉnh không tra được coi là nhạy cảm.
- `/people` luôn bỏ trường nhạy cảm.

## Khác Node (chặt hơn)
Duyệt đề xuất và áp dụng quyết định "giành" bản ghi trước, hai lượt song song không ghi trùng.

## Sự kiện cầu A3
`hrm.change_request.decided`, `hrm.decision.applied` (không kèm giá trị trường, không kèm hệ số lương).

## Kiểm thử
`tests/contract/hrm` qua cổng Rust (`--base`, `PORTED_MODULES=hrm`, Node upstream, dữ liệu seed tạm): **275/275**.
Bước `inproc.mjs` chỉ dành cho Node nên bị bỏ qua. `kiem-tuyen-gateway.mjs hrm`: 65 tuyến Rust, 0 nuốt nhầm, 0 405.
Unit test `hrm`: 5/5.

Để dựng được môi trường thử trên DB trống phải chỉnh **DB thử** (xem hai mục đầu dưới đây).

## Việc cần lane Nền xử lý
1. ⚠️ **Đăng nhập qua cổng bỏ qua xác thực 2 lớp:** `auth.rs::login` không kiểm `users.totp_secret` (Node có bước 2).
2. **Đổi mật khẩu bắt buộc:** login Rust trả đối tượng phẳng (Node trả `{user}` hoặc `{challenge}`), client không thấy
   `must_change_password`; theo mã đọc được, route Rust cũng không chặn tài khoản còn cờ này.
3. **Gateway không boot trên DB do Node mới tạo:** migration Rust `ADD COLUMN` trùng cột Node đã có
   (`duplicate column name: dep_mode`). Khi thử đã bỏ 39 cột trùng trên DB tạm trước khi bật gateway.

## Cần HCTH quyết
**Lương** (ngạch, bậc, hệ số, diễn biến lương, nội dung quyết định): hiện người quản lý phòng và `hrm.view_all`
xem được, đúng như Node và phần H2. Đề bài nêu "lương chỉ `hrm.manage`". Siết lại sẽ khác hành vi Node và giao diện.
