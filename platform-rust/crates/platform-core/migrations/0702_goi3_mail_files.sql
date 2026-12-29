-- Gói 3: tệp đính kèm cho hàng đợi thư (hợp đồng, quyết định, chứng nhận).
-- Nội dung nằm trong bảng (không tham chiếu đường dẫn) và được xóa sau khi gửi xong.
CREATE TABLE IF NOT EXISTS email_attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mail_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  content BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_attachments_mail ON email_attachments(mail_id);
