-- 0103_goi1_chat — Gói 1: thẻ ngữ cảnh, danh mục, nhãn cá nhân, liên kết mời, chủ đề (kênh con), nhắc khẩn, bản nháp.
CREATE TABLE IF NOT EXISTS rs_chat_tabs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  title TEXT NOT NULL, url TEXT NOT NULL, created_by INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_rs_chat_tabs_conv ON rs_chat_tabs(conversation_id);

CREATE TABLE IF NOT EXISTS rs_chat_categories (
  conversation_id INTEGER PRIMARY KEY REFERENCES chat_conversations(id) ON DELETE CASCADE,
  category TEXT NOT NULL, updated_by INTEGER, updated_at TEXT);

CREATE TABLE IF NOT EXISTS rs_chat_labels (
  user_id INTEGER NOT NULL, conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  PRIMARY KEY (user_id, conversation_id, label));

CREATE TABLE IF NOT EXISTS rs_chat_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE, prefix TEXT NOT NULL,
  created_by INTEGER NOT NULL, created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL, max_uses INTEGER NOT NULL, uses INTEGER NOT NULL DEFAULT 0, revoked_at TEXT);
CREATE INDEX IF NOT EXISTS idx_rs_chat_invites_conv ON rs_chat_invites(conversation_id);

CREATE TABLE IF NOT EXISTS rs_chat_topics (
  conversation_id INTEGER PRIMARY KEY REFERENCES chat_conversations(id) ON DELETE CASCADE,
  parent_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  created_by INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_rs_chat_topics_parent ON rs_chat_topics(parent_id);

-- Rời hoặc bị đưa ra khỏi nhóm cha thì mất luôn quyền ở mọi chủ đề con (kể cả khi kênh tự động đồng bộ lại).
CREATE TRIGGER IF NOT EXISTS trg_rs_chat_topic_leave AFTER DELETE ON chat_members
BEGIN
  DELETE FROM chat_members WHERE user_id = OLD.user_id
    AND conversation_id IN (SELECT conversation_id FROM rs_chat_topics WHERE parent_id = OLD.conversation_id);
END;

CREATE TRIGGER IF NOT EXISTS trg_rs_chat_topic_close AFTER UPDATE OF deleted_at ON chat_conversations
WHEN NEW.deleted_at IS NOT NULL
BEGIN
  UPDATE chat_conversations SET deleted_at = NEW.deleted_at
   WHERE deleted_at IS NULL AND id IN (SELECT conversation_id FROM rs_chat_topics WHERE parent_id = NEW.id);
END;

CREATE TABLE IF NOT EXISTS rs_chat_urgent (
  message_id INTEGER PRIMARY KEY REFERENCES chat_messages(id) ON DELETE CASCADE,
  by_user INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_rs_chat_urgent_by ON rs_chat_urgent(by_user, created_at);

CREATE TABLE IF NOT EXISTS rs_chat_drafts (
  user_id INTEGER NOT NULL, conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  body TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, conversation_id));
