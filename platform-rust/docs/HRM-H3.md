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
1. ~~**Đăng nhập qua cổng bỏ qua xác thực 2 lớp**~~ — **ĐÃ VÁ, gạch đi 29/12/2026 (lane 3 đợt 4, lane 1 chỉ ra).**
   WAVE 8.7 đã làm: `auth.rs:326-363` kiểm `users.totp_secret`, ghi một dòng `login_challenges` (hạn 5 phút)
   và trả `{twofa_required, challenge}` thay vì mở phiên; bước 2 ở `/api/auth/login/2fa`. Ngoài ra
   `gate_decision` (`auth.rs:191`) còn chặn phía máy chủ: tài khoản còn nợ **bật** 2FA thì mọi tuyến `/api/*`
   ngoài `/api/auth/*`, `/api/me/2fa/*` và `/api/me/security` đều bị từ chối (`MUST_SETUP_2FA`), có ca kiểm
   đơn vị ở `auth.rs:738-739`.
2. **Đổi mật khẩu bắt buộc — còn đúng MỘT NỬA.** `POST /api/auth/login` của Rust vẫn trả đối tượng **phẳng**
   (Node trả `{user}` hoặc `{challenge}`), nên client đọc `data.user.must_change_password` không thấy cờ —
   phần này còn thật, lane 1 đợt 4 đang xử lý. Nhưng vế **"route Rust cũng không chặn tài khoản còn cờ
   này" là SAI, đã gạch 29/12/2026**: `gate_decision` (`auth.rs:188`) trả `MUST_CHANGE_PASSWORD` cho mọi tuyến
   ngoài `/api/auth/*`. Chính nhánh này gây ra các ca 403 mà lane 1 đợt 4 gặp ở `hrm` và `ipm-gpmb`, nên
   nó có bằng chứng đo được chứ không chỉ đọc mã. Đây là lệch **hình dạng phản hồi**, không phải thiếu phép kiểm.
3. **Gateway không boot trên DB do Node mới tạo:** migration Rust `ADD COLUMN` trùng cột Node đã có
   (`duplicate column name: dep_mode`). Khi thử đã bỏ 39 cột trùng trên DB tạm trước khi bật gateway.

## Cần HCTH quyết
**Lương** (ngạch, bậc, hệ số, diễn biến lương, nội dung quyết định): hiện người quản lý phòng và `hrm.view_all`
xem được, đúng như Node và phần H2. Đề bài nêu "lương chỉ `hrm.manage`". Siết lại sẽ khác hành vi Node và giao diện.
