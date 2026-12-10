# Đặc tả UI 1-1 chuẩn D1: Mục tiêu & OKR (`goals`)

> Bản tách chuẩn hóa 1-1 theo ID module `goals`, kế thừa thiết kế tại [`goals-okr.md`](goals-okr.md) với đủ 6 trạng thái D1 + Dark Mode + SVG icon chuẩn [`../../DESIGN.md`](../../DESIGN.md). Dữ liệu non-PII.

## 1. Phạm vi màn hình D1 (`mockups/goals.html`)

1. **Danh sách + Cây căn chỉnh & Chi tiết (`st-main`):** Lọc theo chu kỳ (*Quý IV/2026*, *Năm 2026*) và cấp độ (*Ban*, *Phòng*, *Cá nhân*), xem độ tin cậy Check-in (`Đúng hạn` / `Có rủi ro`) và tỷ lệ đồng bộ tự động từ phân hệ `tasks` / `tables`.
2. **Form tạo/cập nhật Mục tiêu & Kết quả then chốt (`st-form`):** Khai báo tiêu đề mục tiêu, chu kỳ, liên kết mục tiêu cha và trọng số KR (`%`).
3. **Trạng thái rỗng (`st-empty`):** Màn hình khi chu kỳ mới chưa khởi tạo cây mục tiêu kèm nút sao chép khung từ kỳ trước.
4. **Trạng thái lỗi (`st-error`):** Cảnh báo phạm vi quyền xem/sửa mục tiêu phòng khác (`403 Forbidden`) hoặc tổng trọng số KR khác `100%` (`400 Bad Request`).
5. **Khung tải (`st-loading`):** Skeleton cây OKR và thanh tiến độ.
6. **Chế độ di động ≤ 768px / 375px (`st-mobile`):** Thẻ cập nhật Check-in nhanh chỉ số tiến độ KR và chọn mức tự tin (`Tốt` / `Chậm`) với vùng chạm `>= 44px`.

## 2. Trường dữ liệu & API đề xuất (non-PII)

- Trường dữ liệu: `id`, `cycle_id`, `parent_goal_id`, `level` (`org | dept | personal`), `title`, `progress_pct`, `confidence` (`on_track | at_risk | off_track`), `sync_source` (`manual | tasks | tables`).
- API đề xuất:
  - `GET /api/goals?cycle=2026-Q4&level=dept` — Lấy cây mục tiêu theo chu kỳ.
  - `POST /api/goals` — Tạo mục tiêu mới và danh sách Key Results.
  - `POST /api/goals/:id/checkin` — Cập nhật tiến độ + mức tự tin định kỳ.
