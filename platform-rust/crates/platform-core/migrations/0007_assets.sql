-- 0007_assets — schema phân hệ Tài sản công (tiền tố ast_).
-- Port nguyên văn từ server/modules/assets/schema.js (001_init) — Node chạy node:sqlite nên SQL đã là SQLite.
-- Thêm role nghiệp vụ asset_manager (Node 002_role) vào bảng roles sẵn có ở core.
-- KHÔNG sửa migration đã áp (sqlx checksum) — chỉ thêm số mới.

-- ===== 001_init: danh mục, vị trí, nguồn, bộ đếm mã =====
CREATE TABLE IF NOT EXISTS ast_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL, name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'fixed',
  code_prefix TEXT,
  useful_life_years REAL,
  depreciation_rate REAL,
  maintenance_months INTEGER,
  unit TEXT, description TEXT, sort_order INTEGER DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);

CREATE TABLE IF NOT EXISTS ast_locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, code TEXT, department_id INTEGER,
  is_store INTEGER NOT NULL DEFAULT 0,
  description TEXT, sort_order INTEGER DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);

CREATE TABLE IF NOT EXISTS ast_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL, name TEXT NOT NULL, description TEXT, sort_order INTEGER DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);

CREATE TABLE IF NOT EXISTS ast_counters (key TEXT PRIMARY KEY, last INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS ast_assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL, name TEXT NOT NULL,
  category_id INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'fixed',
  spec TEXT, serial_no TEXT, origin_country TEXT, manufacture_year INTEGER,
  purchase_date TEXT, in_use_date TEXT,
  original_cost INTEGER NOT NULL DEFAULT 0,
  source_id INTEGER, supplier TEXT, voucher_no TEXT, voucher_date TEXT, warranty_until TEXT,
  quantity INTEGER NOT NULL DEFAULT 1, unit TEXT,
  department_id INTEGER, holder_id INTEGER, location_id INTEGER,
  status TEXT NOT NULL DEFAULT 'unused',
  depreciation_rate REAL, useful_life_years REAL,
  opening_depreciation INTEGER, opening_year INTEGER,
  maintenance_months INTEGER, last_maintenance_date TEXT, next_maintenance_date TEXT, maintenance_notified_for TEXT,
  photo_file_id INTEGER, note TEXT,
  pending_move_id INTEGER,
  received_confirmed_at TEXT,
  decrease_date TEXT, decrease_reason TEXT,
  last_audit_id INTEGER, last_audited_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_ast_assets_code ON ast_assets(code) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ast_assets_holder ON ast_assets(holder_id);
CREATE INDEX IF NOT EXISTS idx_ast_assets_dept ON ast_assets(department_id);
CREATE INDEX IF NOT EXISTS idx_ast_assets_cat ON ast_assets(category_id);
CREATE INDEX IF NOT EXISTS idx_ast_assets_status ON ast_assets(status);

CREATE TABLE IF NOT EXISTS ast_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, move_id INTEGER, audit_id INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ast_history_asset ON ast_history(asset_id);

CREATE TABLE IF NOT EXISTS ast_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT, type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'done',
  move_date TEXT,
  from_user_id INTEGER, from_dept_id INTEGER,
  to_user_id INTEGER, to_dept_id INTEGER, to_location_id INTEGER,
  giver_id INTEGER, receiver_id INTEGER,
  reason TEXT, note TEXT,
  repair_kind TEXT, vendor TEXT, cost INTEGER, result TEXT, outcome TEXT, finish_date TEXT, task_id INTEGER,
  decision_no TEXT, decision_date TEXT, method TEXT, recovery_value INTEGER,
  report_kind TEXT,
  confirmed_by INTEGER, confirmed_at TEXT, decided_note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ast_moves_type ON ast_moves(type, status);
CREATE INDEX IF NOT EXISTS idx_ast_moves_to ON ast_moves(to_user_id, status);

CREATE TABLE IF NOT EXISTS ast_move_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  move_id INTEGER NOT NULL REFERENCES ast_moves(id) ON DELETE CASCADE,
  asset_id INTEGER NOT NULL, quantity INTEGER,
  before_status TEXT, after_status TEXT,
  from_holder_id INTEGER, from_dept_id INTEGER, from_location_id INTEGER,
  book_cost INTEGER, book_remaining INTEGER, note TEXT);
CREATE INDEX IF NOT EXISTS idx_ast_move_items_move ON ast_move_items(move_id);
CREATE INDEX IF NOT EXISTS idx_ast_move_items_asset ON ast_move_items(asset_id);

CREATE TABLE IF NOT EXISTS ast_depreciation_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  year INTEGER NOT NULL UNIQUE, rule TEXT, asset_count INTEGER, total_cost INTEGER, total_amount INTEGER,
  total_accumulated INTEGER, total_remaining INTEGER, note TEXT, run_by INTEGER, run_at TEXT);
CREATE TABLE IF NOT EXISTS ast_depreciation (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asset_id INTEGER NOT NULL, year INTEGER NOT NULL, run_id INTEGER,
  original_cost INTEGER, rate REAL, amount INTEGER, accumulated INTEGER, remaining INTEGER, created_at TEXT,
  UNIQUE (asset_id, year));

CREATE TABLE IF NOT EXISTS ast_audits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT, name TEXT NOT NULL, audit_date TEXT,
  scope_dept_ids TEXT, scope_category_ids TEXT, scope_location_ids TEXT, scope_kind TEXT,
  leader_id INTEGER, status TEXT NOT NULL DEFAULT 'open', note TEXT, conclusion TEXT,
  closed_by INTEGER, closed_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS ast_audit_members (
  audit_id INTEGER NOT NULL REFERENCES ast_audits(id) ON DELETE CASCADE, user_id INTEGER NOT NULL,
  PRIMARY KEY (audit_id, user_id));
CREATE TABLE IF NOT EXISTS ast_audit_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  audit_id INTEGER NOT NULL REFERENCES ast_audits(id) ON DELETE CASCADE,
  asset_id INTEGER,
  book_qty INTEGER NOT NULL DEFAULT 0, counted_qty INTEGER,
  book_cost INTEGER, book_remaining INTEGER, book_status TEXT,
  book_dept_id INTEGER, book_holder_id INTEGER, book_location_id INTEGER,
  result TEXT NOT NULL DEFAULT 'pending',
  in_scope INTEGER NOT NULL DEFAULT 1,
  surplus_name TEXT, note TEXT, checked_by INTEGER, checked_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ast_audit_items ON ast_audit_items(audit_id);

-- ===== 002_role: vai trò nghiệp vụ asset_manager (quyền assets.manage) =====
INSERT INTO roles (code, name, description, is_system, created_at)
VALUES ('asset_manager', 'Quản lý tài sản công',
  'Phòng HCTH: quản lý, quản trị tài sản công — cấp phát, bàn giao, thu hồi, điều chuyển, sửa chữa, thanh lý, kiểm kê, chốt hao mòn. Gán cho đầu mối theo dõi tài sản (ông Nguyễn Tuấn Kiệt) và quản trị công sở (ông Lê Duy Khánh).',
  0, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
ON CONFLICT(code) DO NOTHING;
