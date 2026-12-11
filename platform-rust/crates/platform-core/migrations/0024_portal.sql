-- 0024_portal — Cổng nhân viên (Base Me): chỉ MỘT bảng riêng của module; mọi khối thông tin khác ĐỌC bảng của các module khác.
-- Đường dẫn đăng ký lịch .ics có mã bí mật: chỉ lưu SHA-256 của mã (mã thật hiện đúng một lần khi tạo); mỗi người một mã còn hiệu lực.
-- Khớp migration `001_ical_tokens` của Node (dialect SQLite, dùng chung app.db).
CREATE TABLE IF NOT EXISTS portal_ical_tokens (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,
  prefix       TEXT,
  created_at   TEXT NOT NULL,
  revoked_at   TEXT,
  last_used_at TEXT,
  last_ip      TEXT,
  use_count    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_portal_ical_user ON portal_ical_tokens(user_id);
