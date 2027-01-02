-- Dòng 541 — chia sẻ một CHẾ ĐỘ XEM chỉ đọc, có THU HẸP quyền dữ liệu.
--
-- `config.audience` đã có từ trước nhưng chỉ *ẩn chế độ xem khỏi danh sách*: quyền dữ liệu vẫn theo
-- vai trò bảng, nên nó không chia sẻ được gì cho người chưa có quyền.
--
-- Ở đây mỗi hàng là một người (hoặc một phòng) được xem ĐÚNG một chế độ xem: đúng các cột chế độ xem
-- chọn, đúng các dòng bộ lọc của nó giữ lại, chỉ đọc, có hạn, thu hồi được.
--
-- CỐ Ý KHÔNG có liên kết công khai/ẩn danh. Bảng dữ liệu ở đây chứa hồ sơ người dân; một đường dẫn
-- đoán được hay chuyển tiếp được là cách rò dữ liệu mà không ai biết ai đã xem.
CREATE TABLE IF NOT EXISTS tbl_view_shares (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  view_id INTEGER NOT NULL,
  table_id INTEGER NOT NULL,
  kind TEXT NOT NULL,            -- 'user' | 'dept'
  ref_id INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  expires_at TEXT,               -- bắt buộc khi tạo; quá hạn là hết xem, không cần ai thu hồi
  revoked_at TEXT,
  revoked_by INTEGER,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tbl_view_shares ON tbl_view_shares(view_id, kind, ref_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_tbl_view_shares_ref ON tbl_view_shares(kind, ref_id) WHERE revoked_at IS NULL;
