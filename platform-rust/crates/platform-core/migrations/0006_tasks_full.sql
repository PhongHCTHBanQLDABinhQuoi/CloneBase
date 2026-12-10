-- 0006_tasks_full — bổ sung ĐẦY ĐỦ phân hệ Công việc để đạt ngang bản Node.
-- Gộp Node migrations 002_recurring + 003_milestones + 004_wework (ext-schema.js) mà 0004_tasks.sql
-- (chỉ 001_init) còn thiếu. Node vốn chạy node:sqlite nên SQL đã là SQLite — bê gần như nguyên văn.
-- KHÔNG sửa 0004 (đã áp, sqlx checksum). Các ALTER chỉ chạy một lần (sqlx theo dõi migration đã áp).

-- ===== Node 002_recurring: việc lặp lại =====
CREATE TABLE IF NOT EXISTS task_recurrences (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, description TEXT, expected_output TEXT,
  assignee_id INTEGER NOT NULL, collaborators TEXT, followers TEXT, checklist TEXT,
  project_id INTEGER, section_id INTEGER, priority TEXT NOT NULL DEFAULT 'normal', require_approval INTEGER NOT NULL DEFAULT 1,
  frequency TEXT NOT NULL,
  weekday INTEGER, day_of_month INTEGER, month_of_year INTEGER,
  due_rule TEXT NOT NULL DEFAULT 'period_end', due_days INTEGER,
  create_days_before INTEGER NOT NULL DEFAULT 0,
  title_suffix INTEGER NOT NULL DEFAULT 1,
  start_date TEXT NOT NULL, end_date TEXT,
  active INTEGER NOT NULL DEFAULT 1, next_run TEXT, last_run_at TEXT, run_count INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_task_rec_next ON task_recurrences(active, next_run);
CREATE TABLE IF NOT EXISTS task_recurrence_runs (
  recurrence_id INTEGER NOT NULL, period_key TEXT NOT NULL, task_id INTEGER, created_at TEXT,
  PRIMARY KEY (recurrence_id, period_key));

-- ===== Node 003_milestones: mốc dự án (Gantt) =====
CREATE TABLE IF NOT EXISTS task_milestones (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, name TEXT NOT NULL, date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', description TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_task_ms_project ON task_milestones(project_id, date);

-- ===== Node 004_wework: cột mở rộng + trường tùy biến, phụ thuộc, nhãn, view, tài liệu dự án, mẫu =====
ALTER TABLE task_projects ADD COLUMN dep_mode TEXT NOT NULL DEFAULT 'warn';
ALTER TABLE task_projects ADD COLUMN dep_auto_shift INTEGER NOT NULL DEFAULT 0;
ALTER TABLE task_projects ADD COLUMN lock_result INTEGER NOT NULL DEFAULT 0;
ALTER TABLE task_projects ADD COLUMN require_due INTEGER NOT NULL DEFAULT 0;
ALTER TABLE task_projects ADD COLUMN require_description INTEGER NOT NULL DEFAULT 0;
ALTER TABLE task_projects ADD COLUMN weight_mode TEXT NOT NULL DEFAULT 'equal';
-- tasks.is_urgent/is_important đã do 0004 tạo sẵn; chỉ còn estimated_hours.
ALTER TABLE tasks ADD COLUMN estimated_hours REAL;
CREATE INDEX IF NOT EXISTS idx_tasks_flags ON tasks(is_urgent, is_important);
-- idx_tasks_source: Node 001_init có, 0004 bỏ sót — thêm cho đủ.
CREATE INDEX IF NOT EXISTS idx_tasks_source ON tasks(source_type, source_id);

CREATE TABLE IF NOT EXISTS task_fields (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL,
  options TEXT, required INTEGER NOT NULL DEFAULT 0, show_in_list INTEGER NOT NULL DEFAULT 0,
  cond_field_id INTEGER, cond_values TEXT, help TEXT, sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_task_fields_project ON task_fields(project_id, sort_order);
CREATE TABLE IF NOT EXISTS task_field_values (
  task_id INTEGER NOT NULL, field_id INTEGER NOT NULL, value TEXT, updated_at TEXT,
  PRIMARY KEY (task_id, field_id));
CREATE INDEX IF NOT EXISTS idx_task_fv_field ON task_field_values(field_id, value);

CREATE TABLE IF NOT EXISTS task_dependencies (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER, predecessor_id INTEGER NOT NULL, successor_id INTEGER NOT NULL,
  type TEXT NOT NULL DEFAULT 'FS', lag_days INTEGER NOT NULL DEFAULT 0, created_by INTEGER, created_at TEXT,
  UNIQUE (predecessor_id, successor_id));
CREATE INDEX IF NOT EXISTS idx_task_dep_succ ON task_dependencies(successor_id);
CREATE INDEX IF NOT EXISTS idx_task_dep_project ON task_dependencies(project_id);

CREATE TABLE IF NOT EXISTS task_labels (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, tone TEXT NOT NULL DEFAULT 'blue', description TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS task_label_links (
  task_id INTEGER NOT NULL, label_id INTEGER NOT NULL, PRIMARY KEY (task_id, label_id));
CREATE INDEX IF NOT EXISTS idx_task_label_links_label ON task_label_links(label_id);

CREATE TABLE IF NOT EXISTS task_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, name TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'list', project_id INTEGER, config TEXT, sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS idx_task_views_user ON task_views(user_id, scope, project_id);

CREATE TABLE IF NOT EXISTS task_project_folders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, parent_id INTEGER, name TEXT NOT NULL,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_task_pf_project ON task_project_folders(project_id);
CREATE TABLE IF NOT EXISTS task_project_docs (
  file_id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, folder_id INTEGER, created_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_task_pd_project ON task_project_docs(project_id, folder_id);

CREATE TABLE IF NOT EXISTS task_project_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_task_ph_project ON task_project_history(project_id, created_at);

CREATE TABLE IF NOT EXISTS task_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT, data TEXT NOT NULL,
  source_project_id INTEGER, task_count INTEGER NOT NULL DEFAULT 0, duration_days INTEGER,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);

CREATE TABLE IF NOT EXISTS task_completion_edits (
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL, old_value TEXT, new_value TEXT, reason TEXT NOT NULL,
  user_id INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_task_ce_task ON task_completion_edits(task_id);
