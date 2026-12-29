'use strict';
/** Lược đồ CSDL lõi (module 'core'). Thêm migration mới vào cuối mảng, KHÔNG sửa migration đã chạy. */
module.exports = [
  {
    id: '001_core',
    sql: `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY, value TEXT, updated_at TEXT, updated_by INTEGER);

CREATE TABLE IF NOT EXISTS departments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, code TEXT, parent_id INTEGER REFERENCES departments(id),
  kind TEXT NOT NULL DEFAULT 'department',          -- board | department | team
  head_user_id INTEGER, deputy_user_id INTEGER,      -- trưởng / phó phòng
  leader_user_id INTEGER,                            -- lãnh đạo Ban phụ trách
  description TEXT, phone TEXT, sort_order INTEGER DEFAULT 0,
  created_at TEXT, updated_at TEXT, deleted_at TEXT);

CREATE TABLE IF NOT EXISTS positions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, code TEXT, level INTEGER DEFAULT 5,
  job_group TEXT NOT NULL DEFAULT 'professional',    -- leader | professional | support
  description TEXT, sort_order INTEGER DEFAULT 0, created_at TEXT, deleted_at TEXT);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT,
  full_name TEXT NOT NULL, email TEXT, phone TEXT, employee_code TEXT,
  gender TEXT, birth_date TEXT,
  department_id INTEGER REFERENCES departments(id),
  position_id INTEGER REFERENCES positions(id),
  title TEXT,
  is_manager INTEGER NOT NULL DEFAULT 0,
  job_group TEXT NOT NULL DEFAULT 'professional',    -- leader | professional | support (Mẫu 1A/1B)
  support_kind TEXT,                                 -- driver | guard | janitor | other
  avatar_color TEXT,
  status TEXT NOT NULL DEFAULT 'active',             -- active | disabled
  must_change_password INTEGER NOT NULL DEFAULT 1,
  failed_logins INTEGER NOT NULL DEFAULT 0, locked_until TEXT,
  last_login_at TEXT, password_changed_at TEXT, joined_at TEXT,
  sort_order INTEGER DEFAULT 100, note TEXT,
  created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_users_dept ON users(department_id);

CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT,
  is_system INTEGER NOT NULL DEFAULT 0, created_at TEXT);
CREATE TABLE IF NOT EXISTS permissions (
  code TEXT PRIMARY KEY, module TEXT, name TEXT, description TEXT, sort_order INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS role_permissions (
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  perm_code TEXT NOT NULL, PRIMARY KEY (role_id, perm_code));
CREATE TABLE IF NOT EXISTS user_roles (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, role_id));

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT, expires_at TEXT, last_seen_at TEXT, ip TEXT, user_agent TEXT, remember INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER, action TEXT NOT NULL, entity TEXT, entity_id INTEGER,
  summary TEXT, data TEXT, ip TEXT, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_logs(user_id);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, type TEXT, title TEXT NOT NULL, body TEXT, link TEXT,
  entity TEXT, entity_id INTEGER, actor_id INTEGER,
  is_read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, is_read);

CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  original_name TEXT NOT NULL, stored_path TEXT NOT NULL, mime TEXT, size INTEGER, sha256 TEXT,
  uploaded_by INTEGER, entity TEXT, entity_id INTEGER,
  created_at TEXT, deleted_at TEXT, deleted_by INTEGER);
CREATE INDEX IF NOT EXISTS idx_files_entity ON files(entity, entity_id);

CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity TEXT NOT NULL, entity_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  body TEXT, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_comments_entity ON comments(entity, entity_id);

CREATE TABLE IF NOT EXISTS holidays (
  id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
`,
  },
  {
    // Quản lý trực tiếp (theo Base Account) — dùng cho luồng duyệt "Quản lý trực tiếp"
    id: '002_manager',
    sql: `
ALTER TABLE users ADD COLUMN manager_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_users_manager ON users(manager_id);
`,
  },
  {
    // Bảo mật tài khoản & thư điện tử: xác thực hai lớp (TOTP), lịch sử đăng nhập, quên mật khẩu,
    // hàng đợi email, ảnh đại diện, ẩn liên hệ trong danh bạ, nhận thông báo qua email.
    // Khóa bí mật TOTP lưu dạng rõ trong CSDL (máy chủ cần đọc để kiểm mã) — bảo vệ thư mục data/ và bản sao lưu.
    id: '003_security_mail',
    sql: `
ALTER TABLE users ADD COLUMN totp_secret TEXT;
ALTER TABLE users ADD COLUMN totp_pending_secret TEXT;
ALTER TABLE users ADD COLUMN totp_pending_at TEXT;
ALTER TABLE users ADD COLUMN totp_enabled_at TEXT;
ALTER TABLE users ADD COLUMN totp_last_step INTEGER;
ALTER TABLE users ADD COLUMN avatar_path TEXT;
ALTER TABLE users ADD COLUMN avatar_updated_at TEXT;
ALTER TABLE users ADD COLUMN hide_phone INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN hide_email INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN email_notify TEXT;

CREATE TABLE IF NOT EXISTS user_backup_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL, used_at TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_backup_codes_user ON user_backup_codes(user_id);

CREATE TABLE IF NOT EXISTS login_challenges (
  id TEXT PRIMARY KEY,                               -- SHA-256 của mã bước 2
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  remember INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0,
  ip TEXT, created_at TEXT, expires_at TEXT);

CREATE TABLE IF NOT EXISTS login_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER, username TEXT, success INTEGER NOT NULL,
  method TEXT,                                       -- password | totp | backup_code
  reason TEXT, ip TEXT, browser TEXT, user_agent TEXT, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_login_hist_user ON login_history(user_id, id);
CREATE INDEX IF NOT EXISTS idx_login_hist_created ON login_history(created_at);

CREATE TABLE IF NOT EXISTS password_resets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE, ip TEXT, created_at TEXT, expires_at TEXT, used_at TEXT);
CREATE INDEX IF NOT EXISTS idx_pw_resets_user ON password_resets(user_id);

CREATE TABLE IF NOT EXISTS email_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  to_addr TEXT NOT NULL, user_id INTEGER, kind TEXT, priority INTEGER NOT NULL DEFAULT 0,
  subject TEXT NOT NULL, body_text TEXT, body_html TEXT,
  status TEXT NOT NULL DEFAULT 'pending',            -- pending | sent | failed
  attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT, next_attempt_at TEXT,
  created_at TEXT NOT NULL, sent_at TEXT);
CREATE INDEX IF NOT EXISTS idx_email_queue_status ON email_queue(status, next_attempt_at);

CREATE TABLE IF NOT EXISTS rate_events (key TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_rate_events ON rate_events(key, at);
`,
  },
  {
    // Nền tảng đợt 3: tài khoản khách / dịch vụ, quyền riêng tư ngày sinh, nhóm người dùng ngoài phòng ban,
    // mã truy cập API, webhook ra, nhật ký bàn giao, ngày lễ nửa ngày + ngày làm bù, cờ "cần xử lý" của thông báo.
    id: '004_platform',
    sql: `
ALTER TABLE users ADD COLUMN account_type TEXT NOT NULL DEFAULT 'staff';  -- staff | guest | service
ALTER TABLE users ADD COLUMN expires_at TEXT;                              -- YYYY-MM-DD: hết ngày này tài khoản tự vô hiệu
ALTER TABLE users ADD COLUMN allowed_modules TEXT;                         -- JSON: module tài khoản khách được dùng
ALTER TABLE users ADD COLUMN guest_org TEXT;                               -- đơn vị của khách (tư vấn, nhà thầu…)
ALTER TABLE users ADD COLUMN hide_birth_date INTEGER NOT NULL DEFAULT 1;   -- ngày sinh mặc định không công khai

ALTER TABLE holidays ADD COLUMN part TEXT NOT NULL DEFAULT 'full';         -- full | morning | afternoon (buổi được nghỉ)
ALTER TABLE holidays ADD COLUMN kind TEXT NOT NULL DEFAULT 'holiday';      -- holiday | makeup (ngày đi làm bù)

ALTER TABLE notifications ADD COLUMN action INTEGER NOT NULL DEFAULT 0;    -- 1 = cần người nhận xử lý
UPDATE notifications SET action = 1 WHERE type LIKE '%.assigned' OR type LIKE '%.pending' OR type LIKE '%.remind'
  OR type LIKE '%.overdue' OR type LIKE '%.due_soon' OR type LIKE '%.review' OR type LIKE '%.appeal' OR type LIKE '%.handover'
  OR type LIKE '%.correction' OR type LIKE '%.swap' OR type LIKE '%.overtime' OR type LIKE '%.inquiry' OR type LIKE '%.advance'
  OR type LIKE '%.participant' OR type LIKE '%.peer' OR type LIKE '%.sign' OR type LIKE '%.to_sign' OR type LIKE '%.approve'
  OR type LIKE '%.step' OR type LIKE '%.internal_remind' OR type LIKE '%.loan_overdue' OR type LIKE '%.returned'
  OR type LIKE '%.contract_expiring' OR type LIKE '%.raise_due' OR type LIKE '%.event_remind';
CREATE INDEX IF NOT EXISTS idx_notif_user_action ON notifications(user_id, action);

CREATE TABLE IF NOT EXISTS user_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, code TEXT,
  kind TEXT NOT NULL DEFAULT 'taskforce',            -- taskforce | steering | council | committee | other
  description TEXT, decision_ref TEXT,               -- căn cứ thành lập (số quyết định)
  start_date TEXT, end_date TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS user_group_members (
  group_id INTEGER NOT NULL REFERENCES user_groups(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',                -- member | manager (người quản lý nhóm)
  position TEXT,                                     -- vai trò trong nhóm: Tổ trưởng, Thư ký…
  added_by INTEGER, added_at TEXT,
  PRIMARY KEY (group_id, user_id));
CREATE INDEX IF NOT EXISTS idx_group_members_user ON user_group_members(user_id);
CREATE TABLE IF NOT EXISTS user_group_roles (
  group_id INTEGER NOT NULL REFERENCES user_groups(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, role_id));

CREATE TABLE IF NOT EXISTS api_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, prefix TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,   -- chỉ lưu SHA-256, không lưu mã gốc
  user_id INTEGER NOT NULL REFERENCES users(id),                                -- tài khoản dịch vụ
  scope TEXT NOT NULL DEFAULT 'read',                                           -- read | write
  modules TEXT NOT NULL DEFAULT '[]',                                           -- JSON: module được gọi
  expires_at TEXT, last_used_at TEXT, last_used_ip TEXT, use_count INTEGER NOT NULL DEFAULT 0,
  revoked_at TEXT, revoked_by INTEGER, note TEXT,
  created_by INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS api_token_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_id INTEGER NOT NULL, method TEXT, path TEXT, status INTEGER, ip TEXT, ms INTEGER, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_api_token_logs ON api_token_logs(token_id, id);
CREATE INDEX IF NOT EXISTS idx_api_token_logs_created ON api_token_logs(created_at);

CREATE TABLE IF NOT EXISTS webhooks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, url TEXT NOT NULL, events TEXT NOT NULL DEFAULT '[]',
  secret TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
  last_status TEXT, last_delivery_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  webhook_id INTEGER NOT NULL, event TEXT NOT NULL, payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',            -- pending | success | failed
  attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT,
  http_status INTEGER, duration_ms INTEGER, last_error TEXT, manual INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, delivered_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries ON webhook_deliveries(webhook_id, id);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_due ON webhook_deliveries(status, next_attempt_at);

CREATE TABLE IF NOT EXISTS handover_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_user_id INTEGER NOT NULL, to_user_id INTEGER NOT NULL, actor_id INTEGER,
  results TEXT, total INTEGER NOT NULL DEFAULT 0, disabled_account INTEGER NOT NULL DEFAULT 0, note TEXT,
  created_at TEXT NOT NULL);
`,
  },
  {
    // Tệp đính kèm của hàng đợi thư (cổng Rust xếp thư, tiến trình Node gửi).
    id: '005_mail_attachments',
    sql: `
CREATE TABLE IF NOT EXISTS email_attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, mail_id INTEGER NOT NULL, name TEXT NOT NULL, content BLOB NOT NULL);
CREATE INDEX IF NOT EXISTS idx_email_attachments_mail ON email_attachments(mail_id);
`,
  },
];
