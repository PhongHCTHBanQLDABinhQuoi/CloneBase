-- 0001_node_core — lược đồ LÕI của bản Node, viết lại cho SQLite (giai đoạn dùng chung app.db).
--
-- NGUYÊN TẮC (docs/02-CHUYEN-SQLITE.md): Node SỞ HỮU lược đồ. Ở sản xuất Node chạy TRƯỚC và tạo
-- đầy đủ bảng; file này chỉ là BỘ KHỞI TẠO DỰ PHÒNG để Rust chạy/kiểm độc lập khi chưa có Node.
-- Vì vậy mọi câu đều `CREATE ... IF NOT EXISTS` (idempotent) và gộp đủ cột cuối vào CREATE
-- (KHÔNG dùng ALTER) — khi Node đã tạo bảng thì các câu này là no-op, Node thắng.
-- Chỉ gồm các bảng LÕI mà platform-core đụng tới (auth/rbac/scope/seed/bootstrap/phiên).

CREATE TABLE IF NOT EXISTS roles (
  id          INTEGER PRIMARY KEY,
  code        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  description TEXT,
  is_system   INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT
);

CREATE TABLE IF NOT EXISTS permissions (
  code        TEXT PRIMARY KEY,
  module      TEXT,
  name        TEXT,
  description TEXT,
  sort_order  INTEGER
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id   INTEGER NOT NULL,
  perm_code TEXT NOT NULL,
  PRIMARY KEY (role_id, perm_code)
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id INTEGER NOT NULL,
  role_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS departments (
  id             INTEGER PRIMARY KEY,
  name           TEXT NOT NULL,
  code           TEXT,
  parent_id      INTEGER,
  kind           TEXT DEFAULT 'department',
  head_user_id   INTEGER,
  deputy_user_id INTEGER,
  leader_user_id INTEGER,
  description    TEXT,
  phone          TEXT,
  sort_order     INTEGER,
  created_at     TEXT,
  updated_at     TEXT,
  deleted_at     TEXT
);

CREATE TABLE IF NOT EXISTS positions (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  code        TEXT,
  level       INTEGER DEFAULT 5,
  job_group   TEXT DEFAULT 'professional',
  description TEXT,
  sort_order  INTEGER,
  created_at  TEXT,
  deleted_at  TEXT
);

CREATE TABLE IF NOT EXISTS users (
  id                   INTEGER PRIMARY KEY,
  username             TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash        TEXT,
  full_name            TEXT NOT NULL,
  email                TEXT,
  phone                TEXT,
  employee_code        TEXT,
  gender               TEXT,
  birth_date           TEXT,
  department_id        INTEGER REFERENCES departments(id),
  position_id          INTEGER REFERENCES positions(id),
  manager_id           INTEGER,
  title                TEXT,
  is_manager           INTEGER NOT NULL DEFAULT 0,
  job_group            TEXT DEFAULT 'professional',
  support_kind         TEXT,
  avatar_color         TEXT,
  avatar_path          TEXT,
  status               TEXT NOT NULL DEFAULT 'active',
  account_type         TEXT DEFAULT 'staff',
  expires_at           TEXT,
  allowed_modules      TEXT,
  guest_org            TEXT,
  must_change_password INTEGER NOT NULL DEFAULT 1,
  failed_logins        INTEGER NOT NULL DEFAULT 0,
  locked_until         TEXT,
  last_login_at        TEXT,
  password_changed_at  TEXT,
  joined_at            TEXT,
  totp_secret          TEXT,
  totp_pending_secret  TEXT,
  totp_pending_at      TEXT,
  totp_enabled_at      TEXT,
  totp_last_step       INTEGER,
  hide_phone           INTEGER DEFAULT 0,
  hide_email           INTEGER DEFAULT 0,
  hide_birth_date      INTEGER DEFAULT 0,
  email_notify         INTEGER DEFAULT 1,
  sort_order           INTEGER,
  note                 TEXT,
  created_at           TEXT,
  updated_at           TEXT,
  deleted_at           TEXT
);
CREATE INDEX IF NOT EXISTS idx_users_department ON users(department_id);
CREATE INDEX IF NOT EXISTS idx_users_manager    ON users(manager_id);

CREATE TABLE IF NOT EXISTS sessions (
  id           TEXT PRIMARY KEY,
  user_id      INTEGER NOT NULL,
  created_at   TEXT,
  expires_at   TEXT,
  last_seen_at TEXT,
  ip           TEXT,
  user_agent   TEXT,
  remember     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS user_groups (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  kind        TEXT,
  description TEXT,
  created_at  TEXT,
  updated_at  TEXT,
  deleted_at  TEXT
);

CREATE TABLE IF NOT EXISTS user_group_members (
  group_id INTEGER NOT NULL,
  user_id  INTEGER NOT NULL,
  role     TEXT,
  position TEXT,
  PRIMARY KEY (group_id, user_id)
);

CREATE TABLE IF NOT EXISTS user_group_roles (
  group_id INTEGER NOT NULL,
  role_id  INTEGER NOT NULL,
  PRIMARY KEY (group_id, role_id)
);
