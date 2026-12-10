-- 0005_requests.sql — phân hệ "Đề xuất / Quy trình phê duyệt" (requests), neo native theo lược đồ Node.
-- Gộp toàn bộ migration Node của module requests (001_init + 002_base_request + 003_uy_quyen_mo_rong
-- + 004_dot3_mo_rong) thành CREATE TABLE IF NOT EXISTS đủ cột, để bản Rust tự chủ trên app.db dùng chung.
-- Cột created_at đặt DEFAULT datetime('now','localtime') vì các INSERT của requests.rs không set created_at.
-- LƯU Ý: vì gộp sẵn mọi cột, nếu sau này Node chạy lại migration 002/003/004 trên cùng app.db thì các
-- lệnh ALTER ADD COLUMN của Node sẽ trùng cột (quyết định chiến lược DB dùng chung để HCTH chốt).

CREATE TABLE IF NOT EXISTS req_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  group_name TEXT,
  description TEXT,
  fields TEXT NOT NULL DEFAULT '[]',
  steps TEXT NOT NULL DEFAULT '[]',
  default_followers TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER DEFAULT 0,
  counter_enabled INTEGER NOT NULL DEFAULT 0,
  counter_pattern TEXT,
  counter_start INTEGER NOT NULL DEFAULT 1,
  counter_value INTEGER NOT NULL DEFAULT 0,
  attach_label TEXT,
  attach_required INTEGER NOT NULL DEFAULT 0,
  allow_users TEXT NOT NULL DEFAULT '[]',
  allow_depts TEXT NOT NULL DEFAULT '[]',
  allow_roles TEXT NOT NULL DEFAULT '[]',
  sla_editable INTEGER NOT NULL DEFAULT 0,
  print_approved_only INTEGER NOT NULL DEFAULT 0,
  cond_followers TEXT NOT NULL DEFAULT '[]',
  created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS req_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT,
  code_year INTEGER,
  code_seq INTEGER,
  type_id INTEGER NOT NULL,
  type_name TEXT,
  fields TEXT NOT NULL DEFAULT '[]',
  title TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  urgent INTEGER NOT NULL DEFAULT 0,
  requester_id INTEGER NOT NULL,
  department_id INTEGER,
  status TEXT NOT NULL DEFAULT 'draft',
  round INTEGER NOT NULL DEFAULT 0,
  current_step_id INTEGER,
  submitted_at TEXT,
  decided_at TEXT,
  decided_note TEXT,
  approver_choices TEXT NOT NULL DEFAULT '{}',
  counter_no INTEGER,
  counter_label TEXT,
  invalidated_at TEXT,
  invalidated_by INTEGER,
  invalidate_reason TEXT,
  sla_overrides TEXT NOT NULL DEFAULT '{}',
  created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT,
  deleted_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_req_code ON req_requests(code) WHERE code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_req_requester ON req_requests(requester_id, status);
CREATE INDEX IF NOT EXISTS idx_req_type ON req_requests(type_id);
CREATE INDEX IF NOT EXISTS idx_req_dept ON req_requests(department_id);

CREATE TABLE IF NOT EXISTS req_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL,
  round INTEGER NOT NULL,
  step_no INTEGER NOT NULL,
  name TEXT NOT NULL,
  approver_type TEXT,
  condition_text TEXT,
  status TEXT NOT NULL DEFAULT 'waiting',
  skip_reason TEXT,
  activated_at TEXT,
  decided_at TEXT,
  reminded_at TEXT,
  step_key TEXT,
  mode TEXT,
  sla_hours REAL,
  due_at TEXT,
  overdue_at TEXT,
  cond_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_req_steps_req ON req_steps(request_id, round);
CREATE INDEX IF NOT EXISTS idx_req_steps_due ON req_steps(status, due_at);

CREATE TABLE IF NOT EXISTS req_approvers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  step_id INTEGER NOT NULL,
  request_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  grp INTEGER NOT NULL DEFAULT 1,
  kind TEXT NOT NULL DEFAULT 'auto',
  status TEXT NOT NULL DEFAULT 'pending',
  note TEXT,
  acted_at TEXT,
  added_by INTEGER,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  sla_reminded_at TEXT,
  acted_by INTEGER,
  replaced_from INTEGER
);
CREATE INDEX IF NOT EXISTS idx_req_appr_user ON req_approvers(user_id, status);
CREATE INDEX IF NOT EXISTS idx_req_appr_step ON req_approvers(step_id);
CREATE INDEX IF NOT EXISTS idx_req_appr_req ON req_approvers(request_id);
CREATE INDEX IF NOT EXISTS idx_req_appr_acted ON req_approvers(acted_by);

CREATE TABLE IF NOT EXISTS req_followers (
  request_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  PRIMARY KEY (request_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_req_fol_user ON req_followers(user_id);

CREATE TABLE IF NOT EXISTS req_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL,
  user_id INTEGER,
  action TEXT,
  text TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  on_behalf_of INTEGER
);
CREATE INDEX IF NOT EXISTS idx_req_hist ON req_history(request_id);

CREATE TABLE IF NOT EXISTS req_stars (
  request_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  PRIMARY KEY (request_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_req_stars_user ON req_stars(user_id);

CREATE TABLE IF NOT EXISTS req_task_links (
  request_id INTEGER NOT NULL,
  task_id INTEGER NOT NULL,
  created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  PRIMARY KEY (request_id, task_id)
);
CREATE INDEX IF NOT EXISTS idx_req_task_task ON req_task_links(task_id);

CREATE TABLE IF NOT EXISTS req_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id INTEGER NOT NULL,
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  note TEXT,
  created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_req_links_uq ON req_links(request_id, target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_req_links_target ON req_links(target_type, target_id);

CREATE TABLE IF NOT EXISTS req_print_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  file_id INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_req_print_type ON req_print_templates(type_id);

CREATE TABLE IF NOT EXISTS req_locked_files (
  file_id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL,
  locked_by INTEGER,
  locked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_req_locked_req ON req_locked_files(request_id);

CREATE TABLE IF NOT EXISTS req_labels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_name TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'blue',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_req_labels_group ON req_labels(group_name);

CREATE TABLE IF NOT EXISTS req_request_labels (
  request_id INTEGER NOT NULL,
  label_id INTEGER NOT NULL,
  created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  PRIMARY KEY (request_id, label_id)
);
CREATE INDEX IF NOT EXISTS idx_req_rl_label ON req_request_labels(label_id);
