-- 0009_delegation — schema phân hệ Ủy quyền (tiền tố dl_).
-- Port nguyên văn từ server/modules/delegation/index.js (migrations 001_init) — dialect SQLite.
-- KHÔNG sửa migration đã áp (sqlx checksum) — chỉ thêm số mới.

CREATE TABLE IF NOT EXISTS dl_delegations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  principal_id INTEGER NOT NULL, delegate_id INTEGER NOT NULL,
  start_at TEXT NOT NULL, end_at TEXT NOT NULL,
  scopes TEXT NOT NULL DEFAULT '[]', note TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  start_notified_at TEXT, cancelled_at TEXT, cancelled_by INTEGER, cancel_reason TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_dl_principal ON dl_delegations(principal_id, status, start_at, end_at);
CREATE INDEX IF NOT EXISTS idx_dl_delegate ON dl_delegations(delegate_id, status, start_at, end_at);
