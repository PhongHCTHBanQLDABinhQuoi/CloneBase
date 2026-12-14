-- 0022_kpi — schema phân hệ ĐÁNH GIÁ, XẾP LOẠI (KPI) (tiền tố kpi_). Dialect SQLite.
-- Port nguyên văn migration Node: 001_init (index.js) + 002_annual_matrix_products (ext.js + products.js).
-- KHÔNG sửa migration đã áp (sqlx checksum) — chỉ thêm số mới.

-- ===== 001_init =====
CREATE TABLE IF NOT EXISTS kpi_periods (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'month',               -- month | quarter (tổng hợp quý)
  year INTEGER NOT NULL, month INTEGER, quarter INTEGER NOT NULL,
  name TEXT NOT NULL, from_date TEXT NOT NULL, to_date TEXT NOT NULL,
  deadline TEXT,                                    -- hạn nộp phiếu tự đánh giá
  status TEXT NOT NULL DEFAULT 'open',              -- open | locked
  peer_enabled INTEGER NOT NULL DEFAULT 0,          -- lấy ý kiến đồng nghiệp (Mẫu 2A/2B)
  criteria_version TEXT NOT NULL,
  closed_by INTEGER, closed_at TEXT,                -- kỳ quý: Phòng HCTH chốt tổng hợp
  approved_by INTEGER, approved_at TEXT,            -- kỳ quý: Giám đốc phê duyệt, công khai
  note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_kpi_periods_ym ON kpi_periods(kind, year, quarter, month);

CREATE TABLE IF NOT EXISTS kpi_evaluations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  period_id INTEGER NOT NULL REFERENCES kpi_periods(id),
  user_id INTEGER NOT NULL, department_id INTEGER, position_name TEXT, title TEXT,
  form_code TEXT NOT NULL, criteria_version TEXT NOT NULL, is_director INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft',             -- draft | submitted | dept_reviewed | hr_reviewed | approved
  self_scores TEXT, self_notes TEXT, self_report TEXT, submitted_at TEXT,
  dept_scores TEXT, dept_comment TEXT, dept_reviewer_id INTEGER, dept_reviewed_at TEXT,
  hr_scores TEXT, hr_comment TEXT, hr_reviewer_id INTEGER, hr_reviewed_at TEXT,
  final_scores TEXT, director_comment TEXT, approver_id INTEGER, approved_at TEXT,
  rank_override TEXT, override_reason TEXT,
  return_note TEXT, returned_by INTEGER, returned_at TEXT, returned_from TEXT,
  total_score REAL, extra_deduction REAL, official_score REAL, base_rank TEXT, final_rank TEXT, demoted INTEGER, tntt_rate INTEGER,
  self_official REAL, self_rank TEXT, work_days REAL, actual_days REAL, result_json TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_kpi_eval_period_user ON kpi_evaluations(period_id, user_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_kpi_eval_user ON kpi_evaluations(user_id);
CREATE INDEX IF NOT EXISTS idx_kpi_eval_status ON kpi_evaluations(period_id, status);

CREATE TABLE IF NOT EXISTS kpi_eval_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, evaluation_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_kpi_hist_eval ON kpi_eval_history(evaluation_id);

CREATE TABLE IF NOT EXISTS kpi_violations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, department_id INTEGER, date TEXT NOT NULL,
  code TEXT NOT NULL, criterion_key TEXT, form_code TEXT,
  description TEXT, times INTEGER NOT NULL DEFAULT 1, points REAL NOT NULL DEFAULT 0, total_points REAL,
  late_minutes INTEGER, late_days INTEGER,
  criticism INTEGER NOT NULL DEFAULT 0, reminder INTEGER NOT NULL DEFAULT 0, discipline INTEGER NOT NULL DEFAULT 0, demote INTEGER NOT NULL DEFAULT 0,
  excused INTEGER NOT NULL DEFAULT 0, excuse_note TEXT,
  source TEXT NOT NULL DEFAULT 'manual', source_ref TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_kpi_viol_user_date ON kpi_violations(user_id, date);
CREATE INDEX IF NOT EXISTS idx_kpi_viol_date ON kpi_violations(date);
CREATE UNIQUE INDEX IF NOT EXISTS ux_kpi_viol_source ON kpi_violations(source_ref) WHERE source_ref IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS kpi_peer_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT, period_id INTEGER NOT NULL, reviewer_id INTEGER NOT NULL, reviewee_id INTEGER NOT NULL,
  scores TEXT, total REAL, comment TEXT, submitted_at TEXT, created_at TEXT, updated_at TEXT,
  UNIQUE (period_id, reviewer_id, reviewee_id));

CREATE TABLE IF NOT EXISTS kpi_appeals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, target_type TEXT NOT NULL, target_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  content TEXT NOT NULL, deadline TEXT, status TEXT NOT NULL DEFAULT 'pending', response TEXT, result TEXT,
  responder_id INTEGER, responded_at TEXT, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_kpi_appeals_target ON kpi_appeals(target_type, target_id);

CREATE TABLE IF NOT EXISTS kpi_quarter_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT, period_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  department_id INTEGER, position_name TEXT, title TEXT, form_code TEXT,
  months_json TEXT, average REAL, base_rank TEXT, computed_rank TEXT, rank_override TEXT, override_reason TEXT, final_rank TEXT, tntt_rate INTEGER,
  criticisms INTEGER, discipline INTEGER, demoted INTEGER, actual_days REAL, reasons_json TEXT, notes_json TEXT,
  created_at TEXT, updated_at TEXT, UNIQUE (period_id, user_id));

