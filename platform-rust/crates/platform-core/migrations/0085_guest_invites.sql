-- Liên kết mời tài khoản khách: dùng một lần, có hạn. Chỉ lưu bản băm của mã.
CREATE TABLE IF NOT EXISTS guest_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,
  note TEXT,
  modules TEXT NOT NULL,
  account_days INTEGER NOT NULL,
  expires_at TEXT NOT NULL,
  created_by INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  used_at TEXT,
  used_by INTEGER,
  revoked_at TEXT);
