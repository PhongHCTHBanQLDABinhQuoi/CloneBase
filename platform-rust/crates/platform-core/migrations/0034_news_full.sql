-- 0034_news_full.sql — Bảng tin đợt 8.2: kênh, bình chọn, sự kiện, duyệt bài, trang Đơn vị, hỏi đáp, điểm,
-- kho tri thức, thư viện. Lược đồ neo 1-1 theo Node (news/index.js 002_inside + 003_dot3).
-- Chỉ DDL + đánh dấu schema_migrations để Node (nếu chạy sau) không ALTER lại cột đã có.
-- Không đặt dấu chấm phẩy trong chú thích hay chuỗi (runner tách câu lệnh theo ký tự đó khi gặp cột trùng).
ALTER TABLE news_posts ADD COLUMN channel_id INTEGER;
ALTER TABLE news_categories ADD COLUMN review_required INTEGER NOT NULL DEFAULT 0;
ALTER TABLE news_categories ADD COLUMN reviewer_ids TEXT;
ALTER TABLE news_posts ADD COLUMN review_status TEXT;
ALTER TABLE news_posts ADD COLUMN review_note TEXT;
ALTER TABLE news_posts ADD COLUMN reviewed_by INTEGER;
ALTER TABLE news_posts ADD COLUMN reviewed_at TEXT;
ALTER TABLE news_posts ADD COLUMN submitted_at TEXT;
ALTER TABLE news_posts ADD COLUMN deleted_by INTEGER;
ALTER TABLE news_posts ADD COLUMN qa_topic_id INTEGER;
ALTER TABLE news_posts ADD COLUMN bounty INTEGER NOT NULL DEFAULT 0;
ALTER TABLE news_posts ADD COLUMN bounty_awarded_to INTEGER;
ALTER TABLE news_posts ADD COLUMN accepted_at TEXT;
ALTER TABLE news_posts ADD COLUMN kb_article_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_news_posts_channel ON news_posts(channel_id);
CREATE INDEX IF NOT EXISTS idx_news_posts_deleted ON news_posts(deleted_at);
CREATE INDEX IF NOT EXISTS idx_news_posts_topic ON news_posts(qa_topic_id);
CREATE TABLE IF NOT EXISTS news_idea_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL, user_id INTEGER,
  from_status TEXT, to_status TEXT, note TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS news_channels (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT, color TEXT,
  visibility TEXT NOT NULL DEFAULT 'private', owner_id INTEGER NOT NULL,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT,
  review_required INTEGER NOT NULL DEFAULT 0, reviewer_ids TEXT);
CREATE TABLE IF NOT EXISTS news_channel_members (
  channel_id INTEGER NOT NULL, user_id INTEGER NOT NULL, role TEXT NOT NULL DEFAULT 'member', added_by INTEGER, added_at TEXT,
  PRIMARY KEY (channel_id, user_id));
CREATE INDEX IF NOT EXISTS idx_news_chmem_user ON news_channel_members(user_id);
CREATE TABLE IF NOT EXISTS news_polls (
  post_id INTEGER PRIMARY KEY, multi INTEGER NOT NULL DEFAULT 0, max_choices INTEGER, anonymous INTEGER NOT NULL DEFAULT 0,
  allow_change INTEGER NOT NULL DEFAULT 1, results TEXT NOT NULL DEFAULT 'always', deadline TEXT,
  closed_at TEXT, closed_by INTEGER, end_notified_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS news_poll_options (
  id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL, label TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_news_poll_opt ON news_poll_options(post_id);
CREATE TABLE IF NOT EXISTS news_poll_votes (
  post_id INTEGER NOT NULL, option_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at TEXT,
  PRIMARY KEY (post_id, option_id, user_id));
CREATE TABLE IF NOT EXISTS news_events (
  post_id INTEGER PRIMARY KEY, start_at TEXT NOT NULL, end_at TEXT, location TEXT, organizer TEXT, organizer_user_id INTEGER,
  rsvp_enabled INTEGER NOT NULL DEFAULT 1, rsvp_deadline TEXT, capacity INTEGER, remind_minutes INTEGER NOT NULL DEFAULT 60,
  reminded_at TEXT, cancelled_at TEXT, cancelled_by INTEGER, cancel_reason TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS news_event_rsvps (
  post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, status TEXT NOT NULL, note TEXT, created_at TEXT, updated_at TEXT,
  PRIMARY KEY (post_id, user_id));
CREATE TABLE IF NOT EXISTS news_views (
  post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, first_at TEXT, last_at TEXT, view_count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (post_id, user_id));
CREATE TABLE IF NOT EXISTS news_user_prefs (
  user_id INTEGER PRIMARY KEY, hide_birthday INTEGER NOT NULL DEFAULT 0, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS news_review_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, post_id INTEGER NOT NULL, user_id INTEGER, action TEXT NOT NULL, note TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS news_post_users (post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY (post_id, user_id));
CREATE TABLE IF NOT EXISTS news_post_roles (post_id INTEGER NOT NULL, role_code TEXT NOT NULL, PRIMARY KEY (post_id, role_code));
CREATE TABLE IF NOT EXISTS news_pages (
  key TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT, sort_order INTEGER NOT NULL DEFAULT 0, updated_by INTEGER, updated_at TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS news_saved (post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at TEXT, PRIMARY KEY (post_id, user_id));
CREATE TABLE IF NOT EXISTS news_stars (post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at TEXT, PRIMARY KEY (post_id, user_id));
CREATE TABLE IF NOT EXISTS news_follows (
  target_type TEXT NOT NULL, target_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at TEXT, PRIMARY KEY (target_type, target_id, user_id));
CREATE TABLE IF NOT EXISTS news_qa_topics (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT, expert_ids TEXT, sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS news_answer_votes (
  comment_id INTEGER NOT NULL, user_id INTEGER NOT NULL, value INTEGER NOT NULL, created_at TEXT, PRIMARY KEY (comment_id, user_id));
CREATE TABLE IF NOT EXISTS news_points (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL, post_id INTEGER, note TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS news_kb_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT, sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS news_kb_articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT, category_id INTEGER, title TEXT NOT NULL, body TEXT, body_text TEXT, tags TEXT,
  version INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'published', published_at TEXT, author_id INTEGER NOT NULL, source_post_id INTEGER,
  view_count INTEGER NOT NULL DEFAULT 0, created_by INTEGER, created_at TEXT, updated_by INTEGER, updated_at TEXT, deleted_at TEXT, deleted_by INTEGER);
CREATE TABLE IF NOT EXISTS news_kb_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, article_id INTEGER NOT NULL, version INTEGER NOT NULL, title TEXT, body TEXT, tags TEXT, category_id INTEGER,
  note TEXT, created_by INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS news_library (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT, doc_type TEXT, format TEXT, file_id INTEGER, cover_file_id INTEGER,
  size INTEGER, download_count INTEGER NOT NULL DEFAULT 0, issued_date TEXT, content_text TEXT, indexed_at TEXT,
  created_by INTEGER, created_at TEXT, updated_by INTEGER, updated_at TEXT, deleted_at TEXT, deleted_by INTEGER);
CREATE TABLE IF NOT EXISTS schema_migrations (
  module TEXT NOT NULL, id TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  PRIMARY KEY (module, id));
INSERT OR IGNORE INTO schema_migrations (module, id) VALUES ('news', '002_inside');
INSERT OR IGNORE INTO schema_migrations (module, id) VALUES ('news', '003_dot3');
