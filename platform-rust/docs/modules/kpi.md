# Module kpi (Đánh giá, xếp loại) — bản Rust

Mã: `crates/platform-web/src/kpi.rs` (kỳ, phiếu, sổ vi phạm, kiến nghị) + `kpi/{quarter,annual,products,util}.rs`.
Schema `0022_kpi.sql` (khớp Node, dùng chung `app.db`). Không thêm migration, không thêm thư viện.

- Ngang Node: 76/77 tuyến. Còn chuyển tiếp Node: `POST /api/kpi/products/catalog/import` (cần giải nén .xlsx).
- Xuất: CSV và `?format=xlsx` (bộ ghi .xlsx tối giản trong `kpi/util.rs`, ZIP không nén).
- Quyền 2 lớp: per-request `kpi.*` + per-object (`kpi_evaluation`, `kpi_violation`, phiếu năm, bảng sản phẩm).
- Tác vụ nhắc việc 08:00 vẫn do Node chạy; Rust có `POST /reminders/run` chạy tay.
- Sự kiện cầu A3 (payload: id, loại, `actor_id`): `kpi.period.*`, `kpi.evaluation.*`, `kpi.violation.*`,
  `kpi.quarter.*`, `kpi.appeal.*`, `kpi.annual.*`, `kpi.peer.saved`, `kpi.potential.updated`, `kpi.config.updated`,
  `kpi.catalog.*`, `kpi.product.*`. Chưa kiểm đầu nhận phía Node (test chạy với cầu TẮT).

## Kiểm thử (14/12)
- `cargo test -p platform-web kpi`: 9/9.
- `tests/contract/kpi`: Node đạt; `/api/kpi/*` qua cổng Rust 56/0.
- `tests/contract/kpi-goals` (chỉ kpi đi qua Rust, goals đi Node): 136/0 + smoke 9/0.
- `kiem-tuyen-gateway.mjs kpi`: 0 nuốt nhầm, 0 405.

Cách chạy qua cổng khi thử: cổng Rust không khởi động được trên DB mới do Node tạo (lỗi lõi đã biết, migration 6
`duplicate column name: dep_mode`), và `/api/auth/login` của Rust khác Node. Vì vậy bài thử tách tuyến: `/api/kpi/*`
vào Rust, còn lại vào Node, chung một `app.db` tạm đã gỡ các cột trùng trước khi Rust chạy migration.

## Nền cần làm
`kpi` đã mount sẵn trong `main.rs`; chỉ cần gộp nhánh. Không phải sửa `main.rs`.
