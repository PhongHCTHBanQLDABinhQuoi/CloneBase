-- 0032_payroll — schema phan he Luong (tien to pr_). PII NANG: luong/thue/tam ung/phieu luong tung nguoi.
-- Port tu server/modules/payroll/index.js (MIGRATION_001 + MIGRATION_002 GOP THANH LUOC DO CUOI). Dialect SQLite, IF NOT EXISTS.
-- Tren DB cua Node cac bang da co day du cot -> khong doi gi. KHONG chua du lieu (khong seed, khong PII).
-- KHONG sua migration da ap (sqlx checksum) — chi them so moi.
CREATE TABLE IF NOT EXISTS pr_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS pr_columns (
  id INTEGER PRIMARY KEY AUTOINCREMENT, template_id INTEGER NOT NULL REFERENCES pr_templates(id),
  code TEXT NOT NULL, name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'money',
  grp TEXT NOT NULL DEFAULT 'income',
  formula TEXT, show_on_slip INTEGER NOT NULL DEFAULT 1, note TEXT, sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT,
  source TEXT, role TEXT);
CREATE INDEX IF NOT EXISTS idx_pr_columns_tpl ON pr_columns(template_id);
CREATE TABLE IF NOT EXISTS pr_constants (
  id INTEGER PRIMARY KEY AUTOINCREMENT, template_id INTEGER NOT NULL REFERENCES pr_templates(id),
  code TEXT NOT NULL, name TEXT NOT NULL, value REAL NOT NULL DEFAULT 0, note TEXT, sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT,
  source TEXT);
CREATE INDEX IF NOT EXISTS idx_pr_constants_tpl ON pr_constants(template_id);
CREATE TABLE IF NOT EXISTS pr_periods (
  id INTEGER PRIMARY KEY AUTOINCREMENT, template_id INTEGER, name TEXT NOT NULL,
  month INTEGER NOT NULL, year INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  note TEXT, def_json TEXT NOT NULL DEFAULT '{}',
  submitted_by INTEGER, submitted_at TEXT, approved_by INTEGER, approved_at TEXT, approve_note TEXT,
  sent_by INTEGER, sent_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT,
  kind TEXT NOT NULL DEFAULT 'monthly', sources_json TEXT, sync_json TEXT);
CREATE INDEX IF NOT EXISTS idx_pr_periods_status ON pr_periods(status);
CREATE INDEX IF NOT EXISTS idx_pr_periods_ym ON pr_periods(year, month);
CREATE INDEX IF NOT EXISTS idx_pr_periods_kind ON pr_periods(kind);
CREATE TABLE IF NOT EXISTS pr_rows (
  id INTEGER PRIMARY KEY AUTOINCREMENT, period_id INTEGER NOT NULL REFERENCES pr_periods(id), user_id INTEGER NOT NULL,
  username TEXT, full_name TEXT, title TEXT, department_id INTEGER, department_name TEXT,
  data TEXT NOT NULL DEFAULT '{}', calc TEXT NOT NULL DEFAULT '{}', errors TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT,
  warnings TEXT);
CREATE INDEX IF NOT EXISTS idx_pr_rows_period ON pr_rows(period_id);
CREATE INDEX IF NOT EXISTS idx_pr_rows_user ON pr_rows(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_pr_rows_live ON pr_rows(period_id, user_id) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS pr_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, period_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_pr_logs_period ON pr_logs(period_id);
CREATE TABLE IF NOT EXISTS pr_slip_views (
  period_id INTEGER NOT NULL, user_id INTEGER NOT NULL, viewed_at TEXT,
  confirmed_at TEXT, confirm_note TEXT, PRIMARY KEY (period_id, user_id));
CREATE TABLE IF NOT EXISTS pr_inquiries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, period_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  last_from TEXT, last_message_at TEXT, closed_by INTEGER, closed_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_pr_inquiries_live ON pr_inquiries(period_id, user_id) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS pr_inquiry_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, inquiry_id INTEGER NOT NULL REFERENCES pr_inquiries(id), user_id INTEGER NOT NULL,
  body TEXT NOT NULL, created_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_pr_inq_msg ON pr_inquiry_messages(inquiry_id);
CREATE TABLE IF NOT EXISTS pr_advances (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, amount REAL NOT NULL, reason TEXT, needed_date TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  decided_by INTEGER, decided_at TEXT, decision_note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT,
  deduct_ym TEXT, deducted_period_id INTEGER);
CREATE INDEX IF NOT EXISTS idx_pr_adv_user ON pr_advances(user_id, status);
CREATE INDEX IF NOT EXISTS idx_pr_adv_status ON pr_advances(status);
CREATE INDEX IF NOT EXISTS idx_pr_adv_deduct ON pr_advances(deducted_period_id);
CREATE TABLE IF NOT EXISTS pr_tax_settlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT, year INTEGER NOT NULL, user_id INTEGER NOT NULL,
  authorized INTEGER NOT NULL DEFAULT 0, authorized_by INTEGER, authorized_at TEXT, self_registered INTEGER NOT NULL DEFAULT 0,
  note TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_pr_tax_settlements ON pr_tax_settlements(year, user_id);
