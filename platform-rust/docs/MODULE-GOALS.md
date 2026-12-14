# Phân hệ goals (Mục tiêu/OKR) trên cổng Rust

- Rust phục vụ 16 tuyến lõi (`crates/platform-web/src/goals.rs`): meta, kỳ, mục tiêu, KR, check-in.
- Node vẫn phục vụ 11 tuyến ext: khóa cây, chia sẻ, đánh giá, bảng điểm, nhập/xuất Excel, liên kết công việc.
  Nhắc check-in định kỳ, đăng ký thực thể `goal` (bình luận, tệp) và nghe `task.status` cũng ở Node, chung CSDL.
- Sự kiện A3: `goal.created|updated|deleted`, payload `{id, type, actor_id}` (không kèm tiêu đề vì có mục tiêu hạn chế).
- Quyền `goals.manage` không tự gán cho vai trò nào (khớp `roleDefaults` Node).

## Kiểm thử
`node tests/contract/run.mjs goals` (chuẩn Node) hoặc thêm `--base <cổng Rust>`. Bộ `goals` không đụng SQLite.

Chạy qua cổng trên CSDL mới cần hai thao tác tạm (lỗi lõi, lane Nền): chèn dòng `_sqlx_migrations` cho
migration 6, 10, 11, 12 (trùng cột do Node đã tạo); đổi mật khẩu lần đầu của `admin` trực tiếp trên Node
(`/api/auth/login` của Rust trả shape khác Node).
