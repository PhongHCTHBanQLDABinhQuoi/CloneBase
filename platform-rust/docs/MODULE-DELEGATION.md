# Phân hệ Ủy quyền (delegation) — trạng thái gate WAVE 5

**Kết luận: CHƯA đạt GATE, chưa bật.** Mã mới trong `delegation.rs` chưa được biên dịch (build bị dừng do máy thiếu bộ nhớ).

## Kiến trúc
- `crates/platform-web/src/delegation.rs`, bảng `dl_delegations` (migration 0009, không thêm migration).
- 6 tuyến: GET/POST `/api/delegation`, GET `/meta`, `/current`, `/{id}`, POST `/{id}/cancel`. Không có sửa/xóa; hủy đóng vai trò xóa.
- `?format=csv|xlsx`, nhắc hiệu lực, thẻ tổng quan, `ctx.delegation` vẫn ở Node.
- Lớp `gate` riêng của module: tài khoản hết hạn 401; khách, chưa đổi mật khẩu 403 (`AuthUser` chung không chặn).
- Sự kiện A3: `delegation.created`, `delegation.cancelled` (id, actor_id, principal_id, delegate_id).

## Đã kiểm
- `node tests/contract/run.mjs delegation` trên Node: 38/38.
- `kiem-tuyen-gateway.mjs delegation`: 6/6 tuyến Rust, 0 nuốt nhầm, 0 lỗi 405.

## Còn lại
1. `.\build.ps1 build -p platform-web` và `.\build.ps1 test -p platform-web delegation`.
2. Chạy Node (8081, `DATA_DIR` trống, `SEED_DEMO=true`) + Rust (`DATABASE_URL` trỏ `app.db` đó, `PORTED_MODULES=delegation`), rồi
   `node tests/contract/run.mjs --base <cổng Rust> --db <app.db> delegation`.
3. Đạt 100% thì ghi `GATE delegation đạt` vào HANG-DOI.

## Lưu ý cho Nền
- Cổng Rust chỉ đọc cookie phiên: mã truy cập API (Bearer) sẽ nhận 401 khi bật phân hệ.
- Chưa kiểm yêu cầu bắt buộc 2FA (`MUST_SETUP_2FA`) mà Node có; nên xử lý ở `auth.rs` cho mọi phân hệ, cùng với khách và đổi mật khẩu.
