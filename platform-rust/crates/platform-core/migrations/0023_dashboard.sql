-- 0023_dashboard — schema phân hệ Bảng điều hành (tương đương biểu đồ tổng hợp Base).
-- Port nguyên văn migration 001_boards của server/modules/dashboard/index.js. Module này CHỦ YẾU
-- chỉ ĐỌC số liệu từ bảng của các module khác (tasks, req_requests, wf_jobs, doc_incoming,
-- mt_meetings, to_requests...) — kiểm tra bảng tồn tại qua sqlite_master trước khi truy vấn, không
-- có bảng riêng cho phần đọc đó. CHỈ 2 bảng dash_* dưới đây là của riêng module (bảng tùy chỉnh).
-- KHÔNG sửa migration đã áp (sqlx checksum) — chỉ thêm số mới.

CREATE TABLE IF NOT EXISTS dash_boards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, description TEXT,
  owner_id INTEGER NOT NULL,
  widgets TEXT NOT NULL DEFAULT '[]',              -- JSON [{ key, size: 'half'|'full' }] theo thứ tự hiển thị
  preset TEXT,                                     -- kỳ mặc định: month | last_month | quarter | year | d30 | d90
  created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_dash_boards_owner ON dash_boards(owner_id);

CREATE TABLE IF NOT EXISTS dash_board_shares (
  board_id INTEGER NOT NULL REFERENCES dash_boards(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                              -- user | dept
  target_id INTEGER NOT NULL,
  PRIMARY KEY (board_id, kind, target_id));
CREATE INDEX IF NOT EXISTS idx_dash_shares_target ON dash_board_shares(kind, target_id);
