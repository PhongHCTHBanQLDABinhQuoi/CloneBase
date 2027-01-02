-- Dòng 600 — DANH MỤC NỘI QUY LAO ĐỘNG của riêng từng cơ quan, và sổ vi phạm nội quy.
--
-- Vì sao TÁCH khỏi sổ vi phạm của KPI (`kpi_violations`): sổ KPI bám quy chế chấm điểm (mã hành vi,
-- tiêu chí, điểm trừ) đã gắn sẵn trong mã theo quy chế hiện hành — đụng vào đó là đụng vào điểm của
-- người lao động. Nội quy lao động thì MỖI CƠ QUAN MỘT KHÁC, phải tự đặt được. Nên hai sổ đứng riêng:
-- ghi vi phạm nội quy KHÔNG tự trừ điểm KPI; muốn trừ điểm thì vẫn ghi một dòng ở sổ KPI như trước.
CREATE TABLE IF NOT EXISTS hrm_rule_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrm_rule_group_name ON hrm_rule_groups(name) WHERE deleted_at IS NULL;

-- Điều khoản trong một nhóm. `code` là số điều/khoản do cơ quan tự đặt (vd "2.1"), duy nhất trong nhóm.
-- `default_form` là hình thức xử lý gợi ý (nhắc nhở / khiển trách / kéo dài / cách chức / sa thải...):
-- CHỈ LÀ GỢI Ý, người ghi vẫn chọn lại được, vì còn tùy mức độ và lần tái phạm.
CREATE TABLE IF NOT EXISTS hrm_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id INTEGER NOT NULL,
  code TEXT NOT NULL,
  content TEXT NOT NULL,
  default_form TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_hrm_rules_group ON hrm_rules(group_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrm_rule_code ON hrm_rules(group_id, code) WHERE deleted_at IS NULL;

-- Sổ vi phạm nội quy: mỗi dòng là một lần vi phạm, kèm số và ngày biên bản (nếu đã lập).
-- `handled_at` = đã xử lý xong. Không có cột điểm: sổ này KHÔNG chấm điểm.
CREATE TABLE IF NOT EXISTS hrm_rule_violations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  rule_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  description TEXT,
  form TEXT,
  minutes_no TEXT, minutes_date TEXT,
  handled_at TEXT, handled_note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_hrm_rule_viol_user ON hrm_rule_violations(user_id, date);
CREATE INDEX IF NOT EXISTS idx_hrm_rule_viol_rule ON hrm_rule_violations(rule_id);
