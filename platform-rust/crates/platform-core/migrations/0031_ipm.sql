-- 0031_ipm: Du an dau tu (ipm_*) - 14 bang. DDL dung theo server/modules/ipm/index.js (migration 001_init), dung chung app.db voi Node.
-- IF NOT EXISTS: an toan khi Node da tao truoc. KHONG chua du lieu that.
CREATE TABLE IF NOT EXISTS ipm_projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL, name TEXT NOT NULL,
  group_code TEXT, work_type TEXT, work_level TEXT, location TEXT, scale TEXT, investor TEXT, decision_level TEXT,
  funding_sources TEXT NOT NULL DEFAULT '[]', start_year INTEGER, end_year INTEGER,
  phase TEXT NOT NULL DEFAULT 'prepare', status TEXT NOT NULL DEFAULT 'active',
  department_id INTEGER, officer_id INTEGER, task_project_id INTEGER,
  progress_pct REAL NOT NULL DEFAULT 0, progress_date TEXT, description TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ipm_proj_code ON ipm_projects(code) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ipm_proj_officer ON ipm_projects(officer_id, status);

CREATE TABLE IF NOT EXISTS ipm_decisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL,
  kind TEXT NOT NULL,                               -- policy | approve | adjust
  number TEXT, date TEXT, authority TEXT, total INTEGER,
  cost_gpmb INTEGER, cost_construction INTEGER, cost_equipment INTEGER, cost_management INTEGER,
  cost_consulting INTEGER, cost_other INTEGER, cost_contingency INTEGER, content TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_dec_proj ON ipm_decisions(project_id);

CREATE TABLE IF NOT EXISTS ipm_legal_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, phase TEXT NOT NULL, name TEXT NOT NULL, basis TEXT,
  status TEXT NOT NULL DEFAULT 'todo', doc_no TEXT, doc_date TEXT, issuer TEXT, due_date TEXT, note TEXT, sort_order INTEGER DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_legal_proj ON ipm_legal_items(project_id);

CREATE TABLE IF NOT EXISTS ipm_contractors (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, tax_code TEXT, address TEXT, representative TEXT, rep_title TEXT,
  phone TEXT, email TEXT, note TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ipm_contractor_tax ON ipm_contractors(tax_code) WHERE deleted_at IS NULL AND tax_code IS NOT NULL;

CREATE TABLE IF NOT EXISTS ipm_contractor_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT, contractor_id INTEGER NOT NULL, contract_id INTEGER, project_id INTEGER,
  review_date TEXT, rating TEXT, score REAL, content TEXT, reviewer_id INTEGER, created_by INTEGER, created_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_review_k ON ipm_contractor_reviews(contractor_id);

CREATE TABLE IF NOT EXISTS ipm_packages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, name TEXT NOT NULL, field TEXT, price INTEGER,
  funding_source TEXT, selection_method TEXT, procurement_mode TEXT, online INTEGER NOT NULL DEFAULT 0, org_time TEXT,
  contract_type TEXT, duration TEXT, plan_decision_no TEXT, plan_decision_date TEXT,
  status TEXT NOT NULL DEFAULT 'planned', contractor_id INTEGER, award_price INTEGER, award_decision_no TEXT, award_decision_date TEXT,
  note TEXT, sort_order INTEGER DEFAULT 0, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_pkg_proj ON ipm_packages(project_id);

CREATE TABLE IF NOT EXISTS ipm_contracts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, package_id INTEGER, contractor_id INTEGER,
  number TEXT NOT NULL, sign_date TEXT, name TEXT, value INTEGER, contract_type TEXT, start_date TEXT, end_date TEXT,
  status TEXT NOT NULL DEFAULT 'active', acceptance_date TEXT, acceptance_no TEXT, acceptance_note TEXT,
  warranty_months INTEGER, warranty_end TEXT, warranty_note TEXT, settlement_value INTEGER, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_contract_proj ON ipm_contracts(project_id);
CREATE INDEX IF NOT EXISTS idx_ipm_contract_k ON ipm_contracts(contractor_id);

CREATE TABLE IF NOT EXISTS ipm_contract_amendments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, contract_id INTEGER NOT NULL, number TEXT, sign_date TEXT, content TEXT,
  value_change INTEGER NOT NULL DEFAULT 0, new_end_date TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_amend_c ON ipm_contract_amendments(contract_id);

CREATE TABLE IF NOT EXISTS ipm_guarantees (
  id INTEGER PRIMARY KEY AUTOINCREMENT, contract_id INTEGER NOT NULL, kind TEXT NOT NULL, bank TEXT, number TEXT, value INTEGER,
  issue_date TEXT, expiry_date TEXT, status TEXT NOT NULL DEFAULT 'active', reminded_stage INTEGER, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_guar_exp ON ipm_guarantees(status, expiry_date);

CREATE TABLE IF NOT EXISTS ipm_disbursements (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, contract_id INTEGER,
  kind TEXT NOT NULL,                               -- advance | payment | other
  pay_date TEXT NOT NULL, plan_year INTEGER, amount INTEGER NOT NULL, advance_recovered INTEGER NOT NULL DEFAULT 0,
  funding_source TEXT, voucher_no TEXT, content TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_disb_proj ON ipm_disbursements(project_id, plan_year);
CREATE INDEX IF NOT EXISTS idx_ipm_disb_contract ON ipm_disbursements(contract_id);

CREATE TABLE IF NOT EXISTS ipm_capital_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, year INTEGER NOT NULL, funding_source TEXT,
  kind TEXT NOT NULL,                               -- initial | adjust | supplement
  amount INTEGER NOT NULL DEFAULT 0, decision_no TEXT, decision_date TEXT, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_cap_year ON ipm_capital_plans(year, project_id);

CREATE TABLE IF NOT EXISTS ipm_milestones (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'other',
  planned_date TEXT, actual_date TEXT, percent REAL, note TEXT, sort_order INTEGER DEFAULT 0, reminded_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_ms_proj ON ipm_milestones(project_id);

CREATE TABLE IF NOT EXISTS ipm_progress_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, log_date TEXT NOT NULL, percent REAL NOT NULL, note TEXT,
  created_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_plog ON ipm_progress_log(project_id, log_date);

CREATE TABLE IF NOT EXISTS ipm_period_notes (
  project_id INTEGER NOT NULL, period_key TEXT NOT NULL, issues TEXT, proposals TEXT, updated_by INTEGER, updated_at TEXT,
  PRIMARY KEY (project_id, period_key));
