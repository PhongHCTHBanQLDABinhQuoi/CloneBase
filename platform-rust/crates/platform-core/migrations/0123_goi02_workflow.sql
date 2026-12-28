-- Gói 2 — Quy trình: đánh dấu lượt đã nhắc sắp hạn / đã leo thang (theo lượt xử lý bước).
ALTER TABLE wf_jobs ADD COLUMN soon_visit_id INTEGER;
ALTER TABLE wf_jobs ADD COLUMN escalated_visit_id INTEGER;
