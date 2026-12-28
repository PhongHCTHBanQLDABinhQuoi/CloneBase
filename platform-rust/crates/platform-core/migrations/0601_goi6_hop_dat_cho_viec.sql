-- 0601 — gói 6 (họp, đặt chỗ, công việc). Chỉ bảng MỚI của bản Rust, không đổi bảng Node đang dùng.
CREATE TABLE IF NOT EXISTS mt_live (
  meeting_id INTEGER PRIMARY KEY, state TEXT NOT NULL DEFAULT 'live', agenda_id INTEGER, agenda_started_at TEXT,
  started_at TEXT, ended_at TEXT, updated_by INTEGER);
CREATE TABLE IF NOT EXISTS mt_online (meeting_id INTEGER PRIMARY KEY, link TEXT NOT NULL, updated_by INTEGER, updated_at TEXT);
CREATE TABLE IF NOT EXISTS mt_remote (meeting_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY (meeting_id, user_id));

CREATE TABLE IF NOT EXISTS bk_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, manager_id INTEGER, created_by INTEGER, created_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS bk_resource_groups (
  kind TEXT NOT NULL, resource_id INTEGER NOT NULL, group_id INTEGER NOT NULL, PRIMARY KEY (kind, resource_id));
CREATE TABLE IF NOT EXISTS bk_fields (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, label TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'text',
  options TEXT, required INTEGER NOT NULL DEFAULT 0, sort_order INTEGER DEFAULT 0, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS bk_field_values (
  booking_id INTEGER NOT NULL, field_id INTEGER NOT NULL, value TEXT NOT NULL, PRIMARY KEY (booking_id, field_id));
CREATE TABLE IF NOT EXISTS bk_watchers (
  kind TEXT NOT NULL, resource_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY (kind, resource_id, user_id));
CREATE TABLE IF NOT EXISTS bk_booking_tasks (booking_id INTEGER NOT NULL, task_id INTEGER NOT NULL PRIMARY KEY);
CREATE TABLE IF NOT EXISTS bk_sla_marks (booking_id INTEGER NOT NULL, stage TEXT NOT NULL, at TEXT, PRIMARY KEY (booking_id, stage));

CREATE TABLE IF NOT EXISTS tk_scores (
  task_id INTEGER PRIMARY KEY, score INTEGER NOT NULL, note TEXT, scored_by INTEGER NOT NULL, scored_at TEXT);
