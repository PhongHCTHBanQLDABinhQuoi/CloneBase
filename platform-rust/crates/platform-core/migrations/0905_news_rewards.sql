-- Hai loại điểm + đổi điểm lấy quà (Bảng tin nội bộ).
-- kind: 'earn'  = cộng cả điểm tiêu được lẫn điểm uy tín (ghi nhận đóng góp)
--       'spend' = chỉ đụng tới điểm tiêu được (treo thưởng, đổi quà, hoàn lại) — uy tín giữ nguyên
--       'rep'   = chỉ điểm uy tín (ghi nhận thành tích, KHÔNG tiêu được)
ALTER TABLE news_points ADD COLUMN kind TEXT NOT NULL DEFAULT 'earn';
UPDATE news_points SET kind = 'spend' WHERE reason IN ('bounty_hold', 'bounty_refund');

CREATE TABLE IF NOT EXISTS news_rewards (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT,
  cost INTEGER NOT NULL, stock INTEGER, active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);

CREATE TABLE IF NOT EXISTS news_reward_claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT, reward_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  cost INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', note TEXT,
  decided_by INTEGER, decided_at TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_news_reward_claims_user ON news_reward_claims (user_id, id DESC);
