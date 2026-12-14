# Phân hệ Tuyển dụng (`recruit`) — bản Rust (WAVE 4, 14/12/2026)

Nhánh `module/recruit`. Tệp: `0028_recruit.sql` (16 bảng `rc_*`, nguyên văn schema Node), `recruit.rs`,
`recruit/plan.rs`, `recruit/campaign.rs`.

## Kiểm thử
- `node platform-rust/scripts/kiem-tuyen-gateway.mjs recruit`: Node 78 tuyến / Rust 78, nuốt nhầm 0, 405 0.
- `tests/contract/recruit-training` (bộ sẵn có, phủ recruit + training) qua gateway với `PORTED_MODULES=recruit`:
  **249/249**. Phần training trong bộ chạy ở Node.
- `cargo test -p platform-web recruit::`: admin `*` không xem được hồ sơ ứng viên.
- Khi chạy qua gateway trên CSDL do Node tạo phải dùng 2 đường vòng cho lỗi lõi đã ghi ở `MODULE-DRIVE.md`
  (bỏ cột trùng trên CSDL **tạm**; chuyển `/api/auth/*` sang Node). Lỗi lõi này chưa sửa.

## Phân quyền
Hồ sơ ứng viên: chỉ đúng quyền `recruit.manage` (admin `*` không tự có) và hội đồng của đợt; hội đồng không thấy
điện thoại, email, địa chỉ, ghi chú. Thực thể per-object: `rc_candidate`, `rc_campaign`, `rc_plan`.

## Còn chuyển sang Node (cùng CSDL, không phải lỗi)
Xuất và nhập `.xlsx`; chuyển người trúng tuyển kèm `onboarding_template_id`. Tác vụ ẩn danh hằng ngày
`recruit.retention` và hook summary/search/portal/handover vẫn do Node chạy.

## Khác bản Node
- Duyệt đề nghị, chuyển người trúng tuyển, thông báo kết quả có chốt trạng thái chống bấm hai lần.
- Tài khoản tạo mới băm Argon2id (đăng nhập qua gateway).
- Sự kiện A3: thêm `recruit.{plan,request,campaign,candidate,schedule}.*` (chỉ id), giữ `recruit.result.announced`,
  `recruit.hired`. Danh mục con (vòng, vị trí, tiêu chí, lý do) không phát sự kiện.

## Lane Nền cần làm để bật (`main.rs`)
```rust
mod recruit;
// trước khi dựng AppState (cạnh các service khác):
let recruit_svc = recruit::RecruitService::new(pg.clone());
if cfg.is_ported("recruit") {
    recruit::seed_perms(&pg).await?;
    for (n, e) in recruit::entities(recruit_svc.clone()) { registry.register(n, e); }
}
// khối mount:
if cfg.is_ported("recruit") { app = app.merge(recruit::routes_with(recruit_svc)); }
```
Sau đó thêm `recruit` vào `PORTED_MODULES`.
