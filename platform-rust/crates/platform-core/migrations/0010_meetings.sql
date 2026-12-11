-- 0010_meetings — schema phân hệ Cuộc họp (tiền tố mt_).
-- Port nguyên văn 3 migration Node: 001_init + 002_series (server/modules/meetings/index.js)
-- + 003_agenda_polls_conclusion (server/modules/meetings/ext.js MIGRATION_SQL). Dialect SQLite.
-- ALTER mt_meetings áp sau CREATE trong cùng file (SQLite thực thi tuần tự). Các cột concl_*/series_*
-- là của riêng mt_meetings (bảng tạo mới ở đây) nên KHÔNG trùng cột lõi.
-- KHÔNG sửa migration đã áp (sqlx checksum) — chỉ thêm số mới.

-- ===== 001_init =====
CREATE TABLE IF NOT EXISTS mt_rooms (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, capacity INTEGER, location TEXT, equipment TEXT,
  active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS mt_meetings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'topic',
  start_at TEXT NOT NULL, end_at TEXT NOT NULL,
  room_id INTEGER, location TEXT,
  chair_id INTEGER, chair_text TEXT, secretary_id INTEGER, department_id INTEGER,
  guests TEXT, agenda TEXT, participants_text TEXT,
  in_week_schedule INTEGER NOT NULL DEFAULT 0, all_staff INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'scheduled', cancel_reason TEXT, cancelled_by INTEGER, cancelled_at TEXT,
  minutes TEXT, minutes_by INTEGER, minutes_at TEXT, conclusion_notice TEXT,
  reminded_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_time ON mt_meetings(start_at, end_at);
CREATE INDEX IF NOT EXISTS idx_mt_room ON mt_meetings(room_id, start_at);
CREATE TABLE IF NOT EXISTS mt_members (
  meeting_id INTEGER NOT NULL REFERENCES mt_meetings(id), user_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  response TEXT NOT NULL DEFAULT 'pending', response_note TEXT, responded_at TEXT,
  attendance TEXT, late_minutes INTEGER, excused INTEGER NOT NULL DEFAULT 0, attendance_note TEXT, checked_by INTEGER, checked_at TEXT,
  PRIMARY KEY (meeting_id, user_id));
CREATE INDEX IF NOT EXISTS idx_mt_members_user ON mt_members(user_id);
CREATE TABLE IF NOT EXISTS mt_conclusions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_id INTEGER NOT NULL REFERENCES mt_meetings(id),
  content TEXT NOT NULL, assignee_id INTEGER, due_date TEXT, task_id INTEGER, sort_order INTEGER DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_concl ON mt_conclusions(meeting_id);
CREATE TABLE IF NOT EXISTS mt_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_hist ON mt_history(meeting_id);

-- ===== 002_series: cuộc họp lặp lại =====
CREATE TABLE IF NOT EXISTS mt_series (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'topic',
  start_time TEXT NOT NULL, end_time TEXT NOT NULL,
  room_id INTEGER, location TEXT,
  chair_id INTEGER, chair_text TEXT, secretary_id INTEGER, department_id INTEGER,
  guests TEXT, agenda TEXT, participants_text TEXT,
  in_week_schedule INTEGER NOT NULL DEFAULT 0, all_staff INTEGER NOT NULL DEFAULT 0,
  member_ids TEXT, member_dept_ids TEXT, member_roles TEXT,
  freq TEXT NOT NULL, interval_n INTEGER NOT NULL DEFAULT 1, weekdays TEXT,
  monthly_mode TEXT, month_day INTEGER, nth INTEGER, nth_weekday INTEGER,
  start_date TEXT NOT NULL, end_mode TEXT NOT NULL DEFAULT 'never', until_date TEXT, count_limit INTEGER,
  skip_holidays INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active', generated_until TEXT,
  paused_at TEXT, paused_by INTEGER, pause_reason TEXT,
  ended_at TEXT, ended_by INTEGER, end_reason TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_series_status ON mt_series(status);
ALTER TABLE mt_meetings ADD COLUMN series_id INTEGER;
ALTER TABLE mt_meetings ADD COLUMN series_date TEXT;
ALTER TABLE mt_meetings ADD COLUMN series_detached INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS ux_mt_series_occ ON mt_meetings(series_id, series_date);
CREATE TABLE IF NOT EXISTS mt_series_issues (
  id INTEGER PRIMARY KEY AUTOINCREMENT, series_id INTEGER NOT NULL, meeting_id INTEGER NOT NULL, date TEXT,
  kind TEXT NOT NULL DEFAULT 'room_conflict', detail TEXT, conflict_meeting_id INTEGER,
  created_at TEXT, resolved_at TEXT, resolved_note TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_series_issues ON mt_series_issues(series_id, resolved_at);
CREATE INDEX IF NOT EXISTS idx_mt_series_issues_m ON mt_series_issues(meeting_id);

-- ===== 003_agenda_polls_conclusion: chương trình, chuẩn bị, ghi chú, biểu quyết, quy trình kết luận, khách mời, mẫu .docx =====
CREATE TABLE IF NOT EXISTS mt_agenda_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_id INTEGER NOT NULL, sort_order INTEGER DEFAULT 0, title TEXT NOT NULL,
  presenter_id INTEGER, presenter_text TEXT, duration_min INTEGER, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_agenda ON mt_agenda_items(meeting_id);
CREATE TABLE IF NOT EXISTS mt_prep_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_id INTEGER NOT NULL, agenda_item_id INTEGER, user_id INTEGER NOT NULL,
  content TEXT NOT NULL, due_at TEXT, status TEXT NOT NULL DEFAULT 'pending', done_at TEXT, done_note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_prep ON mt_prep_items(meeting_id);
CREATE INDEX IF NOT EXISTS idx_mt_prep_user ON mt_prep_items(user_id, status);
CREATE TABLE IF NOT EXISTS mt_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_id INTEGER NOT NULL, user_id INTEGER NOT NULL, scope TEXT NOT NULL DEFAULT 'private',
  body TEXT NOT NULL, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_notes ON mt_notes(meeting_id, scope, user_id);
CREATE TABLE IF NOT EXISTS mt_polls (
  id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_id INTEGER NOT NULL, question TEXT NOT NULL, options_json TEXT NOT NULL,
  multi INTEGER NOT NULL DEFAULT 0, secret INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'open', closed_at TEXT, closed_by INTEGER,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_polls ON mt_polls(meeting_id);
CREATE TABLE IF NOT EXISTS mt_poll_voters (poll_id INTEGER NOT NULL, user_id INTEGER NOT NULL, voted_at TEXT, PRIMARY KEY (poll_id, user_id));
CREATE TABLE IF NOT EXISTS mt_poll_votes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, poll_id INTEGER NOT NULL, user_id INTEGER, option_idx INTEGER NOT NULL, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_poll_votes ON mt_poll_votes(poll_id);
CREATE TABLE IF NOT EXISTS mt_guests (
  id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_id INTEGER NOT NULL, name TEXT NOT NULL, email TEXT, org TEXT, title TEXT,
  status TEXT NOT NULL DEFAULT 'pending', sent_at TEXT, sent_by INTEGER, last_error TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_mt_guests ON mt_guests(meeting_id);
CREATE TABLE IF NOT EXISTS mt_doc_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_type TEXT NOT NULL, meeting_kind TEXT, name TEXT NOT NULL, file_id INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
ALTER TABLE mt_meetings ADD COLUMN concl_status TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE mt_meetings ADD COLUMN concl_drafter_id INTEGER;
ALTER TABLE mt_meetings ADD COLUMN concl_submitted_at TEXT;
ALTER TABLE mt_meetings ADD COLUMN concl_approved_by INTEGER;
ALTER TABLE mt_meetings ADD COLUMN concl_approved_at TEXT;
ALTER TABLE mt_meetings ADD COLUMN concl_return_note TEXT;
ALTER TABLE mt_meetings ADD COLUMN concl_visibility TEXT NOT NULL DEFAULT 'viewers';
ALTER TABLE mt_meetings ADD COLUMN concl_recipients TEXT;
ALTER TABLE mt_meetings ADD COLUMN concl_sent_at TEXT;
ALTER TABLE mt_meetings ADD COLUMN concl_sent_by INTEGER;
ALTER TABLE mt_meetings ADD COLUMN notice_no TEXT;
ALTER TABLE mt_meetings ADD COLUMN notice_date TEXT;
ALTER TABLE mt_meetings ADD COLUMN signer_mode TEXT;
ALTER TABLE mt_meetings ADD COLUMN signer_name TEXT;
ALTER TABLE mt_meetings ADD COLUMN invite_no TEXT;
ALTER TABLE mt_meetings ADD COLUMN minutes_no TEXT;
