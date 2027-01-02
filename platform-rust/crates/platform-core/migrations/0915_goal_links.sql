-- Dòng 593 — liên kết CHÉO giữa các mục tiêu (nhiều–nhiều).
--
-- `gl_goals.parent_id` là CÂY: một mục tiêu có đúng một cha, và tiến độ lan lên theo cây ấy. Nhưng
-- thực tế một mục tiêu thường góp phần cho nhiều mục tiêu khác, hoặc chặn/bị chặn bởi mục tiêu của
-- phòng khác. Nhét hết vào cây thì hoặc phải chọn một cha duy nhất rồi bỏ qua phần còn lại, hoặc
-- dựng cây giả.
--
-- QUAN TRỌNG: tiến độ **KHÔNG** lan theo liên kết chéo, chỉ lan theo cây. Lan theo cả hai thì một
-- kết quả được tính hai lần ở hai nhánh và không ai lần ra được con số ở đâu.
CREATE TABLE IF NOT EXISTS gl_goal_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  goal_id INTEGER NOT NULL,
  target_id INTEGER NOT NULL,
  -- 'align' góp phần cho · 'relate' liên quan · 'blocks' chặn · 'blocked_by' bị chặn bởi
  kind TEXT NOT NULL DEFAULT 'align',
  note TEXT NOT NULL DEFAULT '',
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_gl_goal_links ON gl_goal_links(goal_id, target_id);
CREATE INDEX IF NOT EXISTS idx_gl_goal_links_target ON gl_goal_links(target_id);
