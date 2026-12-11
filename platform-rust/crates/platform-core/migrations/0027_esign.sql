-- 0027_esign — Ký điện tử nội bộ: trạng thái CUỐI của 2 migration Node (001_init + 002_dot3), không dùng ALTER.
CREATE TABLE IF NOT EXISTS esign_signatures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'signature',
  name TEXT, file_id INTEGER, width INTEGER, height INTEGER,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_esign_sig_user ON esign_signatures(user_id);

CREATE TABLE IF NOT EXISTS esign_docs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE, title TEXT NOT NULL, description TEXT,
  sign_order TEXT NOT NULL DEFAULT 'sequential',
  status TEXT NOT NULL DEFAULT 'pending',
  original_file_id INTEGER NOT NULL, current_file_id INTEGER NOT NULL, final_file_id INTEGER,
  original_sha256 TEXT, final_sha256 TEXT, page_count INTEGER,
  source_type TEXT, source_id INTEGER, source_file_id INTEGER,
  due_date TEXT, verify_token TEXT NOT NULL UNIQUE,
  completed_at TEXT, rejected_at TEXT, rejected_by INTEGER, reject_reason TEXT,
  voided_at TEXT, voided_by INTEGER, void_reason TEXT,
  reminded_at TEXT, overdue_notified_at TEXT,
  replaces_id INTEGER, replaced_by_id INTEGER, provider TEXT NOT NULL DEFAULT 'internal',
  sla_hours REAL, number_text TEXT, number_date TEXT, reservation_id INTEGER,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_esign_docs_status ON esign_docs(status);
CREATE INDEX IF NOT EXISTS idx_esign_docs_creator ON esign_docs(created_by);
CREATE INDEX IF NOT EXISTS idx_esign_docs_source ON esign_docs(source_type, source_id);
CREATE INDEX IF NOT EXISTS idx_esign_docs_replaces ON esign_docs(replaces_id);

CREATE TABLE IF NOT EXISTS esign_signers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id INTEGER NOT NULL REFERENCES esign_docs(id), user_id INTEGER NOT NULL,
  step INTEGER NOT NULL DEFAULT 1, role TEXT NOT NULL DEFAULT 'sign',
  status TEXT NOT NULL DEFAULT 'waiting',
  placements TEXT, auto_placed INTEGER NOT NULL DEFAULT 0,
  activated_at TEXT, acted_at TEXT, note TEXT, ip TEXT, user_agent TEXT,
  signature_id INTEGER, version_id INTEGER, signer_name TEXT, signer_title TEXT, reminded_at TEXT,
  sla_due_at TEXT, sla_reminded_at TEXT, sla_overdue_at TEXT, work_minutes INTEGER, delegated_from INTEGER,
  UNIQUE (doc_id, user_id));
CREATE INDEX IF NOT EXISTS idx_esign_signers_user ON esign_signers(user_id, status);
CREATE INDEX IF NOT EXISTS idx_esign_signers_sla ON esign_signers(status, sla_due_at);

CREATE TABLE IF NOT EXISTS esign_watchers (
  doc_id INTEGER NOT NULL REFERENCES esign_docs(id), user_id INTEGER NOT NULL, PRIMARY KEY (doc_id, user_id));
CREATE INDEX IF NOT EXISTS idx_esign_watchers_user ON esign_watchers(user_id);

CREATE TABLE IF NOT EXISTS esign_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id INTEGER NOT NULL REFERENCES esign_docs(id), version INTEGER NOT NULL,
  file_id INTEGER NOT NULL, sha256 TEXT NOT NULL,
  kind TEXT NOT NULL,
  signer_id INTEGER, user_id INTEGER, created_at TEXT,
  UNIQUE (doc_id, version));
CREATE INDEX IF NOT EXISTS idx_esign_versions_sha ON esign_versions(sha256);

CREATE TABLE IF NOT EXISTS esign_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, ip TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_esign_hist ON esign_history(doc_id);

CREATE TABLE IF NOT EXISTS esign_user_prefs (user_id INTEGER PRIMARY KEY, appearance TEXT, updated_at TEXT);
