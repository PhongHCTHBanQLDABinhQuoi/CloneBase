-- 0018_attendance — schema phân hệ Chấm công – Phân ca (tiền tố att_).
-- Port nguyên văn từ server/modules/attendance/index.js (migrations 001_init + 002_dot3), gộp ADD COLUMN vào CREATE — dialect SQLite.
-- KHÔNG sửa migration đã áp (sqlx checksum) — chỉ thêm số mới.

CREATE TABLE IF NOT EXISTS att_shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL, name TEXT NOT NULL,
  start_time TEXT NOT NULL, end_time TEXT NOT NULL,
  break_start TEXT, break_end TEXT, break_minutes INTEGER NOT NULL DEFAULT 0,
  work_units REAL NOT NULL DEFAULT 1,
  late_grace INTEGER NOT NULL DEFAULT 0, early_grace INTEGER NOT NULL DEFAULT 0,
  color TEXT, is_default INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER DEFAULT 0, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_att_shift_code ON att_shifts(code) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS att_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT,
  manager_id INTEGER, schedule_only INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS att_group_members (
  group_id INTEGER NOT NULL REFERENCES att_groups(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, sort_order INTEGER DEFAULT 0,
  PRIMARY KEY (group_id, user_id));
CREATE INDEX IF NOT EXISTS idx_att_gm_user ON att_group_members(user_id);

CREATE TABLE IF NOT EXISTS att_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, date TEXT NOT NULL, shift_id INTEGER, is_off INTEGER NOT NULL DEFAULT 0,
  group_id INTEGER, status TEXT NOT NULL DEFAULT 'draft',
  note TEXT, published_at TEXT, published_by INTEGER,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_att_sched_user_date ON att_schedules(user_id, date) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_att_sched_date ON att_schedules(date);

CREATE TABLE IF NOT EXISTS att_punches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, ts TEXT NOT NULL, kind TEXT,
  source TEXT NOT NULL DEFAULT 'web',
  ip TEXT, device TEXT, user_agent TEXT, import_id INTEGER, note TEXT,
  created_by INTEGER, created_at TEXT, deleted_at TEXT, deleted_by INTEGER,
  lat REAL, lng REAL, accuracy REAL, location_id INTEGER, distance REAL, method TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_att_punch_user_ts ON att_punches(user_id, ts) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_att_punch_ts ON att_punches(ts);

CREATE TABLE IF NOT EXISTS att_imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT, file_name TEXT, total INTEGER, imported INTEGER, duplicates INTEGER, errors INTEGER,
  error_json TEXT, date_from TEXT, date_to TEXT, created_by INTEGER, created_at TEXT);

CREATE TABLE IF NOT EXISTS att_corrections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, department_id INTEGER, date TEXT NOT NULL,
  kind TEXT NOT NULL,
  check_in TEXT, check_out TEXT, reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending', approver_id INTEGER, decided_by INTEGER, decided_at TEXT, decision_note TEXT, cancelled_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_att_corr_user ON att_corrections(user_id, date);
CREATE INDEX IF NOT EXISTS idx_att_corr_approver ON att_corrections(approver_id, status);

CREATE TABLE IF NOT EXISTS att_overtime (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, department_id INTEGER, date TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL, hours REAL NOT NULL,
  reason TEXT, status TEXT NOT NULL DEFAULT 'pending', approver_id INTEGER, warnings TEXT,
  decided_by INTEGER, decided_at TEXT, decision_note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT,
  comp_mode TEXT NOT NULL DEFAULT 'pay', comp_choice TEXT, day_type TEXT, night_hours REAL,
  actual_start TEXT, actual_end TEXT, actual_hours REAL, actual_status TEXT, actual_note TEXT, actual_by INTEGER, actual_at TEXT,
  actual_check TEXT, comp_hours REAL, comp_grant_id INTEGER, revoked_reason TEXT);
