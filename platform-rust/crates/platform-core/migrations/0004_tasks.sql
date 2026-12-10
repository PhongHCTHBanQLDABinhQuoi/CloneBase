-- 0004_tasks.sql — Phân hệ CÔNG VIỆC (tasks), neo 1-1 theo lược đồ Node
-- (server/modules/tasks/index.js migration 001_init + cột is_urgent/is_important ở 004_wework).
-- A4: tạo để gateway Rust phục vụ /api/tasks trong giai đoạn chuyển tiếp (Node có thể chưa chạy).
-- Dùng IF NOT EXISTS để KHÔNG đụng bản Node (cột khớp đúng tên/kiểu). Timestamp lưu dạng TEXT (ISO).

CREATE TABLE IF NOT EXISTS task_projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, code TEXT, description TEXT,
  department_id INTEGER, owner_id INTEGER, visibility TEXT NOT NULL DEFAULT 'members',
  status TEXT NOT NULL DEFAULT 'active', color TEXT, start_date TEXT, end_date TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);

CREATE TABLE IF NOT EXISTS task_project_members (
  project_id INTEGER NOT NULL REFERENCES task_projects(id) ON DELETE CASCADE, user_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'member', PRIMARY KEY (project_id, user_id));

CREATE TABLE IF NOT EXISTS task_sections (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES task_projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL, sort_order INTEGER DEFAULT 0);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER, section_id INTEGER, parent_id INTEGER,
  title TEXT NOT NULL, description TEXT, expected_output TEXT,
  assigner_id INTEGER, assignee_id INTEGER, department_id INTEGER,
  priority TEXT NOT NULL DEFAULT 'normal', status TEXT NOT NULL DEFAULT 'todo', progress INTEGER NOT NULL DEFAULT 0,
  start_date TEXT, due_date TEXT, original_due_date TEXT,
  submitted_at TEXT, completed_at TEXT, result TEXT,
  quality TEXT, quality_note TEXT, approved_by INTEGER, approved_at TEXT,
  require_approval INTEGER NOT NULL DEFAULT 1,
  source_type TEXT, source_id INTEGER, sort_order INTEGER DEFAULT 0,
  reminded_at TEXT, overdue_notified_at TEXT,
  is_urgent INTEGER NOT NULL DEFAULT 0, is_important INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT DEFAULT (datetime('now','localtime')), updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assignee_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_assigner ON tasks(assigner_id);
CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_parent ON tasks(parent_id);
CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date);

CREATE TABLE IF NOT EXISTS task_participants (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, user_id INTEGER NOT NULL,
  role TEXT NOT NULL, PRIMARY KEY (task_id, user_id, role));
CREATE INDEX IF NOT EXISTS idx_task_part_user ON task_participants(user_id);

CREATE TABLE IF NOT EXISTS task_checklist (
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  content TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, done_by INTEGER, done_at TEXT, sort_order INTEGER DEFAULT 0);

CREATE TABLE IF NOT EXISTS task_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime')));
CREATE INDEX IF NOT EXISTS idx_task_hist ON task_history(task_id);

CREATE TABLE IF NOT EXISTS task_extensions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  requested_by INTEGER, old_due TEXT, new_due TEXT, reason TEXT, status TEXT NOT NULL DEFAULT 'pending',
  decided_by INTEGER, decided_at TEXT, note TEXT, created_at TEXT DEFAULT (datetime('now','localtime')));
