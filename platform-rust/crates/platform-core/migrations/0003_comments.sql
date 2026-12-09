-- 0003_comments.sql — Bảng BÌNH LUẬN per-object dùng chung (neo theo server/core/schema.js của Node).
-- Mục đích hiện tại: để gateway Rust ĐẾM bình luận cho feed (news.comment_count…) và sẵn sàng cho
-- lõi comments về sau. CHƯA sở hữu route /api/comments ở Rust (còn để Node phục vụ các module chưa port).
-- IF NOT EXISTS: không đụng bản Node (Node tạo đúng bảng này khi chạy); cột khớp 1-1.

CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity TEXT NOT NULL, entity_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  body TEXT, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_comments_entity ON comments(entity, entity_id);
