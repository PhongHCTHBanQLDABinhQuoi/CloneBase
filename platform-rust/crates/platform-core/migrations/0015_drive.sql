-- 0015_drive.sql — phân hệ TỆP (Drive/Tài liệu). Dialect SQLite, dùng CHUNG app.db với Node.
-- Khớp schema Node `server/modules/drive` (001_init + 002_dot3) — IF NOT EXISTS nên chạy lại/đã có sẵn đều an toàn.
-- Bảng lõi `files` (tệp vật lý), `users`, `departments`, `settings` do 0001_node_core / Node tạo.

CREATE TABLE IF NOT EXISTS drive_folders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  space TEXT NOT NULL,                 -- my | dept | org
  owner_id INTEGER,                    -- chủ không gian "Tài liệu của tôi"
  department_id INTEGER,               -- phòng của không gian "Tài liệu phòng"
  parent_id INTEGER, name TEXT NOT NULL, description TEXT,
  created_by INTEGER, created_at TEXT, updated_by INTEGER, updated_at TEXT, deleted_at TEXT, deleted_by INTEGER);
CREATE INDEX IF NOT EXISTS idx_drive_folders_parent ON drive_folders(parent_id);
CREATE INDEX IF NOT EXISTS idx_drive_folders_space ON drive_folders(space, owner_id, department_id);

CREATE TABLE IF NOT EXISTS drive_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  space TEXT NOT NULL, owner_id INTEGER, department_id INTEGER, folder_id INTEGER,
  name TEXT NOT NULL, description TEXT,
  current_file_id INTEGER,             -- files.id của phiên bản hiện hành
  version INTEGER NOT NULL DEFAULT 1, mime TEXT, size INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_by INTEGER, updated_at TEXT, deleted_at TEXT, deleted_by INTEGER,
  kind TEXT NOT NULL DEFAULT 'file',   -- file | doc (tài liệu soạn thảo)
  lock_user_id INTEGER, lock_expires_at TEXT);
CREATE INDEX IF NOT EXISTS idx_drive_files_folder ON drive_files(folder_id);
CREATE INDEX IF NOT EXISTS idx_drive_files_space ON drive_files(space, owner_id, department_id);

CREATE TABLE IF NOT EXISTS drive_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, drive_file_id INTEGER NOT NULL, version INTEGER NOT NULL, file_id INTEGER NOT NULL,
  name TEXT, size INTEGER, mime TEXT, note TEXT, created_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_drive_versions_file ON drive_versions(drive_file_id);

CREATE TABLE IF NOT EXISTS drive_shares (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_type TEXT NOT NULL, item_id INTEGER NOT NULL,          -- folder | file
  target_type TEXT NOT NULL, target_id INTEGER NOT NULL,      -- user | dept
  permission TEXT NOT NULL DEFAULT 'view',                    -- view | edit
  created_by INTEGER, created_at TEXT, updated_at TEXT,
  UNIQUE (item_type, item_id, target_type, target_id));
CREATE INDEX IF NOT EXISTS idx_drive_shares_target ON drive_shares(target_type, target_id);

CREATE TABLE IF NOT EXISTS drive_docs (
  drive_file_id INTEGER PRIMARY KEY, html TEXT NOT NULL DEFAULT '', rev INTEGER NOT NULL DEFAULT 0, saved_by INTEGER, saved_at TEXT);

CREATE TABLE IF NOT EXISTS drive_doc_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, drive_file_id INTEGER NOT NULL, version INTEGER NOT NULL, html TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL DEFAULT 0, note TEXT, created_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_drive_doc_versions ON drive_doc_versions(drive_file_id, version);

CREATE TABLE IF NOT EXISTS drive_quotas (
  scope TEXT NOT NULL, target_id INTEGER NOT NULL, quota_mb INTEGER, updated_by INTEGER, updated_at TEXT,
  PRIMARY KEY (scope, target_id));

CREATE TABLE IF NOT EXISTS drive_favorites (
  user_id INTEGER NOT NULL, item_type TEXT NOT NULL, item_id INTEGER NOT NULL, created_at TEXT,
  PRIMARY KEY (user_id, item_type, item_id));

CREATE TABLE IF NOT EXISTS drive_recent (
  user_id INTEGER NOT NULL, item_type TEXT NOT NULL, item_id INTEGER NOT NULL, viewed_at TEXT,
  PRIMARY KEY (user_id, item_type, item_id));
CREATE INDEX IF NOT EXISTS idx_drive_recent_user ON drive_recent(user_id, viewed_at);
