-- Trường khai báo thêm, đặt RIÊNG cho từng loại nghỉ (nghỉ ốm hỏi số giấy nghỉ BHXH,
-- nghỉ việc riêng hỏi quan hệ thân nhân…). Giá trị theo từng đơn.
CREATE TABLE IF NOT EXISTS to_fields (
  id INTEGER PRIMARY KEY AUTOINCREMENT, type_id INTEGER NOT NULL, label TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'text', options TEXT, required INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_to_fields_type ON to_fields (type_id);

CREATE TABLE IF NOT EXISTS to_field_values (
  request_id INTEGER NOT NULL, field_id INTEGER NOT NULL, value TEXT NOT NULL,
  PRIMARY KEY (request_id, field_id));
