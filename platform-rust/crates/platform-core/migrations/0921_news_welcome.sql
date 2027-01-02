-- Dòng 611 — TRANG "CHÀO ĐÓN" thành viên mới.
--
-- Trước đây chỉ có khối nhỏ "Thành viên mới" ở cột bên phải bản tin. Trang chào đón là nơi gộp:
-- lời chào của cơ quan (trang `welcome` do HC-TH soạn), danh sách người mới vào, và LỜI CHÀO của
-- đồng nghiệp gửi tới từng người.
--
-- Mỗi người chỉ chào một người mới MỘT LẦN (khóa duy nhất): không thì lời chào thành nơi spam, và
-- người mới mở ra thấy hai mươi dòng của cùng một người.
CREATE TABLE IF NOT EXISTS news_welcome_greets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,            -- thành viên mới được chào
  by_user_id INTEGER NOT NULL,         -- người gửi lời chào
  message TEXT,
  created_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_news_greet ON news_welcome_greets(user_id, by_user_id);
CREATE INDEX IF NOT EXISTS idx_news_greet_user ON news_welcome_greets(user_id, id);
