# esign (Ký số) — backend Rust, ghi chú kiến trúc

- File: `0027_esign.sql`, `platform-web/src/esign.rs` (+ `esign/tests.rs`). Kiểm quyền 2 lớp; hồ sơ không có route xóa, tệp hồ sơ không đính/xóa tay.
- **Tệp nguồn từ phân hệ khác** chỉ nhận `request`, `workflow_job`, `doc_outgoing(_signed)`, `doc_incoming`, và phải qua `EntityRegistry::can_view` (kể cả admin). Hồ sơ ký làm việc trên bản sao.
- Thao tác ghi được tuần tự hóa bằng một khóa trong `EsignService` (thay `withLock` của Node).
- Sự kiện A3: `esign.completed`, `esign.rejected`, `esign.voided` (phát sau khi ghi).
- Chưa port: đóng dấu PDF/trang xác nhận/QR, mẫu hiển thị chữ ký, ký hàng loạt, cấp số, biên bản ký, SLA theo lịch, bàn giao người ký, `tests/contract/esign`.
- Đã có `POST /verify` (đối chiếu SHA-256; người không được xem hồ sơ không thấy tiêu đề/người ký — chặt hơn Node, có chủ đích) và hồ sơ thay thế `replaces_id`.
