-- Dòng 544: luồng duyệt NHIỀU BƯỚC cho từng loại nghỉ.
-- Trước đây mỗi đơn chỉ một cấp duyệt (approver_rule). Nay một loại nghỉ có thể cấu hình
-- chuỗi bước: ví dụ Phụ trách phòng → Lãnh đạo Ban → Giám đốc. Mỗi bước có thể chỉ áp dụng
-- khi số ngày nghỉ từ một ngưỡng trở lên (min_days), nên cùng một loại nghỉ có thể một bước
-- với đơn ngắn và ba bước với đơn dài.
CREATE TABLE IF NOT EXISTS to_type_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type_id INTEGER NOT NULL,
  seq INTEGER NOT NULL,                       -- thứ tự bước, 1 là bước đầu
  level TEXT NOT NULL DEFAULT 'head',         -- head | leader | director | user
  user_id INTEGER,                            -- chỉ dùng khi level = 'user'
  min_days REAL,                              -- bước chỉ áp dụng khi số ngày >= ngưỡng này
  note TEXT,
  created_at TEXT,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_to_type_steps ON to_type_steps(type_id, seq);

-- Nhật ký từng bước của một đơn: ai duyệt bước nào, lúc nào, ghi chú gì.
CREATE TABLE IF NOT EXISTS to_request_steps (
  request_id INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  level TEXT,
  approver_id INTEGER,                        -- người được giao bước này
  decision TEXT,                              -- approve | reject (trống = đang chờ)
  decided_by INTEGER,
  decided_at TEXT,
  note TEXT,
  PRIMARY KEY (request_id, seq)
);

-- Bước đang chờ của đơn (trống = loại nghỉ không cấu hình nhiều bước, duyệt một cấp như cũ).
ALTER TABLE to_requests ADD COLUMN step_seq INTEGER;
