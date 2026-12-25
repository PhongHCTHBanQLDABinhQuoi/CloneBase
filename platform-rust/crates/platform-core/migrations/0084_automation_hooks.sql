-- Khóa kích hoạt luật bằng webhook đến. Chỉ lưu bản băm; khóa gắn với người lưu luật lúc tạo.
CREATE TABLE IF NOT EXISTS auto_hooks (
  rule_id INTEGER PRIMARY KEY,
  token_hash TEXT NOT NULL,
  owner_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT);
