-- 0035_node_core_parity — bù phần lược đồ LÕI mà Node sở hữu nhưng CSDL do cổng Rust dựng trước còn thiếu.
--
-- Bối cảnh: `0001_node_core.sql` chỉ là bộ khởi tạo dự phòng rút gọn. Trên CSDL mà cổng Rust chạy TRƯỚC
-- Node, nhiều bảng/cột lõi không tồn tại nên các tuyến native dùng tới chúng báo "no such table/column":
--   * CSDL hoàn toàn mới (chỉ Rust): thiếu 15 bảng — settings, audit_logs, notifications, files, và 11 bảng dưới.
--   * `data/app.db` thật (Node mới áp đúng migration lõi đầu tiên): thiếu 11 bảng — user_backup_codes,
--     login_challenges, login_history, password_resets, email_queue, rate_events, api_tokens, api_token_logs,
--     webhooks, webhook_deliveries, handover_logs — cùng cột notifications.action (≈30 phân hệ chèn thông báo
--     có cột này), users.avatar_updated_at và 7 cột của user_groups / user_group_members.
-- Bộ kiểm GATE không bắt được vì CSDL kiểm thử luôn do Node dựng trước.
--
-- DDL sao y lược đồ của Node (lấy từ sqlite_master của CSDL do Node dựng; đã bỏ chú thích). Mọi lệnh đều
-- idempotent; ALTER … ADD COLUMN gặp cột đã có thì runner chịu lỗi bỏ qua đúng lỗi đó
-- (platform-core/src/migrate.rs). KHÔNG chứa dữ liệu.


-- ── Bảng lõi còn thiếu ──

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY, value TEXT, updated_at TEXT, updated_by INTEGER);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER, action TEXT NOT NULL, entity TEXT, entity_id INTEGER,
  summary TEXT, data TEXT, ip TEXT, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, type TEXT, title TEXT NOT NULL, body TEXT, link TEXT,
  entity TEXT, entity_id INTEGER, actor_id INTEGER,
  is_read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, action INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  original_name TEXT NOT NULL, stored_path TEXT NOT NULL, mime TEXT, size INTEGER, sha256 TEXT,
  uploaded_by INTEGER, entity TEXT, entity_id INTEGER,
  created_at TEXT, deleted_at TEXT, deleted_by INTEGER);

CREATE TABLE IF NOT EXISTS user_backup_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL, used_at TEXT, created_at TEXT);

CREATE TABLE IF NOT EXISTS login_challenges (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  remember INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0,
  ip TEXT, created_at TEXT, expires_at TEXT);

CREATE TABLE IF NOT EXISTS login_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER, username TEXT, success INTEGER NOT NULL,
  method TEXT,
  reason TEXT, ip TEXT, browser TEXT, user_agent TEXT, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS password_resets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE, ip TEXT, created_at TEXT, expires_at TEXT, used_at TEXT);

CREATE TABLE IF NOT EXISTS email_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  to_addr TEXT NOT NULL, user_id INTEGER, kind TEXT, priority INTEGER NOT NULL DEFAULT 0,
  subject TEXT NOT NULL, body_text TEXT, body_html TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT, next_attempt_at TEXT,
  created_at TEXT NOT NULL, sent_at TEXT);

CREATE TABLE IF NOT EXISTS rate_events (key TEXT NOT NULL, at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS api_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, prefix TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  scope TEXT NOT NULL DEFAULT 'read',
  modules TEXT NOT NULL DEFAULT '[]',
  expires_at TEXT, last_used_at TEXT, last_used_ip TEXT, use_count INTEGER NOT NULL DEFAULT 0,
  revoked_at TEXT, revoked_by INTEGER, note TEXT,
  created_by INTEGER, created_at TEXT);

