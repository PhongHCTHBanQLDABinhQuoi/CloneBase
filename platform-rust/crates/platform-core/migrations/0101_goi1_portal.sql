-- 0101_goi1_portal — Gói 1 (nền tảng làm việc): tùy chọn cá nhân của Cổng và lối tắt cấp cơ quan.
-- Bảng tiền tố rs_ = chỉ Rust dùng (Node không biết tới). Số 01xx để không trùng số với các gói khác chạy song song.
CREATE TABLE IF NOT EXISTS rs_portal_user_prefs (
  user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  pinned        TEXT NOT NULL DEFAULT '[]',   -- mã ứng dụng đã ghim, theo thứ tự
  hidden_blocks TEXT NOT NULL DEFAULT '[]',   -- mã khối đã ẩn trên Cổng
  block_order   TEXT NOT NULL DEFAULT '[]',   -- thứ tự khối do người dùng xếp
  home_board_id INTEGER,                      -- bảng điều hành mở mặc định
  updated_at    TEXT
);

CREATE TABLE IF NOT EXISTS rs_portal_quick_links (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  label      TEXT NOT NULL,
  url        TEXT NOT NULL,                   -- chỉ đường dẫn nội bộ bắt đầu bằng một dấu '/'
  icon       TEXT NOT NULL DEFAULT 'grid',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_at TEXT,
  updated_at TEXT,
  deleted_at TEXT
);
