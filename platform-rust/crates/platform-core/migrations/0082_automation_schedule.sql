-- 0082_automation_schedule — trình kích hoạt theo lịch (cấu hình trên luật + dấu đã chạy để không lặp).
ALTER TABLE auto_rules ADD COLUMN schedule TEXT;
CREATE TABLE IF NOT EXISTS auto_schedule_fires (
  rule_id INTEGER NOT NULL,
  fire_key TEXT NOT NULL,
  fired_at TEXT NOT NULL,
  PRIMARY KEY (rule_id, fire_key));
