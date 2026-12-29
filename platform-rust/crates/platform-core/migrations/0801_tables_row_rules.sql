-- Luật xem dòng của Bảng dữ liệu (chỉ cổng Rust dùng; Node không đọc bảng này).
CREATE TABLE IF NOT EXISTS tbl_row_rules (
  table_id INTEGER PRIMARY KEY,
  rules TEXT NOT NULL,
  updated_by INTEGER,
  updated_at TEXT);
