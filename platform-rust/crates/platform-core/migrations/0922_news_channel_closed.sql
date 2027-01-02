-- 0922 — Kênh tin tức ĐÓNG/LƯU TRỮ.
--
-- Kênh của một việc đã xong (một đợt công tác, một hội nghị) thì không nên xóa: nội dung vẫn cần
-- tra cứu. Nhưng để mở thì người ta lại đăng bài mới vào chỗ không còn ai theo dõi. `closed_at`
-- cho phép ĐÓNG: đọc tiếp được, đăng bài mới thì không.
ALTER TABLE news_channels ADD COLUMN closed_at TEXT;
ALTER TABLE news_channels ADD COLUMN closed_by INTEGER;
