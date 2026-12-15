# Phân hệ Tiếp công dân – Đơn thư (`citizen`) — bản Rust (WAVE 7, 15/12/2026)

Nhánh `module/citizen`. **Module PII nặng** (người khiếu nại/tố cáo: họ tên, CCCD, địa chỉ, SĐT).
Tệp: `0029_citizen.sql` (8 bảng `ct_*` + vai trò `citizen_officer`, nguyên văn DDL Node, `IF NOT EXISTS`),
`crates/platform-web/src/citizen/{mod,consts,schedules,receptions,petition,report,rest}.rs`.

## Kiểm thử (15/12/2026)
- `tests/contract/citizen` qua gateway Rust (`PORTED_MODULES=citizen`): **206/206** (gồm phần quét rò rỉ PII trong
  nhật ký, thông báo, công việc của DB).
- `node platform-rust/scripts/kiem-tuyen-gateway.mjs citizen`: Node 48 tuyến / Rust 44 + 4 tuyến Node, nuốt nhầm 0, 405 0 → **sạch**.
- `cargo test -p platform-web citizen::` 3/3: admin `*` không xem được đơn/lượt tiếp; che CCCD/danh tính; tính hạn ngày làm việc.
- Cách chạy qua gateway trên DB do Node tạo vẫn cần 2 đường vòng của **lỗi lõi Nền** (xem `MODULE-DRIVE.md`): đánh dấu
  migration 6/10/11/12 đã áp trên DB **tạm**; `/api/auth/*` chuyển Node.

## Phân quyền (nghiêm, KHÔNG nới)
- Per-request: kiểm `perms` **trực tiếp** (`has()`), KHÔNG dùng `User::can` ⇒ **admin `*` không có quyền module**
  (chỉ riêng cấu hình `config` admin được, khớp Node `rbac.can`). 5 quyền: `citizen.view|receive|handle|manage|denunciation`.
  Mặc định: `citizen_officer` đủ 5; `director` view+handle+denunciation; các vai trò khác không có.
- Per-object: `citizen_petition`, `citizen_reception`, `citizen_template` đăng ký vào `EntityRegistry`
  (`can_comment`/`can_attach` luôn `false` — tệp tải qua `/api/citizen/...`).
- Che dữ liệu nhạy cảm: danh tính người tố cáo / bản ghi `confidential` chỉ với `citizen.denunciation` hoặc người vào sổ;
  CCCD đầy đủ chỉ với `receive`/`manage`, còn lại `********1234`; tìm kiếm theo họ tên/CCCD không suy ra danh tính bản ghi mật.
- Nhật ký hệ thống (`audit_logs`), thông báo, công việc chỉ ghi **số vào sổ/loại/hạn** — không họ tên, địa chỉ, CCCD, nội dung đơn.
  Phiếu quy trình không chép dữ liệu công dân; đơn tố cáo không tạo phiếu quy trình.

## Còn chuyển sang Node (cùng CSDL, không phải lỗi) — `[~]`
- Tệp đính kèm (`POST /petitions|receptions/{id}/files`, `DELETE /files/{fid}`), mẫu văn bản `.docx`
  (`/templates*`, `/petitions/{id}/docdata|docx/{kind}`), xuất `.csv/.xlsx` (`/receptions|petitions|reports/export`): chuyển Node
  qua proxy (Node tự kiểm quyền 2 lớp trên cùng phiên; lớp `gate` Rust đã chặn khách/hết hạn/chưa đổi mật khẩu).
- `PUT /config` và tra cứu công khai `/api/public/citizen/*` (mặc định TẮT): Node giữ bộ nhớ đệm `settings`
  (ghi từ Rust làm đệm Node lệch) — Rust chỉ đọc cấu hình (`GET /config`).
- `POST /petitions/{id}/workflow` (phiếu quy trình 3A/3B): Rust kiểm quyền/điều kiện, việc tạo phiếu do Node.
- Tác vụ nhắc hạn 07:30 hằng ngày, hook `summary`/`handover`, sự kiện `citizen.petition.created`: vẫn do Node chạy.
  Rust có sẵn `POST /jobs/deadlines` (chạy tay) và tạo công việc xử lý bằng cách ghi thẳng bảng `tasks`.

## Lane Nền cần làm để bật (`main.rs`)
```rust
mod citizen;
let citizen_svc = citizen::CitizenService::new(pg.clone());          // cạnh các service khác
if cfg.is_ported("citizen") {
    citizen::seed_perms(&pg).await?;
    for (n, e) in citizen::entities(citizen_svc.clone()) { registry.register(n, e); }
}
if cfg.is_ported("citizen") { app = app.merge(citizen::routes_with(citizen_svc.clone())); }
```
Sau đó thêm `citizen` vào `PORTED_MODULES`. Cấu hình `settings['citizen.config']` đọc trực tiếp từ bảng `settings`.
