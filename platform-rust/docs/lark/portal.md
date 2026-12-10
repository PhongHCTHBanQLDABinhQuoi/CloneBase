# Đặc tả UI 1-1 chuẩn D1: Cổng thông tin hợp nhất (`portal`)

> Bản tách chuẩn hóa 1-1 theo ID module `portal`, kế thừa kiến trúc Workplace tại [`portal-workplace.md`](portal-workplace.md) với đủ 6 trạng thái giao diện D1 + Dark Mode + Mobile launcher.

## 1. Phạm vi màn hình D1 (`mockups/portal.html`)

1. **Bento Launcher + Action Hub (`st-main`):** Nhóm 29 phân hệ theo vai trò truy cập, hiển thị trung tâm việc cần xử lý ngay (số đề xuất chờ duyệt, công việc đến hạn, văn bản mới) và dải ghim lối tắt cá nhân.
2. **Form tùy chỉnh Cổng & Ghim phân hệ (`st-form`):** Chọn tối đa 6 lối tắt ghim đầu trang và bật/tắt widget tóm tắt theo nhu cầu phòng ban.
3. **Trạng thái rỗng (`st-empty`):** Hiển thị khi tài khoản mới chưa ghim lối tắt riêng kèm gợi ý ghim bộ mặc định theo phòng.
4. **Trạng thái lỗi cô lập (`st-error`):** Cô lập lỗi tải từng widget (ví dụ một phân hệ con bảo trì không làm treo toàn bộ Cổng thông tin).
5. **Khung tải (`st-loading`):** Skeleton cho dải thẻ Action Hub và lưới launcher.
6. **Chế độ di động ≤ 768px / 375px (`st-mobile`):** Lưới icon phân hệ 2 cột chạm nhanh (`>= 44px`) cùng thẻ tổng hợp việc cần xử lý trong ngày.

## 2. Trường dữ liệu & API đề xuất (non-PII)

- Trường dữ liệu: `pinned_modules[]`, `visible_widgets[]`, `action_counts` (`pending_approvals`, `due_tasks`, `unread_docs`), `isolated_errors[]`.
- API đề xuất:
  - `GET /api/portal/summary` — Lấy danh sách phân hệ được cấp quyền và bộ đếm Action Hub (cô lập lỗi từng khối).
  - `PUT /api/portal/preferences` — Lưu danh sách lối tắt ghim và bố cục widget cá nhân.
