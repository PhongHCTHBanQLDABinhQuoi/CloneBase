# MODULE GPMB — Bồi thường, Giải phóng mặt bằng (WAVE 7, PII)

> Lane B · nhánh `module/gpmb` · 15/12/2026 · Nguồn Node: `server/modules/gpmb/` (22 tuyến, 4 tệp).
> **Tài liệu này chỉ chứa kiến trúc/nghiệp vụ — KHÔNG có dữ liệu người dân.** Test dùng dữ liệu tổng hợp tự sinh.

## Phạm vi
- Mã: `crates/platform-web/src/gpmb.rs` (dịch vụ, quyền 2 lớp, thực thể, seed, tuyến), `gpmb/cases.rs` (handler),
  `gpmb/config.rs` (danh mục/tham số mặc định).
- Migration: `0030_gpmb.sql` — 4 bảng `gpmb_cases / gpmb_owners / gpmb_case_steps / gpmb_payments` (`IF NOT EXISTS`,
  dùng chung `app.db` với Node, idempotent). Đã test-apply trên **bản sao** `app.db` và DB rỗng, chạy 2 lần: OK.
- Quyền: `gpmb.view`, `gpmb.manage`, `gpmb.finance`. Vai trò: `gpmb_officer` (view+manage), `ipm_finance` (view+finance),
  `director` (view+finance). **Không** gán cho `admin`.
- Thực thể per-object: `gpmb_case` (xem tệp hồ sơ = cán bộ trong phạm vi Tổ **hoặc** `gpmb.finance`; không bình luận,
  không đính kèm qua đường chung; admin KHÔNG vượt quyền).

## Bảo mật (lệnh thường trực #1 #2 #4)
1. **Admin `*` không tự có quyền module.** Mọi kiểm quyền qua `Access::has()` (đúng mã quyền), tuyệt đối không dùng
   `User::can` (cho admin đi qua). Test đơn vị `admin_wildcard_has_no_gpmb_perm`; contract: `admin` GET `/meta` → 403.
   Ngoại lệ DUY NHẤT giữ nguyên Node: `can_settings` (sửa danh mục/tham số, không chạm dữ liệu người dân) cho
   `gpmb.manage` **hoặc** admin.
2. **Hai lớp:** per-request (`gpmb.*`) + per-object (`in_scope` theo Tổ `TOBT1..4`/`team_dept_ids`, cán bộ phụ trách/người tạo
   luôn trong phạm vi; Tổ do mình quản lý). Cấu hình `restrict_team` tắt ⇒ không giới hạn Tổ.
3. **stripSensitive (từ WAVE 8.7 Node và Rust CÙNG luật — trước đó Rust chặt hơn, và biến thể đường dẫn lọt xuống Node
   là đường vòng; nay đầu ra dựng theo DANH SÁCH CỘT CHO PHÉP `CASE_OPEN_COLS`/`CASE_MONEY_COLS`, cột thêm sau mặc định ẩn):**
   - Người chỉ có `gpmb.view` hoặc ngoài phạm vi Tổ: danh sách KHÔNG trả `owners_text` (họ tên) và `address`; chi tiết trả
     chủ sử dụng dạng "Chủ sử dụng n" (không tên/CCCD/điện thoại/địa chỉ; chỉ `has_id_number`, `has_phone`), `house_no`,
     `street`, `address` bị rỗng; cờ `pii_hidden`/`owners_pii_hidden`.
   - Mọi ô chữ tự do (`note`, `assets_note`, `issue_note`, `handover_note`, `enforce_note`, `tdc_note`, `tdc_wish1..3`,
     `steps[].note`) chỉ trả cho người được xem danh tính; `plan_note` đi cùng nhóm tiền. Khu phố/phường giữ công khai.
   - Tìm `q` theo họ tên chủ, tên đường, số nhà chỉ khớp hồ sơ TRONG PHẠM VI danh tính của người tìm (`pii_scope_sql`);
     người khác chỉ tìm được theo mã hồ sơ và tờ/thửa.
   - Số tiền từng hồ sơ (`comp_*`, `payments`, `plan_total`, `paid_total`, `remaining`): chỉ `finance` hoặc cán bộ phụ trách trong
     phạm vi; ngược lại `comp_*=null`, `money_hidden=true`. Báo cáo tổng hợp: chỉ `finance` thấy `plan_total`/`paid_amount`.
   - Hai bản phải sửa CÙNG LÚC (`gpmb/cases.rs` ↔ `server/modules/gpmb/{catalogs,service,routes}.js`): Node còn phục vụ
     nhập/xuất Excel và là đích của mọi đường Rust chưa khai.
