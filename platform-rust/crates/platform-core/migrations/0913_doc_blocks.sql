-- Dòng 583: SOẠN THẢO THEO KHỐI, NHẮC @ và NHÚNG THẺ cho tài liệu soạn trong hệ thống.
--
-- Trước đây một tài liệu chỉ là một khối HTML. Không có cách nào nói "đoạn thứ ba" một cách bền
-- vững: chèn một đoạn ở trên là mọi số thứ tự lệch hết, nên bình luận gắn đoạn (dòng 584) chỉ bám
-- được vào vị trí chứ không bám vào NỘI DUNG. Không có cách nhắc tên ai trong tài liệu, và muốn
-- dẫn sang một tệp hay một đề xuất thì chỉ dán được đường dẫn trần.
--
-- Nay mỗi khối (đoạn, đề mục, danh sách, bảng, trích dẫn) mang một MÃ KHỐI cố định, do máy chủ
-- sinh ra và giữ nguyên qua mọi lần lưu. Bảng dưới là CHỈ MỤC các khối, dựng lại sau mỗi lần lưu —
-- nội dung thật vẫn nằm trong `drive_docs.html`, đây chỉ là bản tra để hiện mục lục, để bình luận
-- bám vào và để biết khối nào đổi.

CREATE TABLE IF NOT EXISTS drive_doc_blocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  drive_file_id INTEGER NOT NULL,
  block_key TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  -- p | h1..h4 | ul | ol | blockquote | pre | table
  type TEXT NOT NULL DEFAULT 'p',
  -- Phần chữ trần của khối, cắt ngắn: dùng cho mục lục và cho tìm kiếm, không phải bản lưu.
  text TEXT,
  updated_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_blocks_key ON drive_doc_blocks(drive_file_id, block_key);
CREATE INDEX IF NOT EXISTS idx_doc_blocks_doc ON drive_doc_blocks(drive_file_id, sort_order);

-- Ai đã được nhắc trong tài liệu nào, ở khối nào. Có dòng ở đây nghĩa là ĐÃ báo rồi — lần lưu sau
-- không báo lại, để sửa một dấu phẩy không làm người ta nhận mười cái thông báo.
CREATE TABLE IF NOT EXISTS drive_doc_mentions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  drive_file_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  block_key TEXT,
  created_by INTEGER,
  created_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_mentions ON drive_doc_mentions(drive_file_id, user_id);
