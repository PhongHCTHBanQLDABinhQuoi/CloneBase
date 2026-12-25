-- Thao tác nhạy cảm kèm kết quả (được / bị từ chối). Chỉ lưu đường dẫn, không lưu tham số hay nội dung gửi lên.
CREATE TABLE IF NOT EXISTS security_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  status INTEGER NOT NULL,
  ip TEXT,
  created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS security_log_created ON security_log(created_at);
