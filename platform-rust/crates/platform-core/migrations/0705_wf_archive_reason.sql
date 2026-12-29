-- Lý do lưu trữ nhiệm vụ (Base có, CloneBase chưa — đo 29/12/2026).
-- Giữ lại sau khi bỏ lưu trữ thì vô nghĩa, nên xoá cùng lúc bỏ lưu trữ.
ALTER TABLE wf_jobs ADD COLUMN archive_reason TEXT;
