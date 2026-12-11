-- 0012_goals — schema phân hệ Mục tiêu/OKR (tiền tố gl_ — tên thật trong service, KHÔNG phải goal_).
-- Port nguyên văn 2 migration Node: 001_init (server/modules/goals/index.js)
-- + 002_privacy_lock_review (server/modules/goals/ext.js MIGRATION_SQL). Dialect SQLite.
-- ALTER gl_periods/gl_checkins áp sau CREATE trong cùng file. Cột là của bảng gl_* tạo mới — không trùng cột lõi.
-- KHÔNG sửa migration đã áp (sqlx checksum) — chỉ thêm số mới.

-- ===== 001_init =====
CREATE TABLE IF NOT EXISTS gl_periods (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'quarter',
  year INTEGER NOT NULL, quarter INTEGER, month INTEGER, start_date TEXT NOT NULL, end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_gl_periods_dates ON gl_periods(start_date, end_date);
CREATE TABLE IF NOT EXISTS gl_goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, period_id INTEGER NOT NULL, parent_id INTEGER,
  level TEXT NOT NULL DEFAULT 'personal', department_id INTEGER, owner_id INTEGER NOT NULL,
  title TEXT NOT NULL, description TEXT, weight REAL NOT NULL DEFAULT 1,
  progress_mode TEXT NOT NULL DEFAULT 'auto', progress REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active', visibility TEXT NOT NULL DEFAULT 'public',
  confidence TEXT, checkin_freq TEXT NOT NULL DEFAULT 'weekly', last_checkin_at TEXT, reminded_at TEXT,
  sort_order INTEGER DEFAULT 0, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_gl_goals_period ON gl_goals(period_id);
CREATE INDEX IF NOT EXISTS idx_gl_goals_parent ON gl_goals(parent_id);
CREATE INDEX IF NOT EXISTS idx_gl_goals_owner ON gl_goals(owner_id);
CREATE INDEX IF NOT EXISTS idx_gl_goals_dept ON gl_goals(department_id);
CREATE TABLE IF NOT EXISTS gl_key_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT, goal_id INTEGER NOT NULL, title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'number', start_value REAL NOT NULL DEFAULT 0, target_value REAL NOT NULL DEFAULT 100,
  current_value REAL NOT NULL DEFAULT 0, unit TEXT, weight REAL NOT NULL DEFAULT 1, owner_id INTEGER,
  auto_tasks INTEGER NOT NULL DEFAULT 0, progress REAL NOT NULL DEFAULT 0, due_date TEXT,
  sort_order INTEGER DEFAULT 0, last_checkin_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_gl_kr_goal ON gl_key_results(goal_id);
CREATE INDEX IF NOT EXISTS idx_gl_kr_owner ON gl_key_results(owner_id);
CREATE TABLE IF NOT EXISTS gl_kr_tasks (
  kr_id INTEGER NOT NULL, task_id INTEGER NOT NULL, created_by INTEGER, created_at TEXT,
  PRIMARY KEY (kr_id, task_id));
CREATE INDEX IF NOT EXISTS idx_gl_kr_tasks_task ON gl_kr_tasks(task_id);
CREATE TABLE IF NOT EXISTS gl_checkins (
  id INTEGER PRIMARY KEY AUTOINCREMENT, goal_id INTEGER NOT NULL, user_id INTEGER, confidence TEXT, note TEXT,
  progress_before REAL, progress_after REAL, created_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_gl_checkins_goal ON gl_checkins(goal_id);
CREATE TABLE IF NOT EXISTS gl_checkin_values (
  checkin_id INTEGER NOT NULL, kr_id INTEGER NOT NULL, value_before REAL, value_after REAL,
  progress_before REAL, progress_after REAL, PRIMARY KEY (checkin_id, kr_id));

-- ===== 002_privacy_lock_review: riêng tư/khóa cây mục tiêu, người xem, đánh giá =====
ALTER TABLE gl_periods ADD COLUMN tree_locked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE gl_periods ADD COLUMN locked_by INTEGER;
ALTER TABLE gl_periods ADD COLUMN locked_at TEXT;
ALTER TABLE gl_checkins ADD COLUMN on_behalf_of INTEGER;
CREATE TABLE IF NOT EXISTS gl_goal_viewers (
  goal_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_by INTEGER, created_at TEXT, PRIMARY KEY (goal_id, user_id));
CREATE INDEX IF NOT EXISTS idx_gl_viewers_user ON gl_goal_viewers(user_id);
CREATE TABLE IF NOT EXISTS gl_goal_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT, goal_id INTEGER NOT NULL UNIQUE, reviewer_id INTEGER, score REAL NOT NULL, comment TEXT,
  created_at TEXT, updated_at TEXT);
