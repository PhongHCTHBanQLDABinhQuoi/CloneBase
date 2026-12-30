-- Duyệt bài tri thức trước khi đăng. Cột đặt tên và kiểu giống news_posts.
ALTER TABLE news_kb_articles ADD COLUMN review_status TEXT;
ALTER TABLE news_kb_articles ADD COLUMN review_note TEXT;
ALTER TABLE news_kb_articles ADD COLUMN submitted_at TEXT;
CREATE TABLE IF NOT EXISTS news_kb_review_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, article_id INTEGER NOT NULL, user_id INTEGER, action TEXT NOT NULL, note TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_news_kb_review_hist ON news_kb_review_history(article_id);