CREATE INDEX IF NOT EXISTS idx_att_ot_user ON att_overtime(user_id, date);
CREATE INDEX IF NOT EXISTS idx_att_ot_approver ON att_overtime(approver_id, status);

CREATE TABLE IF NOT EXISTS att_swaps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  requester_id INTEGER NOT NULL, target_id INTEGER NOT NULL, date TEXT NOT NULL, target_date TEXT NOT NULL,
  group_id INTEGER, reason TEXT, status TEXT NOT NULL DEFAULT 'pending', approver_id INTEGER,
  decided_by INTEGER, decided_at TEXT, decision_note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_att_swap_req ON att_swaps(requester_id, status);

CREATE TABLE IF NOT EXISTS att_timesheets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, month TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'open',
  locked_by INTEGER, locked_at TEXT, approved_by INTEGER, approved_at TEXT,
  unlocked_by INTEGER, unlocked_at TEXT, unlock_reason TEXT, note TEXT, snapshot TEXT,
  created_at TEXT, updated_at TEXT,
  confirm_deadline TEXT, confirm_requested_at TEXT, confirm_requested_by INTEGER,
  returned_by INTEGER, returned_at TEXT, return_reason TEXT);

CREATE TABLE IF NOT EXISTS att_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, entity_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_att_hist ON att_history(entity, entity_id);

-- Đợt 3 ------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS att_locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, address TEXT, lat REAL NOT NULL, lng REAL NOT NULL,
  radius INTEGER NOT NULL DEFAULT 150, active INTEGER NOT NULL DEFAULT 1, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS att_punch_policies (
  id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, target_id INTEGER NOT NULL,
  mode TEXT NOT NULL, location_ids TEXT, note TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_att_policy ON att_punch_policies(scope, target_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS att_open_shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, group_id INTEGER NOT NULL, date TEXT NOT NULL, shift_id INTEGER NOT NULL,
  slots INTEGER NOT NULL DEFAULT 1, note TEXT, status TEXT NOT NULL DEFAULT 'open',
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_att_open_date ON att_open_shifts(group_id, date);
CREATE TABLE IF NOT EXISTS att_open_claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT, open_id INTEGER NOT NULL, user_id INTEGER NOT NULL, note TEXT,
  status TEXT NOT NULL DEFAULT 'pending', decided_by INTEGER, decided_at TEXT, decision_note TEXT, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS idx_att_claim_open ON att_open_claims(open_id, status);
CREATE TABLE IF NOT EXISTS att_unavailability (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, from_date TEXT NOT NULL, to_date TEXT NOT NULL,
  from_time TEXT, to_time TEXT, reason TEXT, created_by INTEGER, created_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_att_unav_user ON att_unavailability(user_id, from_date);
CREATE TABLE IF NOT EXISTS att_schedule_locks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, group_id INTEGER, from_date TEXT NOT NULL, to_date TEXT NOT NULL, reason TEXT,
  created_by INTEGER, created_at TEXT, deleted_at TEXT, deleted_by INTEGER);

CREATE TABLE IF NOT EXISTS att_confirmations (
  month TEXT NOT NULL, user_id INTEGER NOT NULL, status TEXT NOT NULL,
  comment TEXT, summary TEXT, response TEXT, responded_by INTEGER, responded_at TEXT,
  reminded_at TEXT, remind_count INTEGER NOT NULL DEFAULT 0, created_at TEXT, updated_at TEXT, PRIMARY KEY (month, user_id));
CREATE TABLE IF NOT EXISTS att_confirm_reminders (month TEXT NOT NULL, user_id INTEGER NOT NULL, reminded_at TEXT, remind_count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (month, user_id));
CREATE TABLE IF NOT EXISTS att_sheet_approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, month TEXT NOT NULL, level TEXT NOT NULL, department_id INTEGER, user_id INTEGER,
  note TEXT, created_at TEXT, revoked_at TEXT);
CREATE INDEX IF NOT EXISTS idx_att_sheet_appr ON att_sheet_approvals(month, level);
