# Module drive (Tài liệu) — bản Rust

Mã: `crates/platform-web/src/drive.rs`, schema `0015_drive.sql` (khớp Node, dùng chung `app.db`).

## Phạm vi
- Ngang bề mặt API Node: không gian, thư mục/tệp/phiên bản, di chuyển, thùng rác, chia sẻ, hạn mức, yêu thích,
  gần đây, sao chép cây, khóa mềm, tài liệu soạn thảo, sửa .txt/.md/.csv, **xuất .docx**.
- **Tải lên cả thư mục** (31/12) — `POST /api/drive/folders/path`, **tuyến riêng của bản Rust**
  (Node không có). Nhận `path` dạng `BaoCao/2026/quy1` (chính là `webkitRelativePath` của trình
  duyệt) và tạo **hoặc dùng lại** từng cấp, rồi trả `id` của thư mục lá để giao diện tải từng tệp
  vào đó bằng `POST /api/drive/files` sẵn có. Khác `POST /api/drive/folders` ở đúng một điểm:
  **dùng lại** thư mục trùng tên thay vì đổi thành "A (2)" — nếu không, mỗi tệp trong cùng một thư
  mục sẽ sinh ra một cây mới. So khớp tên **không phân biệt hoa thường**. Chặn đường dẫn rỗng,
  `..`, và quá 10 cấp. Quyền do `resolve_container` kiểm (phải có quyền THÊM ở gốc).
  *Nửa còn lại của dòng 586 trong danh mục khoảng cách — tải **về** dạng nén đã có sẵn
  (`GET /api/drive/zip`); phần chọn thư mục trên trình duyệt là việc giao diện.*
- Lịch dọn thùng rác 02:40 (`DISABLE_JOBS=true` để tắt).
- Quyền 2 lớp: per-request (`drive.org.manage`, `drive.quota.manage`) + per-object mức 0..4, kế thừa theo thư mục cha.

## Sự kiện A3
`drive.folder.created|updated`, `drive.file.created|updated|version`, `drive.item.moved|trashed|restored|purged|copied`,
`drive.share.created|updated|removed`. Payload chỉ có id, loại, `actor_id` (không tên tệp, không nội dung).
Tự lưu soạn thảo không phát. Node chưa có `drive.*` trong `STANDARD_EVENTS` (webhooks) nên chưa có bộ nghe nào dùng.

## Kiểm thử (14/12/2026)
- `cargo test drive::` 9/9.
- `node tests/contract/run.mjs drive`: Node đạt. Qua gateway Rust: `drive` 71/71, `news-drive-chat` 231/231
  (mỗi bộ một dữ liệu trống).
- Cách chạy qua gateway có 2 đường vòng do lỗi lõi (bên dưới): bỏ cột trùng trên DB test tạm, và chuyển
  `/api/auth/*` sang Node.

## Lỗi lõi phát hiện (lane Nền sở hữu, chưa sửa)
1. Gateway không khởi động được trên DB mới do Node tạo: migration 0006/0010/0011/0012 `ADD COLUMN` trùng cột
   (`duplicate column name`).
2. `/api/auth/login` và `/api/auth/me` của Rust trả user ở cấp gốc; Node trả `{user: …}`. Bộ test hợp đồng
   (và client theo khuôn Node) không nhận ra `must_change_password`.
