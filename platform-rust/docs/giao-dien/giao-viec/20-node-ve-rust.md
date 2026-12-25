# NHIỆM VỤ 20 — Rà nốt những gì còn rơi xuống Node (hoàn tất WAVE 8.4)

Kho `D:\code banqlda\CloneBase`.

    git -C "D:\code banqlda\CloneBase" worktree add -b be/not-rust "D:\code banqlda\CloneBase-nr" main

## Bối cảnh
Kiến trúc strangler-fig: cổng Rust phục vụ HTTP, tuyến nào Rust **chưa đăng ký** thì rơi xuống `fallback`
rồi chuyển tiếp sang Node (`main.rs` dòng ~469). Chủ trương WAVE 8.4: Rust phục vụ **100% đường nóng**,
Node chỉ còn làm worker nền (SSE, hàng đợi thư, hẹn giờ, bộ nhớ đệm cấu hình).
Chưa ai đếm xem hiện còn **bao nhiêu** tuyến đang rơi xuống Node.

## Việc
1. **Đếm cho ra con số thật.** Lấy toàn bộ tuyến Node khai trong `server/` (các `router.get/post/put/delete`),
   đối chiếu với tuyến Rust mount trong `crates/platform-web/src/main.rs` và các module. Lập bảng: tuyến nào
   Rust đã có, tuyến nào còn rơi xuống Node, tuyến nào Node có mà Rust không cần.
   Ghi ra `platform-rust/docs/song-song/CON-ROI-XUONG-NODE.md`.
2. **Chuyển về Rust** những tuyến thuộc đường nóng (người dùng bấm là gọi). Mỗi tuyến làm theo khuôn 5 bước
   ở `BAT-DAU-CHO-AI.md` §5: migration → service kiểm quyền → đăng ký thực thể per-object → `seed_perms`
   → routes **merge** (không nest).
3. **Giữ ở Node** đúng những gì WAVE 8.4 chừa lại: SSE (`/api/events`), hàng đợi thư, hẹn giờ, bộ nhớ đệm cấu hình,
   và `POST /api/meetings/{id}/guests/send` (cố ý để Node gửi SMTP — xem ghi chú trong `meetings/ext.rs`).
   Ghi danh sách này vào tài liệu để lần sau không ai chuyển nhầm.
4. **Sửa lại tài liệu đang nói sai.** `docs/song-song/doi-chieu-base-*.md` còn ghi nhiều tuyến là "Proxy-Node"
   trong khi Rust đã native từ lâu — đã biết sai ở `workflow` (thực tế chỉ còn 1 tuyến proxy:
   `POST /api/workflow/templates/{id}/print-templates`), `admin`, `booking`, `meetings`, `tables`.
   Chú thích trong mã cũng lạc hậu: `booking.rs` ~dòng 613 ghi "Hai đường dẫn main.rs còn gắn proxy" kèm
   `#[allow(dead_code)]` trên `routes_rest`, nhưng hàm đó đã được merge thật.

## Bẫy đã biết — đọc trước khi viết tuyến
- `int4` của Postgres → `i32` bên Rust.
- Thêm tệp `.sql` thì phải chạm `migrate.rs` mới được nhúng lại.
- Axum: khai route tĩnh **trước** `{id}`, và khai đủ phương thức — thiếu phương thức thì trả **405 chứ KHÔNG
  rơi xuống proxy**, nên tuyến coi như hỏng mà nhìn không ra.
- SQL động phải bọc `sqlx::AssertSqlSafe`.
- Thêm trường ở Rust mà Node không có → **GATE báo hỏng** ("extra key"). Khớp từng chữ, cùng tên cùng vị trí.

## Luật
- **Kiểm quyền 2 lớp** (per-request + per-object) cho mọi tuyến chuyển về. **Admin `*` KHÔNG vượt quyền**
  thực thể đã đăng ký. Tệp đang trình ký khóa xóa kể cả admin.
- Không được bỏ sót bước kiểm quyền mà bản Node đang làm — chép đủ, rồi đối chiếu bằng GATE.
- KHÔNG chạm `platform-rust/web/**` (các gói khác đang sửa), `.env`, `data/`, `data-demo/`. KHÔNG gọi 8080/8081.
- Mốc: Rust **23 + 286 đạt**; GATE phân hệ đã đụng phải `N/N cases passed`; hợp đồng không hỏng thêm ca nào.

`git push -u origin be/not-rust`. KHÔNG merge `main`.
Báo cáo: con số thật trước và sau, tuyến nào đã chuyển, tuyến nào cố ý giữ ở Node.