4. Nhật ký chỉ ghi MÃ hồ sơ (+ tên trường đã đổi), sự kiện `gpmb.case.updated` chỉ mang mã, thông báo không kèm tên/CCCD/điện thoại;
   không tham gia tìm kiếm toàn cục. Tệp gắn qua `/cases/{id}/files` (nhật ký không ghi tên tệp). Xóa tệp: chặn nếu tệp nằm trong
   `req_locked_files`/`wf_locked_files` (đang trình ký) kể cả quản trị.
5. Ghi (chi trả, tạo/sửa hồ sơ) tuần tự qua khóa nội bộ để giới hạn chi trả ≤ phương án và trùng mã/tờ-thửa không lọt song song.

## Tuyến (22)
Rust xử lý 18: `meta`, `cases` (GET/POST), `cases/{id}` (GET/PUT/DELETE), `steps/{key}`, `plan`, `payments` (POST) +
`payments/{pid}` (DELETE), `workflow`, `files` (POST) + `files/{fid}` (DELETE), `report`, `settings`, `settings/catalogs/{key}`
(PUT/DELETE), `settings/options`.
Chuyển Node qua cổng (`any(proxy_handler)`, không có bộ đọc/ghi .xlsx ở Rust; Node tự kiểm quyền như cũ): `import/template`,
`import/preview`, `import/commit`, `wf-jobs`; và `report?format=xlsx` (kiểm quyền xem ở Rust trước rồi chuyển).

## Kiểm thử
- `cargo test -p platform-web gpmb`: 10/10 (quyền không cho admin `*`, phạm vi Tổ, gating tiền/PII, tiến độ/quá hạn, CCCD...).
- `node platform-rust/scripts/kiem-tuyen-gateway.mjs gpmb`: Rust 18, nuốt nhầm 0, 405 0, xuống Node 4 — **sạch**.
- `tests/contract/ipm-gpmb` (suite chung ipm+gpmb) **qua cổng Rust (gpmb bật, ipm còn Node): 227/227**, log Rust không lỗi.
- Điều kiện chạy (CSDL tạm, lỗi lõi do lane Nền sở hữu): bỏ 39 cột trùng của migration 6/10/11/12 trên DB tạm do Node tạo;
  `/api/auth/*` đi thẳng Node. Dữ liệu thử là tài khoản/nhân sự tổng hợp do bộ test tự sinh trong thư mục tạm (đã xóa).

## Nền cần làm để bật (KHÔNG sửa trong nhánh này)
`main.rs`:
```rust
mod gpmb;
let gpmb_svc = gpmb::GpmbService::new(pg.clone());
if cfg.is_ported("gpmb") {
    gpmb::seed_perms(&pg).await?;
    for (n, e) in gpmb::entities(gpmb_svc.clone()) { registry.register(n, e); }   // gpmb_case
}
// ... khi mount:
if cfg.is_ported("gpmb") { app = app.merge(gpmb::routes_with(gpmb_svc)); }
```
rồi thêm `gpmb` vào `PORTED_MODULES`. Sau khi bật, **cấp quyền tường minh** (`gpmb_officer`/`ipm_finance`/`director`) — admin không tự có.

## Giới hạn đã biết
- Thẻ tổng quan (`summary`), móc bàn giao khi nghỉ việc/điều chuyển (`handover`) vẫn do Node chạy trên cùng CSDL.
- Node giữ bộ nhớ đệm `settings` trong tiến trình: sửa danh mục/tham số qua Rust, Node (chỉ các hook trên) thấy sau khi khởi động lại.
- Bước `seed` gán vai trò `gpmb_officer` cho nhân sự Phòng BT&PTQĐ là việc chạy-một-lần của Node, KHÔNG lặp lại ở Rust (tránh gán lại
  sau khi HCTH chủ động gỡ).
- Phiếu quy trình: kiểm quyền xem qua `WorkflowService::can_view` của Rust (chưa có nhánh ủy quyền như Node).
