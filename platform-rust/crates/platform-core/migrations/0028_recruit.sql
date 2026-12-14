-- 0028_recruit — schema phân hệ Tuyển dụng (tiền tố rc_).
-- Port nguyên văn migration 001_init của server/modules/recruit/schema.js. Dialect SQLite, IF NOT EXISTS.
-- KHÔNG sửa migration đã áp (sqlx checksum) — chỉ thêm số mới.
CREATE TABLE IF NOT EXISTS rc_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  year INTEGER NOT NULL, title TEXT NOT NULL, note TEXT,
  status TEXT NOT NULL DEFAULT 'draft',              -- draft | submitted | approved | rejected
  submitted_at TEXT, submitted_by INTEGER,
  decided_by INTEGER, decided_at TEXT, decision_note TEXT, decision_no TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_rc_plans_year ON rc_plans(year);

CREATE TABLE IF NOT EXISTS rc_plan_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, plan_id INTEGER NOT NULL REFERENCES rc_plans(id),
  position_ref INTEGER, position_name TEXT NOT NULL,  -- position_ref: id vị trí việc làm (module Hồ sơ) nếu có
  department_id INTEGER, quantity INTEGER NOT NULL DEFAULT 1,
  method TEXT NOT NULL DEFAULT 'xet_tuyen',          -- xet_tuyen | thi_tuyen | hdld
  requirements TEXT, expected_time TEXT, note TEXT, request_id INTEGER, sort_order INTEGER DEFAULT 0,
  created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_rc_plan_items ON rc_plan_items(plan_id);

CREATE TABLE IF NOT EXISTS rc_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  department_id INTEGER NOT NULL, position_ref INTEGER, position_name TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1, method TEXT NOT NULL DEFAULT 'xet_tuyen',
  reason TEXT, requirements TEXT, needed_by TEXT,
  status TEXT NOT NULL DEFAULT 'pending',            -- pending | approved | rejected | cancelled
  requested_by INTEGER NOT NULL, decided_by INTEGER, decided_at TEXT, decision_note TEXT,
  plan_id INTEGER, plan_item_id INTEGER,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_rc_requests_status ON rc_requests(status);

CREATE TABLE IF NOT EXISTS rc_campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT, title TEXT NOT NULL, year INTEGER NOT NULL, plan_id INTEGER,
  method TEXT NOT NULL DEFAULT 'xet_tuyen',
  status TEXT NOT NULL DEFAULT 'draft',              -- draft | open | in_progress | finalized | announced | closed | cancelled
  conditions TEXT, description TEXT, notice_date TEXT, apply_from TEXT, apply_to TEXT,
  apply_place TEXT, contact TEXT, legal_basis TEXT,
  finalized_at TEXT, finalized_by INTEGER, announced_at TEXT, announced_by INTEGER, result_decision_no TEXT,
  closed_at TEXT, cancelled_at TEXT, cancel_reason TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_rc_campaigns_year ON rc_campaigns(year, status);

CREATE TABLE IF NOT EXISTS rc_campaign_positions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, campaign_id INTEGER NOT NULL REFERENCES rc_campaigns(id),
  position_ref INTEGER, position_name TEXT NOT NULL, department_id INTEGER,
  quota INTEGER NOT NULL DEFAULT 1, requirements TEXT, plan_item_id INTEGER, request_id INTEGER, sort_order INTEGER DEFAULT 0,
  created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_rc_cpos ON rc_campaign_positions(campaign_id);

CREATE TABLE IF NOT EXISTS rc_council (
  campaign_id INTEGER NOT NULL REFERENCES rc_campaigns(id), user_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',               -- chair | vice_chair | secretary | member
  note TEXT, created_at TEXT, PRIMARY KEY (campaign_id, user_id));
CREATE INDEX IF NOT EXISTS idx_rc_council_user ON rc_council(user_id);