CREATE TABLE IF NOT EXISTS api_token_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_id INTEGER NOT NULL, method TEXT, path TEXT, status INTEGER, ip TEXT, ms INTEGER, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS webhooks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, url TEXT NOT NULL, events TEXT NOT NULL DEFAULT '[]',
  secret TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
  last_status TEXT, last_delivery_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  webhook_id INTEGER NOT NULL, event TEXT NOT NULL, payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT,
  http_status INTEGER, duration_ms INTEGER, last_error TEXT, manual INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, delivered_at TEXT, updated_at TEXT);

CREATE TABLE IF NOT EXISTS handover_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_user_id INTEGER NOT NULL, to_user_id INTEGER NOT NULL, actor_id INTEGER,
  results TEXT, total INTEGER NOT NULL DEFAULT 0, disabled_account INTEGER NOT NULL DEFAULT 0, note TEXT,
  created_at TEXT NOT NULL);

-- ── Cột còn thiếu trên bảng đã có ──

ALTER TABLE notifications ADD COLUMN action INTEGER NOT NULL DEFAULT 0;

ALTER TABLE users ADD COLUMN avatar_updated_at TEXT;

ALTER TABLE user_groups ADD COLUMN code TEXT;

ALTER TABLE user_groups ADD COLUMN decision_ref TEXT;

ALTER TABLE user_groups ADD COLUMN start_date TEXT;

ALTER TABLE user_groups ADD COLUMN end_date TEXT;

ALTER TABLE user_groups ADD COLUMN created_by INTEGER;

ALTER TABLE user_group_members ADD COLUMN added_by INTEGER;

ALTER TABLE user_group_members ADD COLUMN added_at TEXT;

-- ── Chỉ mục còn thiếu ──

CREATE INDEX IF NOT EXISTS idx_users_dept ON users(department_id);

CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);

CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity, entity_id);

CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_logs(user_id);

CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, is_read);

CREATE INDEX IF NOT EXISTS idx_files_entity ON files(entity, entity_id);

CREATE INDEX IF NOT EXISTS idx_backup_codes_user ON user_backup_codes(user_id);

CREATE INDEX IF NOT EXISTS idx_login_hist_user ON login_history(user_id, id);

CREATE INDEX IF NOT EXISTS idx_login_hist_created ON login_history(created_at);

CREATE INDEX IF NOT EXISTS idx_pw_resets_user ON password_resets(user_id);

CREATE INDEX IF NOT EXISTS idx_email_queue_status ON email_queue(status, next_attempt_at);

CREATE INDEX IF NOT EXISTS idx_rate_events ON rate_events(key, at);

CREATE INDEX IF NOT EXISTS idx_notif_user_action ON notifications(user_id, action);

CREATE INDEX IF NOT EXISTS idx_group_members_user ON user_group_members(user_id);

CREATE INDEX IF NOT EXISTS idx_api_token_logs ON api_token_logs(token_id, id);

CREATE INDEX IF NOT EXISTS idx_api_token_logs_created ON api_token_logs(created_at);

CREATE INDEX IF NOT EXISTS idx_webhook_deliveries ON webhook_deliveries(webhook_id, id);

CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_due ON webhook_deliveries(status, next_attempt_at);

CREATE INDEX IF NOT EXISTS idx_news_idea_hist ON news_idea_history(post_id);

CREATE INDEX IF NOT EXISTS idx_news_poll_votes_user ON news_poll_votes(post_id, user_id);

CREATE INDEX IF NOT EXISTS idx_news_events_start ON news_events(start_at);

CREATE INDEX IF NOT EXISTS idx_news_review_hist ON news_review_history(post_id);

CREATE INDEX IF NOT EXISTS idx_news_post_users_user ON news_post_users(user_id);

CREATE INDEX IF NOT EXISTS idx_news_saved_user ON news_saved(user_id);

CREATE INDEX IF NOT EXISTS idx_news_follows_user ON news_follows(user_id);

CREATE INDEX IF NOT EXISTS idx_news_points_user ON news_points(user_id);

CREATE INDEX IF NOT EXISTS idx_news_kb_cat ON news_kb_articles(category_id);

CREATE INDEX IF NOT EXISTS idx_news_kb_ver ON news_kb_versions(article_id, version);
