-- 0008_tables — schema phân hệ Bảng dữ liệu (tiền tố tbl_).
-- Port nguyên văn từ server/modules/tables/index.js (migrations 001_init) — dialect SQLite.
-- KHÔNG sửa migration đã áp (sqlx checksum) — chỉ thêm số mới.

CREATE TABLE IF NOT EXISTS tbl_tables (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, description TEXT,
  owner_id INTEGER,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT, deleted_by INTEGER);
CREATE INDEX IF NOT EXISTS idx_tbl_tables_owner ON tbl_tables(owner_id);

CREATE TABLE IF NOT EXISTS tbl_members (
  table_id INTEGER NOT NULL, kind TEXT NOT NULL,
  ref_id INTEGER NOT NULL, role TEXT NOT NULL,
  PRIMARY KEY (table_id, kind, ref_id));
CREATE INDEX IF NOT EXISTS idx_tbl_members_ref ON tbl_members(kind, ref_id);

CREATE TABLE IF NOT EXISTS tbl_columns (
  id INTEGER PRIMARY KEY AUTOINCREMENT, table_id INTEGER NOT NULL,
  name TEXT NOT NULL, type TEXT NOT NULL, required INTEGER NOT NULL DEFAULT 0, is_primary INTEGER NOT NULL DEFAULT 0,
  options TEXT NOT NULL DEFAULT '{}',
  description TEXT, hidden INTEGER NOT NULL DEFAULT 0, width INTEGER, sort_order INTEGER DEFAULT 0,
  created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_tbl_columns_table ON tbl_columns(table_id, deleted_at);

CREATE TABLE IF NOT EXISTS tbl_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT, table_id INTEGER NOT NULL, seq INTEGER,
  data TEXT NOT NULL DEFAULT '{}',
  sdata TEXT NOT NULL DEFAULT '{}',
  search_text TEXT, label TEXT,
  source TEXT, form_id INTEGER,
  created_by INTEGER, updated_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT, deleted_by INTEGER);
CREATE INDEX IF NOT EXISTS idx_tbl_records_table ON tbl_records(table_id, deleted_at, id);
CREATE INDEX IF NOT EXISTS idx_tbl_records_form ON tbl_records(form_id);

CREATE TABLE IF NOT EXISTS tbl_record_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, record_id INTEGER NOT NULL, table_id INTEGER, user_id INTEGER,
  action TEXT NOT NULL, changes TEXT, note TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_tbl_hist_record ON tbl_record_history(record_id);

CREATE TABLE IF NOT EXISTS tbl_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT, table_id INTEGER NOT NULL, name TEXT NOT NULL,
  shared INTEGER NOT NULL DEFAULT 0, config TEXT NOT NULL DEFAULT '{}',
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_tbl_views_table ON tbl_views(table_id);

CREATE TABLE IF NOT EXISTS tbl_forms (
  id INTEGER PRIMARY KEY AUTOINCREMENT, table_id INTEGER NOT NULL,
  token TEXT NOT NULL, name TEXT NOT NULL, intro TEXT, thanks TEXT,
  fields TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1, submissions INTEGER NOT NULL DEFAULT 0, last_submit_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tbl_forms_token ON tbl_forms(token);
CREATE INDEX IF NOT EXISTS idx_tbl_forms_table ON tbl_forms(table_id);
