-- 0025_onboarding — schema phân hệ Hội nhập – nghỉ việc (tiền tố ob_).
-- Port nguyên văn từ server/modules/onboarding/index.js (migrations 001_init + 002_self_steps), gộp ADD COLUMN
-- vào CREATE — dialect SQLite. KHÔNG sửa migration đã áp (sqlx checksum) — chỉ thêm số mới.

CREATE TABLE IF NOT EXISTS ob_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,                               -- onboard | offboard
  name TEXT NOT NULL, description TEXT, active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);

CREATE TABLE IF NOT EXISTS ob_template_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, template_id INTEGER NOT NULL REFERENCES ob_templates(id),
  sort_order INTEGER DEFAULT 0, title TEXT NOT NULL, description TEXT,
  owner_type TEXT NOT NULL DEFAULT 'role',          -- role | user | manager | employee
  owner_role TEXT, owner_user_id INTEGER,
  due_days INTEGER NOT NULL DEFAULT 0,              -- số ngày làm việc sau ngày bắt đầu
  require_approval INTEGER NOT NULL DEFAULT 0,
  item_kind TEXT NOT NULL DEFAULT 'task',           -- task | read_ack | form
  doc_url TEXT, form_fields TEXT,                   -- JSON khóa trường hồ sơ cần khai báo
  created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ob_tpl_items ON ob_template_items(template_id);

CREATE TABLE IF NOT EXISTS ob_processes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL, template_id INTEGER, template_name TEXT,
  employee_id INTEGER NOT NULL, department_id INTEGER, manager_id INTEGER,
  start_date TEXT NOT NULL, end_date TEXT,
  status TEXT NOT NULL DEFAULT 'active',            -- active | done | cancelled
  note TEXT, completed_at TEXT, cancelled_at TEXT, cancelled_by INTEGER, cancel_reason TEXT,
  probation_end TEXT,                               -- ngày hết thử việc
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ob_proc_emp ON ob_processes(employee_id, status);
CREATE INDEX IF NOT EXISTS idx_ob_proc_status ON ob_processes(status);

CREATE TABLE IF NOT EXISTS ob_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, process_id INTEGER NOT NULL REFERENCES ob_processes(id),
  template_item_id INTEGER, sort_order INTEGER DEFAULT 0, title TEXT NOT NULL, description TEXT,
  owner_type TEXT, owner_role TEXT, owner_id INTEGER, due_date TEXT, require_approval INTEGER NOT NULL DEFAULT 0,
  task_id INTEGER, status TEXT NOT NULL DEFAULT 'open',   -- open | pending | done | skipped
  done_at TEXT, done_by INTEGER, note TEXT,
  item_kind TEXT NOT NULL DEFAULT 'task', doc_url TEXT, form_fields TEXT, change_request_id INTEGER, started_at TEXT,
  created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ob_items_proc ON ob_items(process_id);
CREATE INDEX IF NOT EXISTS idx_ob_items_owner ON ob_items(owner_id, status);
CREATE INDEX IF NOT EXISTS idx_ob_items_task ON ob_items(task_id);

CREATE TABLE IF NOT EXISTS ob_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, process_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ob_hist ON ob_history(process_id);

CREATE TABLE IF NOT EXISTS ob_reminders (
  process_id INTEGER NOT NULL, kind TEXT NOT NULL, due_date TEXT NOT NULL, sent_at TEXT, PRIMARY KEY (process_id, kind, due_date));
