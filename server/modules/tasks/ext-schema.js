'use strict';
/**
 * Lược đồ mở rộng phân hệ Công việc (đợt 3): trường tùy chỉnh theo dự án, phụ thuộc công việc, nhãn và cờ ưu tiên,
 * chế độ xem đã lưu, tài liệu dự án (thư mục), dòng hoạt động dự án, mẫu dự án, sửa ngày hoàn thành có lý do,
 * thời lượng định mức, các tùy chọn kiểm soát theo dự án.
 * Thêm migration mới vào CUỐI mảng migrations của module, không sửa migration đã chạy.
 */
const MIGRATION_004 = {
  id: '004_wework',
  sql: `
ALTER TABLE task_projects ADD COLUMN dep_mode TEXT NOT NULL DEFAULT 'warn';
ALTER TABLE task_projects ADD COLUMN dep_auto_shift INTEGER NOT NULL DEFAULT 0;
ALTER TABLE task_projects ADD COLUMN lock_result INTEGER NOT NULL DEFAULT 0;
ALTER TABLE task_projects ADD COLUMN require_due INTEGER NOT NULL DEFAULT 0;
ALTER TABLE task_projects ADD COLUMN require_description INTEGER NOT NULL DEFAULT 0;
ALTER TABLE task_projects ADD COLUMN weight_mode TEXT NOT NULL DEFAULT 'equal';
ALTER TABLE tasks ADD COLUMN estimated_hours REAL;
ALTER TABLE tasks ADD COLUMN is_urgent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN is_important INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_tasks_flags ON tasks(is_urgent, is_important);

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
`,
};

module.exports = { MIGRATION_004 };
