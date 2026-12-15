-- 0030_gpmb.sql — Boi thuong - Giai phong mat bang (module PII). Port tu server/modules/gpmb (001_init).
-- Dialect SQLite, dung CHUNG app.db voi Node: CREATE ... IF NOT EXISTS nen idempotent tren DB Node da co san.
-- Du lieu nguoi dan (gpmb_owners: ten/CCCD/dien thoai/dia chi) va so tien boi thuong (gpmb_cases.comp_*, gpmb_payments)
-- la PII: KHONG dua vao tim kiem toan cuc, nhat ky, su kien, thong bao. Migration nay chi la luoc do, khong chua du lieu.
CREATE TABLE IF NOT EXISTS gpmb_cases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL, code TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'household',
  house_no TEXT, street TEXT, quarter TEXT, ward TEXT,
  map_sheet TEXT, parcel_no TEXT, land_type TEXT, parcel_area REAL, recover_kind TEXT, recover_area REAL,
  legal_status TEXT, assets TEXT NOT NULL DEFAULT '[]', assets_note TEXT,
  team_dept_id INTEGER, officer_id INTEGER, workflow_job_id INTEGER,
  status TEXT NOT NULL DEFAULT 'open', issue_type TEXT, issue_note TEXT, note TEXT,
  comp_land INTEGER, comp_assets INTEGER, comp_support INTEGER, comp_bonus INTEGER,
  plan_decision_no TEXT, plan_decision_date TEXT, plan_note TEXT,
  tdc_form TEXT, tdc_wish1 TEXT, tdc_wish2 TEXT, tdc_wish3 TEXT, tdc_status TEXT, tdc_decision_no TEXT, tdc_decision_date TEXT,
  tdc_handover_date TEXT, tdc_note TEXT,
  handover_status TEXT, handover_date TEXT, handover_record_no TEXT, handover_area REAL, handover_note TEXT,
  enforce INTEGER NOT NULL DEFAULT 0, enforce_decision_no TEXT, enforce_decision_date TEXT, enforce_date TEXT, enforce_note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_gpmb_case_code ON gpmb_cases(project_id, code) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_gpmb_case_parcel ON gpmb_cases(project_id, map_sheet, parcel_no);
CREATE INDEX IF NOT EXISTS idx_gpmb_case_team ON gpmb_cases(team_dept_id, status);
CREATE INDEX IF NOT EXISTS idx_gpmb_case_officer ON gpmb_cases(officer_id, status);

CREATE TABLE IF NOT EXISTS gpmb_owners (
  id INTEGER PRIMARY KEY AUTOINCREMENT, case_id INTEGER NOT NULL, full_name TEXT NOT NULL, role TEXT,
  id_number TEXT, phone TEXT, address TEXT, sort_order INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_gpmb_owner_case ON gpmb_owners(case_id);

CREATE TABLE IF NOT EXISTS gpmb_case_steps (
  case_id INTEGER NOT NULL, step_key TEXT NOT NULL, done_date TEXT, note TEXT, updated_by INTEGER, updated_at TEXT,
  PRIMARY KEY (case_id, step_key));

CREATE TABLE IF NOT EXISTS gpmb_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, case_id INTEGER NOT NULL, pay_date TEXT NOT NULL, amount INTEGER NOT NULL,
  voucher_no TEXT, content TEXT, created_by INTEGER, created_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_gpmb_pay_case ON gpmb_payments(case_id);