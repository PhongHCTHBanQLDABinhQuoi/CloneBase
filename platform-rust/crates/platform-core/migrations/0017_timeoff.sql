-- 0017_timeoff — schema phân hệ Nghỉ phép – Công tác (tiền tố to_).
-- Gộp 3 migration Node (001_init + 002_uy_quyen + 003_quy_phep_dot3, server/modules/timeoff/index.js) về
-- TRẠNG THÁI CUỐI, dialect SQLite, KHÔNG dùng ALTER (bảng tạo mới hoặc đã có đủ cột từ Node → IF NOT EXISTS an toàn).
-- Dữ liệu gốc (loại nghỉ mặc định) gieo ở timeoff::seed_types (idempotent), không phải ở đây.
-- KHÔNG sửa migration đã áp (sqlx checksum) — chỉ thêm số mới.

CREATE TABLE IF NOT EXISTS to_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT, note TEXT,
  kind TEXT NOT NULL DEFAULT 'leave',
  paid INTEGER NOT NULL DEFAULT 1,
  deduct_annual INTEGER NOT NULL DEFAULT 0,
  counts_as_working INTEGER NOT NULL DEFAULT 0,
  require_attachment INTEGER NOT NULL DEFAULT 0,
  advance_days INTEGER NOT NULL DEFAULT 0,
  approver_rule TEXT NOT NULL DEFAULT 'duration',
  approver_user_id INTEGER,
  allow_urgent INTEGER NOT NULL DEFAULT 1,
  max_days REAL,
  color TEXT, active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT,
  allow_hourly INTEGER NOT NULL DEFAULT 0,
  fund_mode TEXT NOT NULL DEFAULT 'none',
  max_per_month INTEGER,
  late_policy TEXT NOT NULL DEFAULT 'block');

CREATE TABLE IF NOT EXISTS to_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, department_id INTEGER,
  type_id INTEGER NOT NULL, type_code TEXT NOT NULL, type_name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'leave',
  paid INTEGER NOT NULL DEFAULT 1, deduct_annual INTEGER NOT NULL DEFAULT 0, counts_as_working INTEGER NOT NULL DEFAULT 0,
  from_date TEXT NOT NULL, from_part TEXT NOT NULL DEFAULT 'full', to_date TEXT NOT NULL, to_part TEXT NOT NULL DEFAULT 'full',
  days REAL NOT NULL DEFAULT 0, return_date TEXT,
  is_urgent INTEGER NOT NULL DEFAULT 0, urgent_deadline TEXT,
  reason TEXT, location TEXT, handover_user_id INTEGER, handover_note TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  approver_id INTEGER, approver_level TEXT, approver_basis TEXT,
  decided_by INTEGER, decided_at TEXT, decision_note TEXT, self_registered INTEGER NOT NULL DEFAULT 0,
  cancelled_by INTEGER, cancelled_at TEXT, cancel_reason TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT,
  decided_on_behalf_of INTEGER,
  unit TEXT NOT NULL DEFAULT 'day', from_time TEXT, to_time TEXT, hours REAL,
  fund_mode TEXT NOT NULL DEFAULT 'none', is_late INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_to_req_user ON to_requests(user_id, status);
CREATE INDEX IF NOT EXISTS idx_to_req_approver ON to_requests(approver_id, status);
CREATE INDEX IF NOT EXISTS idx_to_req_dates ON to_requests(from_date, to_date);

CREATE TABLE IF NOT EXISTS to_request_days (
  request_id INTEGER NOT NULL REFERENCES to_requests(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL, date TEXT NOT NULL, part TEXT NOT NULL DEFAULT 'full', portion REAL NOT NULL DEFAULT 1,
  from_time TEXT, to_time TEXT, hours REAL,
  PRIMARY KEY (request_id, date));
CREATE INDEX IF NOT EXISTS idx_to_days_user ON to_request_days(user_id, date);
CREATE INDEX IF NOT EXISTS idx_to_days_date ON to_request_days(date);

CREATE TABLE IF NOT EXISTS to_balances (
  user_id INTEGER NOT NULL, year INTEGER NOT NULL,
  base_override REAL, carried_over REAL NOT NULL DEFAULT 0, adjustment REAL NOT NULL DEFAULT 0, note TEXT,
  updated_by INTEGER, updated_at TEXT, PRIMARY KEY (user_id, year));

CREATE TABLE IF NOT EXISTS to_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, request_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT,
  on_behalf_of INTEGER);
CREATE INDEX IF NOT EXISTS idx_to_hist ON to_history(request_id);

CREATE TABLE IF NOT EXISTS to_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, request_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  fund TEXT NOT NULL,                     -- carried | annual | comp
  ref_year INTEGER, grant_id INTEGER, days REAL NOT NULL DEFAULT 0, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_to_alloc_req ON to_allocations(request_id);
CREATE INDEX IF NOT EXISTS idx_to_alloc_user ON to_allocations(user_id, fund, ref_year);

CREATE TABLE IF NOT EXISTS to_comp_grants (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
  source_type TEXT NOT NULL, source_id INTEGER, work_date TEXT NOT NULL,
  hours REAL NOT NULL DEFAULT 0, days REAL NOT NULL DEFAULT 0, expires_on TEXT, note TEXT,
  status TEXT NOT NULL DEFAULT 'active',  -- active | revoked
  revoked_at TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS idx_to_comp_user ON to_comp_grants(user_id, status);
CREATE INDEX IF NOT EXISTS idx_to_comp_src ON to_comp_grants(source_type, source_id);

CREATE TABLE IF NOT EXISTS to_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, year INTEGER, fund TEXT NOT NULL, kind TEXT NOT NULL,
  days REAL NOT NULL DEFAULT 0, hours REAL, request_id INTEGER, grant_id INTEGER, period TEXT, note TEXT,
  actor_id INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_to_ledger_user ON to_ledger(user_id, year);
CREATE INDEX IF NOT EXISTS idx_to_ledger_kind ON to_ledger(kind, year);

CREATE TABLE IF NOT EXISTS to_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT,
  type_codes TEXT,                        -- JSON: mã loại áp dụng (rỗng: mọi loại)
  file_id INTEGER NOT NULL, placeholders TEXT, is_default INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
