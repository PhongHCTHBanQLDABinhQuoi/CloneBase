# Đặc tả UI 1-1 chuẩn D1: Đề xuất – Phê duyệt (`requests`)

> Bản tách chuẩn hóa 1-1 theo ID module `requests`, kế thừa luồng nghiệp vụ tại [`requests-approval.md`](requests-approval.md) và bổ sung đầy đủ 6 trạng thái giao diện D1 + Dark Mode + Mobile duyệt nhanh kiểu Lark. Toàn bộ dữ liệu minh họa phi định danh (non-PII).

## 1. Phạm vi màn hình D1 (`mockups/requests.html`)

1. **Danh sách + Lọc & Chi tiết (`st-main`):** Bộ lọc Inbox (*Tôi cần duyệt*, *Tôi đã gửi*, *CC theo dõi*, *Quá hạn SLA*), thanh sắp xếp và thẻ chi tiết hiển thị chuỗi duyệt tuần tự/song song + dấu thời gian + trạng thái khóa xóa tệp đính kèm.
2. **Form tạo/chỉnh sửa đề xuất (`st-form`):** Biểu mẫu động chọn loại đề xuất (*Mua sắm thiết bị*, *Thanh toán tạm ứng*, *Công tác*), chọn phạm vi phòng ban, tệp đính kèm và gắn người theo dõi (CC).
3. **Trạng thái rỗng (`st-empty`):** Hiển thị thông điệp rõ ràng theo từng tab hộp thư (*Chưa có đề xuất chờ bạn duyệt*) kèm nút tạo mới.
4. **Trạng thái lỗi (`st-error`):** Cô lập lỗi nghiệp vụ (ví dụ `409 Conflict` khi tệp đang trình ký không thể xóa hoặc đề xuất đã chốt bước).
5. **Khung tải (`st-loading`):** Skeleton đồng bộ kích thước hàng bảng.
6. **Chế độ di động ≤ 768px / 375px (`st-mobile`):** Khung 375px kèm thanh **Duyệt nhanh 1 chạm** (*Trả lại* / *Phê duyệt*) có vùng chạm tối thiểu `44px`.

## 2. Trường dữ liệu & API đề xuất (non-PII)

- Trường dữ liệu: `id`, `code` (`ĐX-2026-xxxx`), `title`, `template_code`, `dept_code`, `status` (`pending | approved | returned | expired`), `sla_due_at`, `step_mode` (`sequential | parallel`), `attachment_locked` (`boolean`).
- API đề xuất:
  - `GET /api/requests?box=inbox|sent|cc|overdue&q=...` — Lấy danh sách đề xuất theo góc nhìn.
  - `POST /api/requests` — Khởi tạo đề xuất và tự động phân giải người duyệt theo sơ đồ phòng ban + quy tắc ủy quyền.
  - `POST /api/requests/:id/decide` — Duyệt hoặc trả lại kèm ghi chú bắt buộc khi từ chối.