-- ===== 002_annual_matrix_products =====
CREATE TABLE IF NOT EXISTS kpi_annual (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  year INTEGER NOT NULL, user_id INTEGER NOT NULL, department_id INTEGER, position_name TEXT, title TEXT, form_code TEXT, is_director INTEGER NOT NULL DEFAULT 0,
  quarters_json TEXT, months_json TEXT, score REAL, basis TEXT, computed_rank TEXT, base_rank TEXT, reasons_json TEXT, notes_json TEXT, computed_at TEXT,
  self_report TEXT, self_rank TEXT, self_submitted_at TEXT,
  leader_id INTEGER, leader_comment TEXT, leader_rank TEXT, leader_reviewed_at TEXT,
  final_rank TEXT, approver_id INTEGER, approved_at TEXT, approve_note TEXT,
  status TEXT NOT NULL DEFAULT 'draft', return_note TEXT, returned_by INTEGER, returned_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_kpi_annual_user ON kpi_annual(year, user_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_kpi_annual_year ON kpi_annual(year, status);
CREATE TABLE IF NOT EXISTS kpi_annual_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, annual_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_kpi_annual_hist ON kpi_annual_history(annual_id);
CREATE TABLE IF NOT EXISTS kpi_potential (
  id INTEGER PRIMARY KEY AUTOINCREMENT, year INTEGER NOT NULL, user_id INTEGER NOT NULL, level INTEGER NOT NULL, note TEXT,
  rated_by INTEGER, rated_at TEXT, created_at TEXT, updated_at TEXT, UNIQUE (year, user_id));
CREATE TABLE IF NOT EXISTS kpi_prod_catalog (
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT, name TEXT NOT NULL, output TEXT, deadline_text TEXT, deadline_days INTEGER,
  work_type TEXT NOT NULL DEFAULT 'regular', std_points REAL NOT NULL DEFAULT 10, difficulty REAL NOT NULL DEFAULT 100,
  department_id INTEGER, position_text TEXT, note TEXT, active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_kpi_prod_cat_dept ON kpi_prod_catalog(department_id, active);
CREATE TABLE IF NOT EXISTS kpi_prod_sheets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, year INTEGER NOT NULL, quarter INTEGER NOT NULL, department_id INTEGER,
  status TEXT NOT NULL DEFAULT 'draft', general_score REAL, note TEXT,
  submitted_at TEXT, confirmed_by INTEGER, confirmed_at TEXT, confirm_note TEXT, return_note TEXT,
  result_json TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_kpi_prod_sheet ON kpi_prod_sheets(user_id, year, quarter) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS kpi_prod_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, sheet_id INTEGER NOT NULL, catalog_id INTEGER, task_id INTEGER,
  name TEXT NOT NULL, output TEXT, work_type TEXT NOT NULL DEFAULT 'regular', std_points REAL NOT NULL DEFAULT 10, difficulty REAL NOT NULL DEFAULT 100,
  due_date TEXT, done_date TEXT, progress_pct REAL, result_pct REAL, outstanding INTEGER NOT NULL DEFAULT 0, evidence TEXT, note TEXT,
  sort_order INTEGER DEFAULT 0, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_kpi_prod_items_sheet ON kpi_prod_items(sheet_id);
