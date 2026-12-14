# Phân hệ docs (Văn bản – Văn thư, NĐ 30/2020) — bản Rust

Mã: `platform-rust/crates/platform-web/src/docs.rs` + `docs/*.rs`. Bảng: `0014_docs.sql` (không thêm migration).

| Tệp | Nội dung |
|---|---|
| `docs.rs` | quyền per-object dùng chung, thẩm quyền ký, lịch sử, nhật ký, tách tệp mật |
| `incoming.rs` | văn bản đến: vào sổ → trình → chỉ đạo → xử lý → hoàn thành / lưu / mở lại |
| `outgoing.rs` | văn bản đi: dự thảo → ký nháy → ký → cấp số → phát hành → sửa sau phát hành |
| `internal.rs` | văn bản nội bộ: sổ, cấp số theo sổ, ban hành, đọc / xác nhận / nhắc |
| `numbers.rs` | giữ số + bộ sinh số, ký hiệu dùng chung (`BEGIN IMMEDIATE`) |
| `archive.rs` | hồ sơ lưu trữ, mục lục, đóng, nộp lưu, mượn – trả |
| `ext.rs` | hiệu lực, liên kết thay thế/bãi bỏ, nhãn, trường tùy chỉnh |
| `reports.rs` | sổ đăng ký, sổ theo dõi, thống kê, cấu hình |
| `tests.rs` | contract test trên SQLite bộ nhớ, dữ liệu tổng hợp: `.\build.ps1 test -p platform-web docs::` |

## Quy tắc quyền
- Danh sách và chi tiết dùng CHUNG một mệnh đề per-object.
- Văn bản mật: `docs.view_all`, văn thư, admin `*` không tự xem; chỉ người liên quan đích danh
  (riêng văn thư cấp số thấy văn bản đi mật đã ký / đã phát hành).
- Tệp của văn bản mật chuyển sang thực thể `*_mat` (không đăng ký vào registry → API tệp chung không tải được).
- Xem được hồ sơ lưu trữ không mở quyền đọc văn bản bên trong.

## Sự kiện (cầu A3)
`docs.incoming.created`, `docs.outgoing.issued`, `docs.internal.issued`. Văn bản mật không gửi trích yếu.

## Chưa port
Xem/tải tệp mật có dấu chìm · gửi văn bản qua thư (`routes-send`) · mẫu in (`routes-print`, `templates`) ·
nhập Excel (`routes-import`) · xuất xlsx (CSV đã có) · tạo công việc liên kết khi chỉ đạo · thông báo trong ứng dụng ·
gắn tệp qua `file_ids` · tìm kiếm theo trường tùy chỉnh / tên nhãn.

## Chưa kiểm
Chưa chạy qua gateway trên `app.db` thật, chưa chạy `kiem-tuyen-gateway.mjs`.
