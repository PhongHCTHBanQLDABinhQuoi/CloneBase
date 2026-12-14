-- 0020_automation.sql — phân hệ LIÊN KẾT TỰ ĐỘNG (luật "Khi <sự kiện> và <điều kiện> thì <hành động>").
-- Dialect SQLite, dùng CHUNG app.db với Node; khớp migration Node `server/modules/automation` (001_init).
-- IF NOT EXISTS: chạy lại / bảng đã do Node tạo đều an toàn.

CREATE TABLE IF NOT EXISTS auto_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, description TEXT, event TEXT NOT NULL,
  conditions TEXT NOT NULL DEFAULT '{}',             -- { match, groups:[{ match, items:[{ source, field, op, value }] }] }
  actions TEXT NOT NULL DEFAULT '[]',                -- [{ id, type, config }]
  enabled INTEGER NOT NULL DEFAULT 1,
  run_as INTEGER,                                    -- người lưu luật gần nhất: hành động chạy với quyền của người này
  template_key TEXT,
  run_count INTEGER NOT NULL DEFAULT 0, success_count INTEGER NOT NULL DEFAULT 0, fail_count INTEGER NOT NULL DEFAULT 0,
  nomatch_count INTEGER NOT NULL DEFAULT 0, denied_count INTEGER NOT NULL DEFAULT 0, loop_skip_count INTEGER NOT NULL DEFAULT 0,
  last_run_at TEXT, last_status TEXT, last_event_at TEXT,
  created_by INTEGER, updated_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_auto_rules_event ON auto_rules(event, enabled);

CREATE TABLE IF NOT EXISTS auto_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_id INTEGER NOT NULL, rule_name TEXT, event TEXT NOT NULL,
  payload TEXT,                                      -- payload đã làm sạch, rút gọn (≤ 8 KB)
  depth INTEGER NOT NULL DEFAULT 0, chain TEXT,      -- độ sâu chuỗi tự động, các luật đã chạy trước trong chuỗi
  status TEXT NOT NULL,                              -- running | success | partial | failed | skipped
  reason TEXT, results TEXT,                         -- [{ index, type, ok, message, ref }]
  run_as INTEGER, trigger TEXT,                      -- event | manual | retry
  retry_of INTEGER, retried_at TEXT, triggered_by INTEGER,
  started_at TEXT, finished_at TEXT, duration_ms INTEGER);
CREATE INDEX IF NOT EXISTS idx_auto_runs_rule ON auto_runs(rule_id, id);
CREATE INDEX IF NOT EXISTS idx_auto_runs_status ON auto_runs(status, id);
CREATE INDEX IF NOT EXISTS idx_auto_runs_time ON auto_runs(started_at);
