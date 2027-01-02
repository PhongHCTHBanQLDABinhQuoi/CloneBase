-- Dòng 584: bình luận gắn vào TỪNG ĐOẠN của văn bản, và trạng thái "đã giải quyết".
-- Trước đây bình luận chỉ treo vào cả thực thể (`entity`, `entity_id`) nên góp ý về một đoạn cụ
-- thể không chỉ được chỗ, và góp ý đã xử lý xong vẫn nằm lẫn với góp ý còn mở.
--   anchor      : mã đoạn / vùng được trỏ tới (do bên hiển thị đặt, VD "p12" hoặc "b3:10-48")
--   anchor_text : trích đúng đoạn chữ lúc bình luận, để còn đọc được khi văn bản đã sửa
--   parent_id   : bình luận trả lời trong cùng một mạch góp ý
--   resolved_at / resolved_by : đã giải quyết lúc nào, do ai
ALTER TABLE comments ADD COLUMN anchor TEXT;
ALTER TABLE comments ADD COLUMN anchor_text TEXT;
ALTER TABLE comments ADD COLUMN parent_id INTEGER;
ALTER TABLE comments ADD COLUMN resolved_at TEXT;
ALTER TABLE comments ADD COLUMN resolved_by INTEGER;
CREATE INDEX IF NOT EXISTS idx_comments_anchor ON comments(entity, entity_id, anchor);
