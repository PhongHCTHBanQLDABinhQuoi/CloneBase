-- Gói 2 — Đề xuất: nhắc duyệt thủ công, nhắc sắp hạn + leo thang, xin ý kiến, bước bắt buộc ký, người nhận bản sao đã xem.
CREATE TABLE IF NOT EXISTS req_reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, request_id INTEGER NOT NULL, step_id INTEGER, user_id INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_req_reminders ON req_reminders(request_id, created_at);

CREATE TABLE IF NOT EXISTS req_consults (
  id INTEGER PRIMARY KEY AUTOINCREMENT, request_id INTEGER NOT NULL, step_id INTEGER, asker_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  question TEXT NOT NULL, answer TEXT, created_at TEXT NOT NULL, answered_at TEXT);
CREATE INDEX IF NOT EXISTS idx_req_consults_req ON req_consults(request_id);
CREATE INDEX IF NOT EXISTS idx_req_consults_user ON req_consults(user_id, request_id);

ALTER TABLE req_steps ADD COLUMN soon_reminded_at TEXT;
ALTER TABLE req_steps ADD COLUMN escalated_at TEXT;
ALTER TABLE req_steps ADD COLUMN require_sign INTEGER NOT NULL DEFAULT 0;
ALTER TABLE req_followers ADD COLUMN seen_at TEXT;
