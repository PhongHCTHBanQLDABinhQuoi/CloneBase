-- 0002_news.sql — Phân hệ BẢNG TIN (news), neo 1-1 theo lược đồ Node (server/modules/news/index.js).
-- A4: tạo để gateway Rust phục vụ /api/news trong giai đoạn chuyển tiếp (Node có thể chưa chạy).
-- Dùng IF NOT EXISTS để KHÔNG đụng bản Node (Node tự tạo cùng các bảng này khi chạy); cột khớp đúng tên/kiểu.

CREATE TABLE IF NOT EXISTS news_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT, color TEXT, sort_order INTEGER DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);

CREATE TABLE IF NOT EXISTS news_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL DEFAULT 'post',               -- announcement | post | question | idea
  category_id INTEGER, title TEXT NOT NULL, body TEXT,
  audience TEXT NOT NULL DEFAULT 'all',            -- all | depts (danh sách ở news_post_depts)
  pinned INTEGER NOT NULL DEFAULT 0,
  important INTEGER NOT NULL DEFAULT 0,            -- yêu cầu xác nhận đã đọc
  allow_comments INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'published',        -- draft | published | hidden
  publish_at TEXT,                                 -- thời điểm hiển thị (hẹn giờ nếu ở tương lai)
  notified_at TEXT,
  author_id INTEGER NOT NULL,
  idea_status TEXT, idea_note TEXT, idea_effect TEXT, idea_decided_by INTEGER, idea_decided_at TEXT, applied_at TEXT,
  resolved INTEGER NOT NULL DEFAULT 0, resolved_at TEXT, accepted_comment_id INTEGER,
  view_count INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_by INTEGER, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_news_posts_pub ON news_posts(status, publish_at);
CREATE INDEX IF NOT EXISTS idx_news_posts_type ON news_posts(type);
CREATE INDEX IF NOT EXISTS idx_news_posts_author ON news_posts(author_id);

CREATE TABLE IF NOT EXISTS news_post_depts (
  post_id INTEGER NOT NULL REFERENCES news_posts(id) ON DELETE CASCADE, department_id INTEGER NOT NULL,
  PRIMARY KEY (post_id, department_id));

CREATE TABLE IF NOT EXISTS news_reads (
  post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, read_at TEXT, confirmed_at TEXT,
  PRIMARY KEY (post_id, user_id));
CREATE INDEX IF NOT EXISTS idx_news_reads_user ON news_reads(user_id);

CREATE TABLE IF NOT EXISTS news_likes (
  post_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at TEXT, PRIMARY KEY (post_id, user_id));
