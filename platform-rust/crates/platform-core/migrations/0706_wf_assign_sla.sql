-- Hạn PHÂN CÔNG, tách khỏi hạn LÀM XONG (step_due_at).
-- Base tách hai loại: "SLA theo giờ để giao nhiệm vụ" và "Thời gian hoàn thành".
-- CloneBase trước đây chỉ có loại thứ hai. Đặt khi phiếu VÀO bước; xoá ngay khi đã
-- phân công cho người khác (phân công lại = đã giao xong).
ALTER TABLE wf_jobs ADD COLUMN assign_due_at TEXT;
CREATE INDEX IF NOT EXISTS idx_wf_jobs_assign_due ON wf_jobs(assign_due_at);
