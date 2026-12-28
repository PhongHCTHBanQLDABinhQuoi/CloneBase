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
2. ~~**Đổi mật khẩu bắt buộc**~~ — **ĐÃ VÁ CẢ HAI VẾ, gạch đi 29/12/2026.** (Gạch lần đầu chỉ bỏ được vế
   sau; nay trên `origin/main` vế trước cũng hết đúng.) Nội dung cũ: login Rust trả đối tượng phẳng nên
   client không thấy `must_change_password`, và "route Rust cũng không chặn tài khoản còn cờ này".
   - **Vế hình dạng phản hồi — đã vá.** `POST /api/auth/login` nay trả **tập cha**: `auth.rs:409` bọc
     phản hồi qua `with_user_key` (`auth.rs:433`) — giữ nguyên các trường phẳng cho giao diện Vue, **thêm**
     khoá `user` lồng đúng hợp đồng Node, và `must_change_password` nằm trong đó. Nên
     `data.user.must_change_password` đọc được. `/api/auth/me` cũng đã bọc tương tự (`auth.rs:591`).
     Vế `{challenge}` trong ngoặc của nội dung cũ cũng đã có: `auth.rs:363` trả
     `{twofa_required, challenge}`.
   - **Vế "route Rust không chặn" — sai ngay từ đầu.** `gate_decision` (`auth.rs:188`) trả
     `MUST_CHANGE_PASSWORD` cho mọi tuyến ngoài `/api/auth/*`. Chính nhánh ấy gây ra các ca 403 ở `hrm`
     và `ipm-gpmb` đợt 4, tức có bằng chứng đo được chứ không chỉ đọc mã.

   Số dòng ở trên theo `git show origin/main:platform-rust/crates/platform-web/src/auth.rs` — tự kiểm được.
3. ~~**Gateway không boot trên DB do Node mới tạo**~~ — **ĐÃ XỬ LÝ, gạch đi 29/12/2026 (lane 1 + lane 3
   đợt 4, mỗi bên đo độc lập).** Nội dung cũ: migration Rust `ADD COLUMN` trùng cột Node đã có
   (`duplicate column name: dep_mode`), phải bỏ 39 cột trùng trên DB tạm trước khi bật gateway.
   Nay **không cần bỏ cột bằng tay nữa**: `platform-core/src/migrate.rs` không dùng
   `sqlx::migrate!().run()` mà tự quản `_sqlx_migrations`; khi áp một migration **chưa ghi nhận** mà
   gặp lỗi lành tính `"duplicate column name"` / `"already exists"` thì áp lại theo từng câu lệnh và bỏ
   qua đúng các lỗi đó (`is_benign`, `apply_tolerant`). Mọi lỗi khác vẫn nổi lên, checksum lệch vẫn bị từ
   chối `VersionMismatch`, và nhánh khoan dung chỉ đứng cho migration thuần DDL.
   **Đo được, không phải chỉ đọc mã:** `scripts/gate-mod.ps1` chạy đúng kịch bản mô tả ở trên — Node
   khởi động trước và tạo + gieo `app.db`, Rust khởi động sau trên **cùng** tệp đó, **không có bước bỏ
   cột trùng nào**. Kết quả ở mọi lượt đo của lane 3 (đêm 28/12, giờ địa phương): `rust.err.log` **rỗng**,
   `rust.log` ghi **52** dòng "đã áp migration" chạy thắng từ migration 1 (node core) tới 701 (goi7 du an dat
   dai) trong ~1,4 giây, **0** lần xuất hiện `dep_mode` hoặc `duplicate column`, cổng lên và phục vụ bình
   thường. Lane 1 đo ra cùng con số 52 và cùng dải 1–701 bằng bộ dựng môi trường riêng của họ.
   Cột `dep_mode` nay nằm ở bảng `task_projects` trong CSDL do Node tạo, Rust vẫn áp trọn migration lên đó.
   **Chưa truy được** bộ chạy khoan dung này có từ trước hay sau ngày 14/12 của tài liệu này, nên đừng
   ghi là "vá từ WAVE nào".

## Cần HCTH quyết
**Lương** (ngạch, bậc, hệ số, diễn biến lương, nội dung quyết định): hiện người quản lý phòng và `hrm.view_all`
xem được, đúng như Node và phần H2. Đề bài nêu "lương chỉ `hrm.manage`". Siết lại sẽ khác hành vi Node và giao diện.
