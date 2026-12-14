# Module automation (Liên kết tự động) — bản Rust

Mã: `crates/platform-web/src/automation.rs`, bảng `0020_automation.sql`. 16/16 tuyến Node; mọi tuyến cần `automation.manage`.

## Phân vai Node / Rust
- **Nghe sự kiện:** vẫn ở Node (`onAny`). Sự kiện từ module Rust sang Node qua cầu nối (`INTERNAL_EVENT_SECRET`).
  Rust KHÔNG nghe để tránh chạy đôi. `meta.listen_mode` = `onAny` khi cầu nối bật, `none` khi tắt.
- **Chạy tay / chạy lại ở Rust:** `notify`, `create_task`, `create_record`, `chat`, `webhook` (chỉ `http://`).
  Chạy với quyền của người lưu luật.
- **Sự kiện CRUD luật:** `automation.rule.created|updated|deleted` (ngoài danh mục luật nên không kích hoạt luật).

## Nợ (trả 400 rõ ràng)
- Hành động `workflow` khi chạy tay/chạy lại: `workflow.rs` chưa mở hàm chuyển bước/thất bại cho module khác.
- Webhook `https://`: `reqwest` trong `platform-web/Cargo.toml` chưa bật TLS (file lõi — lane Nền).
- Hành động chạy tay ở Rust không phát sự kiện (`task.created`, `tables.record.created`): qua cầu nối sẽ mất
  chuỗi luật ⇒ mất chống vòng lặp. Node thì có.

## Kiểm thử (14/12)
- `cargo test automation` 8/8; `kiem-tuyen-gateway.mjs automation` sạch.
- `run.mjs automation` qua cổng (chỉ bật `automation`): thư mục `automation` 71/0. Cùng lệnh kéo theo
  `tables-automation` trên cùng máy chủ: 1 lỗi do lượt trước để lại quyền cho vai trò manager (Node thuần, máy chủ
  sạch: 247/0).
- Bật thêm `tables,tasks,chat`: 2 phép kiểm lỗi vì `GET /api/tasks/{id}` bản Rust không trả `source_type`
  (module tasks).

Cách chạy gate: `/api/auth/*` đi thẳng Node và đánh dấu migration 6, 10, 11, 12 trên CSDL do Node tạo
(hai lỗi lõi đã ghi ở `song-song/chat-wave3.md`).
