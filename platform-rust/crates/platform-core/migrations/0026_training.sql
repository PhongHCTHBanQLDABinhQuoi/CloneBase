-- 0026_training — schema phân hệ Đào tạo – Bồi dưỡng (tiền tố tr_).
-- Port nguyên văn migration 001_init của server/modules/training/schema.js. Dialect SQLite, IF NOT EXISTS.
-- KHÔNG sửa migration đã áp (sqlx checksum) — chỉ thêm số mới.

CREATE TABLE IF NOT EXISTS tr_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  year INTEGER NOT NULL, title TEXT NOT NULL, note TEXT,
  status TEXT NOT NULL DEFAULT 'draft',              -- draft | submitted | approved | rejected
  submitted_at TEXT, submitted_by INTEGER, decided_by INTEGER, decided_at TEXT, decision_note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_tr_plans_year ON tr_plans(year);

CREATE TABLE IF NOT EXISTS tr_plan_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, plan_id INTEGER NOT NULL REFERENCES tr_plans(id),
  name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'internal',   -- internal | external | online
  target TEXT, participants INTEGER, start_date TEXT, end_date TEXT, time_text TEXT, organizer TEXT,
  budget REAL, funding_source TEXT, actual_cost REAL,
  status TEXT NOT NULL DEFAULT 'planned',            -- planned | ongoing | done | cancelled
  course_id INTEGER, note TEXT, sort_order INTEGER DEFAULT 0,
  created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_tr_plan_items ON tr_plan_items(plan_id);

CREATE TABLE IF NOT EXISTS tr_courses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT, title TEXT NOT NULL, description TEXT, category TEXT,
  kind TEXT NOT NULL DEFAULT 'course',                -- course (khóa học) | policy (tài liệu, quy chế cần xác nhận đã đọc)
  status TEXT NOT NULL DEFAULT 'draft',               -- draft | published | archived
  self_enroll INTEGER NOT NULL DEFAULT 0, default_due_days INTEGER, hours REAL,
  certificate INTEGER NOT NULL DEFAULT 0, ack_text TEXT, plan_item_id INTEGER, published_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_tr_courses_status ON tr_courses(status, kind);

CREATE TABLE IF NOT EXISTS tr_lessons (
  id INTEGER PRIMARY KEY AUTOINCREMENT, course_id INTEGER NOT NULL REFERENCES tr_courses(id),
  sort_order INTEGER DEFAULT 0, title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'text',                  -- text | file | video | link
  body TEXT, file_id INTEGER, url TEXT, duration_min INTEGER, required INTEGER NOT NULL DEFAULT 1,
  created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_tr_lessons ON tr_lessons(course_id, sort_order);

CREATE TABLE IF NOT EXISTS tr_quizzes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, course_id INTEGER NOT NULL REFERENCES tr_courses(id),
  title TEXT NOT NULL, description TEXT, time_limit_min INTEGER, max_attempts INTEGER, pass_percent REAL NOT NULL DEFAULT 70,
  shuffle_questions INTEGER NOT NULL DEFAULT 1, shuffle_options INTEGER NOT NULL DEFAULT 1, draw_count INTEGER,
  required INTEGER NOT NULL DEFAULT 1, show_answers INTEGER NOT NULL DEFAULT 1, sort_order INTEGER DEFAULT 0,
  created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_tr_quizzes ON tr_quizzes(course_id);

CREATE TABLE IF NOT EXISTS tr_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, quiz_id INTEGER NOT NULL REFERENCES tr_quizzes(id),
  type TEXT NOT NULL,                                  -- single | multi | truefalse | short
  text TEXT NOT NULL, options TEXT, correct TEXT, points REAL NOT NULL DEFAULT 1,
  explanation TEXT, answer_hint TEXT, sort_order INTEGER DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_tr_questions ON tr_questions(quiz_id);

CREATE TABLE IF NOT EXISTS tr_course_graders (
  course_id INTEGER NOT NULL REFERENCES tr_courses(id), user_id INTEGER NOT NULL, PRIMARY KEY (course_id, user_id));
CREATE INDEX IF NOT EXISTS idx_tr_graders_user ON tr_course_graders(user_id);

CREATE TABLE IF NOT EXISTS tr_enrollments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, course_id INTEGER NOT NULL REFERENCES tr_courses(id), user_id INTEGER NOT NULL,
  source TEXT, enrolled_by INTEGER, enrolled_at TEXT, due_date TEXT,
  status TEXT NOT NULL DEFAULT 'active',              -- active | completed | cancelled
  progress_pct INTEGER NOT NULL DEFAULT 0, completed_at TEXT, ack_at TEXT, best_percent REAL,
  certificate_no TEXT, certificate_at TEXT, hrm_record_id INTEGER,
  reminded_due TEXT, overdue_notified TEXT, cancelled_at TEXT, cancelled_by INTEGER,
  created_at TEXT, updated_at TEXT, UNIQUE (course_id, user_id));
CREATE INDEX IF NOT EXISTS idx_tr_enr_user ON tr_enrollments(user_id, status);

CREATE TABLE IF NOT EXISTS tr_lesson_done (
  enrollment_id INTEGER NOT NULL, lesson_id INTEGER NOT NULL, done_at TEXT, PRIMARY KEY (enrollment_id, lesson_id));

CREATE TABLE IF NOT EXISTS tr_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, quiz_id INTEGER NOT NULL, user_id INTEGER NOT NULL, enrollment_id INTEGER,
  attempt_no INTEGER NOT NULL DEFAULT 1, started_at TEXT, deadline_at TEXT, submitted_at TEXT,
  status TEXT NOT NULL DEFAULT 'in_progress',         -- in_progress | pending_grading | graded
  questions TEXT, answers TEXT, manual_scores TEXT,
  auto_points REAL, manual_points REAL, points REAL, max_points REAL, percent REAL, passed INTEGER,
  graded_by INTEGER, graded_at TEXT, grade_note TEXT, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS idx_tr_attempts_user ON tr_attempts(user_id, quiz_id);
CREATE INDEX IF NOT EXISTS idx_tr_attempts_status ON tr_attempts(status);
