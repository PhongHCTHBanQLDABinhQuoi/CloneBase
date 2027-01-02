-- Dòng 619 — Cổng nhân viên: GHI CHÚ cá nhân và TÀI LIỆU ghim (kiểu Xspace).
--
-- Cả hai đều là của RIÊNG một người: không chia sẻ, không bình luận, không ai khác đọc được —
-- kể cả quản trị viên, vì đây là chỗ ghi việc riêng chứ không phải hồ sơ công vụ.
CREATE TABLE IF NOT EXISTS portal_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  title TEXT, body TEXT,
  color TEXT,
  pinned INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_portal_notes_user ON portal_notes(user_id, pinned DESC, id DESC);

-- Tài liệu ghim: chỉ là LỐI TẮT tới một mục trong Kho tài liệu, không nhân bản tệp.
-- Chỉ ghim được tài liệu mà chính mình là chủ hoặc chính mình tạo ra — để cái lối tắt không
-- trở thành đường vòng đọc tài liệu của người khác khi quyền thay đổi về sau.
CREATE TABLE IF NOT EXISTS portal_pinned_docs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  drive_file_id INTEGER NOT NULL,
  note TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_portal_pin_doc ON portal_pinned_docs(user_id, drive_file_id) WHERE deleted_at IS NULL;