CREATE TABLE IF NOT EXISTS rc_rounds (
  id INTEGER PRIMARY KEY AUTOINCREMENT, campaign_id INTEGER NOT NULL REFERENCES rc_campaigns(id),
  seq INTEGER NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'interview',
  scoring TEXT NOT NULL DEFAULT 'sheet',             -- sheet (phiếu chấm hội đồng) | direct (nhập điểm) | pass_fail (đạt/không đạt)
  max_score REAL NOT NULL DEFAULT 100, pass_score REAL NOT NULL DEFAULT 50,
  is_final INTEGER NOT NULL DEFAULT 0, description TEXT,
  created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_rc_rounds ON rc_rounds(campaign_id, seq);

CREATE TABLE IF NOT EXISTS rc_criteria (
  id INTEGER PRIMARY KEY AUTOINCREMENT, round_id INTEGER NOT NULL REFERENCES rc_rounds(id),
  name TEXT NOT NULL, max_score REAL NOT NULL DEFAULT 10, description TEXT, sort_order INTEGER DEFAULT 0,
  created_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_rc_criteria ON rc_criteria(round_id);

CREATE TABLE IF NOT EXISTS rc_reject_reasons (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER DEFAULT 0,
  created_at TEXT, updated_at TEXT, deleted_at TEXT);

CREATE TABLE IF NOT EXISTS rc_candidates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, campaign_id INTEGER NOT NULL REFERENCES rc_campaigns(id),
  cpos_id INTEGER,                                    -- vị trí dự tuyển (rc_campaign_positions.id)
  full_name TEXT NOT NULL, birth_date TEXT, gender TEXT, phone TEXT, email TEXT, address TEXT,
  education_level TEXT, major TEXT, school TEXT, priority_code TEXT, note TEXT,
  consent INTEGER NOT NULL DEFAULT 0, consent_at TEXT, source TEXT DEFAULT 'manual',
  round_seq INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active',              -- active | rejected
  reject_reason_id INTEGER, reject_note TEXT, rejected_round INTEGER, rejected_at TEXT, rejected_by INTEGER,
  final_score REAL, priority_points REAL, total_score REAL, rank_no INTEGER,
  result TEXT,                                        -- passed | not_passed | tie
  result_note TEXT,
  hired_user_id INTEGER, transferred_at TEXT, transferred_by INTEGER, onboarding_id INTEGER,
  anonymized_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_rc_cand_campaign ON rc_candidates(campaign_id, status);
CREATE INDEX IF NOT EXISTS idx_rc_cand_email ON rc_candidates(email);
CREATE INDEX IF NOT EXISTS idx_rc_cand_phone ON rc_candidates(phone);

CREATE TABLE IF NOT EXISTS rc_round_results (
  candidate_id INTEGER NOT NULL, round_id INTEGER NOT NULL,
  score REAL, passed INTEGER, sheets INTEGER DEFAULT 0, note TEXT, decided_by INTEGER, decided_at TEXT,
  PRIMARY KEY (candidate_id, round_id));

CREATE TABLE IF NOT EXISTS rc_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT, campaign_id INTEGER NOT NULL REFERENCES rc_campaigns(id), round_id INTEGER,
  title TEXT NOT NULL, start_at TEXT NOT NULL, end_at TEXT, location TEXT, note TEXT,
  council_notified_at TEXT, invited_at TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_rc_sched ON rc_schedules(campaign_id, start_at);

CREATE TABLE IF NOT EXISTS rc_schedule_graders (
  schedule_id INTEGER NOT NULL REFERENCES rc_schedules(id), user_id INTEGER NOT NULL, PRIMARY KEY (schedule_id, user_id));
CREATE INDEX IF NOT EXISTS idx_rc_sched_grader ON rc_schedule_graders(user_id);

CREATE TABLE IF NOT EXISTS rc_schedule_candidates (
  schedule_id INTEGER NOT NULL REFERENCES rc_schedules(id), candidate_id INTEGER NOT NULL,
  slot_at TEXT, invite_status TEXT, invited_at TEXT, PRIMARY KEY (schedule_id, candidate_id));
CREATE INDEX IF NOT EXISTS idx_rc_sched_cand ON rc_schedule_candidates(candidate_id);

CREATE TABLE IF NOT EXISTS rc_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT, candidate_id INTEGER NOT NULL, round_id INTEGER NOT NULL, grader_id INTEGER NOT NULL,
  items TEXT, total REAL, comment TEXT,
  status TEXT NOT NULL DEFAULT 'draft',               -- draft | submitted
  submitted_at TEXT, created_at TEXT, updated_at TEXT,
  UNIQUE (candidate_id, round_id, grader_id));
CREATE INDEX IF NOT EXISTS idx_rc_scores_grader ON rc_scores(grader_id, status);

CREATE TABLE IF NOT EXISTS rc_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, campaign_id INTEGER, candidate_id INTEGER, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_rc_hist ON rc_history(campaign_id, candidate_id);
