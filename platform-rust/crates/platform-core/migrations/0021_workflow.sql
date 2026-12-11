-- 0021_workflow.sql — Module QUY TRÌNH (tương đương Base Workflow).
-- Port từ server/modules/workflow/index.js (`migrations` nhúng: 001_init, 002_base_workflow,
-- 003_uy_quyen_nhan_luu_tru, 004_dot3_mo_rong). Node dùng 4 migration riêng (CREATE rồi ALTER dần);
-- ở đây MERGE các ALTER vào thẳng CREATE TABLE ban đầu để file này chạy đúng dù Rust hay Node tạo bảng
-- trước (tránh đụng "column already exists" như ghi chú 0001_node_core/manager_id trong HANG-DOI.md).
-- Toàn bộ CREATE TABLE/INDEX dùng IF NOT EXISTS — an toàn khi áp lại.

CREATE TABLE IF NOT EXISTS wf_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, code TEXT, description TEXT, department_id INTEGER, color TEXT,
  fields TEXT NOT NULL DEFAULT '[]', default_followers TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER DEFAULT 0,
  fail_reasons TEXT NOT NULL DEFAULT '[]', forwards TEXT NOT NULL DEFAULT '[]',
  create_depts TEXT NOT NULL DEFAULT '[]', view_depts TEXT NOT NULL DEFAULT '[]', managers TEXT NOT NULL DEFAULT '[]',
  counter_enabled INTEGER NOT NULL DEFAULT 0, counter_pattern TEXT, counter_reset TEXT NOT NULL DEFAULT 'none',
  counter_value INTEGER NOT NULL DEFAULT 0, counter_period TEXT, start_step_key TEXT,
  options TEXT NOT NULL DEFAULT '{}',
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);

CREATE TABLE IF NOT EXISTS wf_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT, template_id INTEGER NOT NULL, step_no INTEGER NOT NULL, name TEXT NOT NULL, description TEXT,
  assignee_type TEXT NOT NULL DEFAULT 'creator', assignee_user_id INTEGER, assignee_role TEXT, assignee_dept_id INTEGER,
  duration_days INTEGER, is_final INTEGER NOT NULL DEFAULT 0,
  step_key TEXT, followers TEXT NOT NULL DEFAULT '[]', follower_depts TEXT NOT NULL DEFAULT '[]',
  config TEXT NOT NULL DEFAULT '{}',
  deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_wf_steps_tpl ON wf_steps(template_id, step_no);

CREATE TABLE IF NOT EXISTS wf_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, template_id INTEGER NOT NULL,
  code TEXT, code_prefix TEXT, code_year INTEGER, code_seq INTEGER,
  title TEXT NOT NULL, description TEXT, data TEXT NOT NULL DEFAULT '{}', urgent INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  current_step_id INTEGER, current_visit_id INTEGER, assignee_id INTEGER, step_started_at TEXT, step_due_at TEXT,
  overdue_notified_at TEXT, completed_at TEXT, cancelled_at TEXT, cancel_reason TEXT,
  counter_no TEXT, counter_seq INTEGER, failed_at TEXT, failed_by INTEGER, fail_reason TEXT, fail_note TEXT, reopened_at TEXT,
  archived_at TEXT, archived_by INTEGER, secure_data TEXT NOT NULL DEFAULT '{}',
  department_id INTEGER, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_wf_jobs_code ON wf_jobs(code) WHERE code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_wf_jobs_tpl ON wf_jobs(template_id, status);
CREATE INDEX IF NOT EXISTS idx_wf_jobs_assignee ON wf_jobs(assignee_id, status);
CREATE INDEX IF NOT EXISTS idx_wf_jobs_archived ON wf_jobs(archived_at);

CREATE TABLE IF NOT EXISTS wf_job_followers (job_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY (job_id, user_id));
CREATE INDEX IF NOT EXISTS idx_wf_fol_user ON wf_job_followers(user_id);

CREATE TABLE IF NOT EXISTS wf_visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT, job_id INTEGER NOT NULL, step_id INTEGER NOT NULL, step_no INTEGER, step_name TEXT,
  assignee_id INTEGER, started_at TEXT NOT NULL, due_at TEXT, ended_at TEXT, result TEXT, note TEXT, ended_by INTEGER,
  ended_on_behalf_of INTEGER);
CREATE INDEX IF NOT EXISTS idx_wf_visits_job ON wf_visits(job_id);
CREATE INDEX IF NOT EXISTS idx_wf_visits_step ON wf_visits(step_id);
CREATE INDEX IF NOT EXISTS idx_wf_visits_user ON wf_visits(assignee_id);
CREATE INDEX IF NOT EXISTS idx_wf_visits_ended_by ON wf_visits(ended_by);

CREATE TABLE IF NOT EXISTS wf_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, job_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT,
  on_behalf_of INTEGER);
CREATE INDEX IF NOT EXISTS idx_wf_hist_job ON wf_history(job_id);

CREATE TABLE IF NOT EXISTS wf_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT, from_job_id INTEGER NOT NULL, to_job_id INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'forward',
  note TEXT, created_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_wf_links_from ON wf_links(from_job_id);
CREATE INDEX IF NOT EXISTS idx_wf_links_to ON wf_links(to_job_id);

CREATE TABLE IF NOT EXISTS wf_job_tags (
  job_id INTEGER NOT NULL, tag TEXT NOT NULL, created_by INTEGER, created_at TEXT, PRIMARY KEY (job_id, tag));
CREATE INDEX IF NOT EXISTS idx_wf_tags_tag ON wf_job_tags(tag);

CREATE TABLE IF NOT EXISTS wf_checklist (
  id INTEGER PRIMARY KEY AUTOINCREMENT, job_id INTEGER NOT NULL, step_id INTEGER NOT NULL, visit_id INTEGER, content TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, done_by INTEGER, done_at TEXT, created_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_wf_check_visit ON wf_checklist(visit_id);
CREATE INDEX IF NOT EXISTS idx_wf_check_job ON wf_checklist(job_id);

CREATE TABLE IF NOT EXISTS wf_print_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, template_id INTEGER NOT NULL, name TEXT NOT NULL, description TEXT, file_id INTEGER NOT NULL,
  include_comments INTEGER NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_wf_print_tpl ON wf_print_templates(template_id);

CREATE TABLE IF NOT EXISTS wf_locked_files (
  file_id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL, locked_by INTEGER, locked_at TEXT);
CREATE INDEX IF NOT EXISTS idx_wf_locked_job ON wf_locked_files(job_id);
