-- Hạn xử lý (SLA) cho người duyệt bảng lương.
-- Đặt khi trình duyệt (tính theo GIỜ LÀM VIỆC, trừ ngày lễ/nửa ngày/ngày làm bù —
-- dùng chung hàm add_working_hours với phân hệ Đề xuất, không tính lại kiểu khác).
-- Giữ nguyên sau khi duyệt để còn đối chiếu duyệt đúng hạn hay trễ; chỉ xoá khi rút lại về nháp.
ALTER TABLE pr_periods ADD COLUMN due_at TEXT;
ALTER TABLE pr_periods ADD COLUMN sla_reminded_at TEXT;
CREATE INDEX IF NOT EXISTS idx_pr_periods_due ON pr_periods(due_at);
