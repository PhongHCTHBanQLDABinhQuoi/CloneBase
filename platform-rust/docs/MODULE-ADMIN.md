# Phân hệ `admin` (Rust) — trạng thái 15/12 (nhánh `module/admin`)

Mã: `crates/platform-web/src/admin.rs`. Không thêm bảng nên **không có migration 0029**.

## Phạm vi
- **Rust:** tài khoản (liệt kê/tạo/sửa/khóa/đặt lại mật khẩu/xóa mềm), phòng ban, chức danh, vai trò + quyền,
  đọc cấu hình, ngày lễ (CRUD + nhiều năm), nhập/hàng loạt/đặt lại 2FA, phiên, nhật ký, lịch sử đăng nhập (33 tuyến).
- **Chuyển thẳng Node:** ghi cấu hình (Node đệm cấu hình trong bộ nhớ), biểu trưng,
  SMTP, sao lưu, mã API, webhook, bàn giao, sử dụng, tài khoản dịch vụ, yêu cầu Bearer,
  xuất CSV/XLSX (34 tuyến). Đây là parity một phần, chưa phải port đủ.
- Chặt hơn Node: chỉ quản trị hệ thống được gán/gỡ vai trò `admin` hoặc khóa tài khoản `admin`.

## Kiểm (15/12)
- `cargo test admin::tests`: 4/4. `kiem-tuyen-gateway.mjs admin`: sạch.
- Bộ mới `tests/contract/admin` và bộ sẵn có `tests/contract/core`. Node chuẩn: admin đạt (2 lỗi đã biết của Node: hr đổi được email tài khoản quản trị; khai báo hàng loạt nhận ngày không có thật), core 177/177.
- **Tách tuyến** (`/api/admin/*` qua Rust, còn lại gồm đăng nhập vào Node): admin đạt, core 158/158, `inproc-test.js` bị bỏ qua.
  Có shim kiểm thử đổi hash tài khoản vừa tạo sang scrypt để Node đăng nhập được.

## GATE CHƯA ĐẠT: hai việc của lane Nền
1. Cổng không khởi động trên CSDL do Node tạo (migration 0006 `duplicate column name: dep_mode`).
   Khi kiểm đã đánh dấu migration là đã áp, chỉ trên CSDL tạm.
2. `/api/auth/login` (và cần soát `/me`) của Rust trả khác Node (`{user:…}`) nên chạy toàn bộ qua cổng thì
   client không đổi được mật khẩu lần đầu, mọi API trả 403.

Lưu ý khi bật: Rust băm Argon2id, Node chỉ đọc scrypt; đăng nhập phải do Rust phục vụ.
Cổng Rust cần biến môi trường `DEFAULT_PASSWORD` (cùng giá trị với Node), thiếu thì tạo tài khoản trả 503.

## Nền gắn vào `main.rs`
```rust
mod admin;
// sau news::seed_perms
admin::seed_perms(&pg).await?;
// cạnh các registry.register
registry.register("user", std::sync::Arc::new(admin::UserEntity(pg.clone())));
// khu mount (sau khi có `state`)
if cfg.is_ported("admin") { app = app.merge(admin::routes_with(state.clone())); }
```
