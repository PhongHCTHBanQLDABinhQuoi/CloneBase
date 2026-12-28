-- 0151 (gói 5): cảm xúc, trả lời lồng nhau, tắt thông báo theo bài, cây tri thức và xác nhận đã đọc.
CREATE TABLE IF NOT EXISTS news_reactions (
  post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, kind TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (post_id, user_id));
CREATE TABLE IF NOT EXISTS news_reply_links (
  comment_id INTEGER PRIMARY KEY, parent_id INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS news_mutes (
  post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (post_id, user_id));
CREATE TABLE IF NOT EXISTS news_kb_tree (
  article_id INTEGER PRIMARY KEY, parent_id INTEGER, require_ack INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS news_kb_acks (
  article_id INTEGER NOT NULL, user_id INTEGER NOT NULL, version INTEGER NOT NULL, acked_at TEXT NOT NULL,
  PRIMARY KEY (article_id, user_id));
