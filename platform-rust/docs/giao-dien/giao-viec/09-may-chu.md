# NHIỆM VỤ 9 — Vá 10 thiếu sót MÁY CHỦ (Rust + Node, không phải giao diện)

Kho `D:\code banqlda\CloneBase`. Máy chủ Rust/Axum ở `platform-rust/crates/platform-web/src/`,
worker nền Node ở `server/`. **KHÔNG chạm `platform-rust/web/**`** — 6 nhiệm vụ khác đang sửa giao diện.

    git -C "D:\code banqlda\CloneBase" worktree add -b fix/may-chu-dot2 "D:\code banqlda\CloneBase-mc2" main

## Việc, theo thứ tự ưu tiên
1. **`GET /api/auth/me` không trả danh sách phân hệ được dùng** (bản Node trả `nav`), cũng không trả
   `is_guest` / `allowed_modules` — nên tài khoản khách bị giới hạn phân hệ **vẫn thấy đủ menu**, bấm
   vào mới 403. Lõi Rust đã tính sẵn ở `rbac::guest_allowed_modules` nhưng không lộ ra.
   Đã ghi `docs/giao-dien/THIEU-API.md`. **Cẩn thận: bản Rust trả JSON PHẲNG còn Node trả `{user, nav}`
   — đừng đổi hình dạng sẵn có, chỉ thêm trường.**
2. **`onboarding`**: `GET/POST /api/onboarding/items/{iid}/form` luôn trả 400 "Module Hồ sơ nhân sự chưa
   sẵn sàng" (`onboarding.rs:1399–1413`) ⇒ nút "Điền biểu mẫu" là nút hỏng.
3. **`hrm`**: `GET /api/hrm/people/{uid}` trả `leave: null` cố định (quỹ phép thuộc `timeoff`, chưa nối);
   **bàn giao nhân sự** chưa có tuyến Rust nào.
4. **`docs`**: mạch Tài liệu → Ký điện tử chưa có tuyến.
5. **`delegation`**: xuất `.xlsx` thật (hiện Node chỉ xử lý `csv`; giao diện đã bỏ nút Excel hỏng).
6. **`assets`**: trường tùy biến cho tài sản.
7. **`kpi`**: `periods_list` (`kpi.rs:1936`) **chưa kiểm quyền** mà giao diện hiện tab "Kỳ đánh giá" cho
   mọi người; `GET /api/kpi/meta` trả cứng `modules:{tasks:false,…}`.
8. Viết bộ GATE cho `drive` và `ipm` (`platform-rust/scripts/ra/inputs/` hiện chưa có hai tệp này).
9. Sửa lại cho đúng `docs/song-song/doi-chieu-base-*.md`: còn ghi nhiều tuyến là "Proxy-Node" trong khi
   Rust đã native (workflow chỉ còn 1 tuyến proxy thật; booking, meetings, admin, tables đều đã native).
10. Chú thích lạc hậu: `booking.rs` ~dòng 613 ghi "Hai đường dẫn main.rs còn gắn proxy" + `#[allow(dead_code)]`
    trên `routes_rest`, nhưng hàm này đã được merge thật.

## Luật bắt buộc
- **Kiểm quyền 2 lớp** (per-request + per-object). **Admin `*` KHÔNG vượt quyền** thực thể đã đăng ký.
  Tệp đang trình ký khóa xóa kể cả admin. Mục 7 là SIẾT quyền, không được nới.
- **Không rò dữ liệu cá nhân.** Mục 1 và 3 chạm vùng nhân sự: chỉ trả cờ quyền và danh sách phân hệ,
  không trả thêm trường cá nhân nào.
- **Rust và Node phải khớp nhau.** GATE ghi hành vi Node làm chuẩn rồi so bản Rust: **thừa một trường ở
  Rust là GATE báo hỏng** ("extra key"). Thêm trường ở đâu thì thêm ở CẢ HAI bản, cùng tên, cùng vị trí.
  Lưu ý `platform-rust/scripts/ra/orig-node.ps1` chốt cứng đường dẫn kho chính, nên GATE chạy trong
  worktree sẽ so với bản Node CŨ — chỉ chạy GATE sau khi hợp nhất, hoặc báo lại để phiên điều phối chạy.
- KHÔNG chạm `.env`, `data/`, `data-demo/`. KHÔNG gọi cổng 8080 / 8081 (hệ thống THẬT).

## Kiểm (bắt buộc)
Từ `platform-rust`, PowerShell:
    powershell -NoProfile -ExecutionPolicy Bypass -Command ".\build.ps1 check -p platform-web --tests"
    powershell -NoProfile -ExecutionPolicy Bypass -Command ".\build.ps1 test -p platform-core -p platform-web"
Mốc hiện tại: **23 + 286 đạt, 0 lỗi, 1 bỏ qua** — đừng làm tụt.
Bộ kiểm thử hợp đồng: `node tests/contract/run.mjs <phân hệ> -j 2`. Mốc toàn hệ thống 4276 đạt / 11 hỏng
(11 lỗi có sẵn: admin 1, assets 2, timeoff-attendance 8) — đừng làm hỏng thêm.
GATE: `platform-rust\scripts\ra\ra-check.ps1 <phân hệ>` (xóa `scripts\ra\seed` trước, đặt `$env:RA_EXE`).

## Xong thì
Commit tiếng Việt không dấu, tách theo mục, `git push -u origin fix/may-chu-dot2`. KHÔNG merge vào `main`.
Báo cáo: mỗi mục đã làm / bỏ lại (vì sao), tệp:dòng, kết quả từng phép kiểm.
