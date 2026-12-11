-- 0016_chat — schema phân hệ TIN NHẮN NỘI BỘ (tiền tố chat_). Dialect SQLite.
-- Port nguyên văn 2 migration Node: 001_init + 002_dot3 (server/modules/chat/index.js + extra.js).
-- Cột đợt 3 (thread_*, bot_name, forwarded_*, meta) gộp thẳng vào CREATE chat_messages.
-- KHÔNG sửa migration đã áp (sqlx checksum) — chỉ thêm số mới.

CREATE TABLE IF NOT EXISTS chat_conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'group',
  name TEXT, description TEXT, color TEXT,
  direct_key TEXT UNIQUE,
  auto_scope TEXT,
  department_id INTEGER, include_subdepts INTEGER NOT NULL DEFAULT 1, auto_roles TEXT,
  admin_only_post INTEGER NOT NULL DEFAULT 0,
  last_message_id INTEGER, last_message_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_chat_conv_auto ON chat_conversations(auto_scope) WHERE auto_scope IS NOT NULL;

CREATE TABLE IF NOT EXISTS chat_members (
  conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  source TEXT NOT NULL DEFAULT 'manual',
  pinned INTEGER NOT NULL DEFAULT 0, muted INTEGER NOT NULL DEFAULT 0,
  last_read_id INTEGER NOT NULL DEFAULT 0, last_read_at TEXT,
  joined_at TEXT,
  PRIMARY KEY (conversation_id, user_id));
CREATE INDEX IF NOT EXISTS idx_chat_members_user ON chat_members(user_id, conversation_id);

CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  user_id INTEGER,
  kind TEXT NOT NULL DEFAULT 'text',
  body TEXT, search_text TEXT,
  reply_to_id INTEGER, mentions TEXT,
  has_files INTEGER NOT NULL DEFAULT 0,
  pinned_at TEXT, pinned_by INTEGER,
  edited_at TEXT, recalled_at TEXT,
  created_at TEXT NOT NULL, updated_at TEXT, deleted_at TEXT,
  thread_root_id INTEGER, thread_count INTEGER NOT NULL DEFAULT 0, thread_last_at TEXT,
  bot_name TEXT, forwarded_from_id INTEGER, forwarded_from_name TEXT, meta TEXT);
CREATE INDEX IF NOT EXISTS idx_chat_msg_conv ON chat_messages(conversation_id, id);
CREATE INDEX IF NOT EXISTS idx_chat_msg_pinned ON chat_messages(conversation_id, pinned_at) WHERE pinned_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_chat_msg_thread ON chat_messages(thread_root_id) WHERE thread_root_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS chat_reactions (
  message_id INTEGER NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL, emoji TEXT NOT NULL, created_at TEXT,
  PRIMARY KEY (message_id, user_id, emoji));

CREATE TABLE IF NOT EXISTS chat_webhooks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id INTEGER NOT NULL, name TEXT NOT NULL, token_hash TEXT NOT NULL, token_hint TEXT,
  created_by INTEGER, created_at TEXT, revoked_at TEXT, revoked_by INTEGER, last_used_at TEXT, use_count INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_chat_webhooks_conv ON chat_webhooks(conversation_id);
CREATE TABLE IF NOT EXISTS chat_polls (
  message_id INTEGER PRIMARY KEY, multi INTEGER NOT NULL DEFAULT 0, anonymous INTEGER NOT NULL DEFAULT 0, deadline TEXT,
  closed_at TEXT, closed_by INTEGER, created_by INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS chat_poll_options (
  id INTEGER PRIMARY KEY AUTOINCREMENT, message_id INTEGER NOT NULL, label TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_chat_poll_opt ON chat_poll_options(message_id);
CREATE TABLE IF NOT EXISTS chat_poll_votes (
  message_id INTEGER NOT NULL, option_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at TEXT, PRIMARY KEY (message_id, option_id, user_id));
CREATE TABLE IF NOT EXISTS chat_saved (user_id INTEGER NOT NULL, message_id INTEGER NOT NULL, created_at TEXT, PRIMARY KEY (user_id, message_id));
CREATE TABLE IF NOT EXISTS chat_msg_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT, message_id INTEGER NOT NULL, kind TEXT NOT NULL, target_id INTEGER NOT NULL, created_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_chat_msg_links ON chat_msg_links(message_id);
CREATE TABLE IF NOT EXISTS chat_assistant_prefs (user_id INTEGER PRIMARY KEY, enabled INTEGER NOT NULL, updated_at TEXT);
CREATE TABLE IF NOT EXISTS chat_assistant_log (
  user_id INTEGER NOT NULL, day TEXT NOT NULL, conversation_id INTEGER, message_id INTEGER, created_at TEXT, PRIMARY KEY (user_id, day));
