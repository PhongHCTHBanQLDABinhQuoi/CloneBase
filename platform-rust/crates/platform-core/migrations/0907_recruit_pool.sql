-- Kho ứng viên tiềm năng: giữ lại hồ sơ đạt yêu cầu nhưng chưa trúng tuyển đợt này,
-- để các đợt sau mời lại thay vì tuyển mới từ đầu.
ALTER TABLE rc_candidates ADD COLUMN pool INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rc_candidates ADD COLUMN pool_note TEXT;
ALTER TABLE rc_candidates ADD COLUMN pool_at TEXT;
ALTER TABLE rc_candidates ADD COLUMN pool_by INTEGER;
-- Hồ sơ được chép từ kho sang đợt mới thì nhớ gốc, để tra lại lịch sử đánh giá cũ.
ALTER TABLE rc_candidates ADD COLUMN from_candidate_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_rc_cand_pool ON rc_candidates (pool, id DESC);
