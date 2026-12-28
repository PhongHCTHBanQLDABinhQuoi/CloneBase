-- 0150 (gói 5): liên kết tệp Tài liệu ↔ bản chép đã đưa sang Ký điện tử.
-- `locks` = 1 khi người gửi có quyền Sửa tệp gốc: hồ sơ ký còn chờ ký thì tệp gốc bị khóa xóa/ghi đè.
CREATE TABLE IF NOT EXISTS drive_sign_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  drive_file_id INTEGER NOT NULL,
  copy_file_id INTEGER NOT NULL UNIQUE,
  locks INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER NOT NULL,
  created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_drive_sign_links_file ON drive_sign_links(drive_file_id);
