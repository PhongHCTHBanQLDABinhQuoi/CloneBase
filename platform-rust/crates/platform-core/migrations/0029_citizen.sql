-- 0029_citizen.sql — Tiếp công dân – Đơn thư (8 bảng ct_*). Port từ server/modules/citizen/index.js (001_init, 002_role).
-- Giai đoạn chuyển tiếp: đúng DDL bảng Node (IF NOT EXISTS). KHÔNG chứa dữ liệu công dân.
CREATE TABLE IF NOT EXISTS ct_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,                       -- regular | periodic | adhoc
  title TEXT, date TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL, location TEXT,
  host_id INTEGER, member_ids TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'planned', note TEXT, series_id TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ct_sched_date ON ct_schedules(date);
CREATE INDEX IF NOT EXISTS idx_ct_sched_series ON ct_schedules(series_id);

CREATE TABLE IF NOT EXISTS ct_receptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT, code_year INTEGER, code_seq INTEGER,
  received_at TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'regular', schedule_id INTEGER,
  receiver_id INTEGER, host_id INTEGER, co_receivers TEXT NOT NULL DEFAULT '[]',
  full_name TEXT, address TEXT, id_number TEXT, phone TEXT, name_norm TEXT, id_norm TEXT,
  is_group INTEGER NOT NULL DEFAULT 0, group_size INTEGER, representatives TEXT NOT NULL DEFAULT '[]',
  category TEXT NOT NULL, field TEXT, project_ref TEXT, project_name TEXT,
  content TEXT NOT NULL, result TEXT NOT NULL, result_note TEXT, refuse_reason TEXT, to_org TEXT,
  confidential INTEGER NOT NULL DEFAULT 0, petition_id INTEGER,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT, deleted_by INTEGER);
CREATE INDEX IF NOT EXISTS idx_ct_rec_time ON ct_receptions(received_at);
CREATE INDEX IF NOT EXISTS idx_ct_rec_name ON ct_receptions(name_norm);
CREATE INDEX IF NOT EXISTS idx_ct_rec_idn ON ct_receptions(id_norm);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ct_rec_code ON ct_receptions(code_year, code_seq);

CREATE TABLE IF NOT EXISTS ct_petitions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT, code_year INTEGER, code_seq INTEGER, lookup_code TEXT,
  received_date TEXT NOT NULL, source TEXT NOT NULL, source_org TEXT, source_doc_no TEXT, source_doc_date TEXT, reception_id INTEGER,
  petitioner_kind TEXT NOT NULL DEFAULT 'individual', group_size INTEGER,
  category TEXT NOT NULL, complaint_round INTEGER NOT NULL DEFAULT 1, is_multi INTEGER NOT NULL DEFAULT 0, categories TEXT,
  field TEXT, project_ref TEXT, project_name TEXT, summary TEXT NOT NULL,
  confidential INTEGER NOT NULL DEFAULT 0, anonymous INTEGER NOT NULL DEFAULT 0,
  conditions TEXT, eligible INTEGER, decision_known_date TEXT,
  authority TEXT, authority_org TEXT, duplicate_of INTEGER, times_sent INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'new',
  initial_due TEXT, initial_extended INTEGER NOT NULL DEFAULT 0,
  accepted_date TEXT, accept_doc_no TEXT, accept_doc_date TEXT, resolve_due TEXT,
  is_complex INTEGER NOT NULL DEFAULT 0, ext_count INTEGER NOT NULL DEFAULT 0, suspended_at TEXT, suspended_days INTEGER NOT NULL DEFAULT 0,
  handler_id INTEGER, handler_dept_id INTEGER, task_id INTEGER, workflow_job_id INTEGER,
  result_kind TEXT, result_doc_no TEXT, result_doc_date TEXT, result_summary TEXT, resolved_date TEXT,
  closed_at TEXT, closed_due TEXT, close_reason TEXT, close_to_org TEXT, close_doc_no TEXT, close_doc_date TEXT,
  prev_petition_id INTEGER, next_petition_id INTEGER,
  reminded_due TEXT, overdue_notified_due TEXT, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT, deleted_by INTEGER, delete_reason TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ct_pet_code ON ct_petitions(code_year, code_seq);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ct_pet_lookup ON ct_petitions(lookup_code);
CREATE INDEX IF NOT EXISTS idx_ct_pet_status ON ct_petitions(status);
CREATE INDEX IF NOT EXISTS idx_ct_pet_handler ON ct_petitions(handler_id, status);
CREATE INDEX IF NOT EXISTS idx_ct_pet_received ON ct_petitions(received_date);

CREATE TABLE IF NOT EXISTS ct_petitioners (
  id INTEGER PRIMARY KEY AUTOINCREMENT, petition_id INTEGER NOT NULL, sort_order INTEGER DEFAULT 0,
  full_name TEXT, id_number TEXT, address TEXT, phone TEXT, is_representative INTEGER NOT NULL DEFAULT 0,
  name_norm TEXT, id_norm TEXT);
CREATE INDEX IF NOT EXISTS idx_ct_ptr_pet ON ct_petitioners(petition_id);
CREATE INDEX IF NOT EXISTS idx_ct_ptr_name ON ct_petitioners(name_norm);
CREATE INDEX IF NOT EXISTS idx_ct_ptr_idn ON ct_petitioners(id_norm);

CREATE TABLE IF NOT EXISTS ct_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, petition_id INTEGER NOT NULL,
  doc_kind TEXT NOT NULL, doc_no TEXT, doc_date TEXT, method TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  delivered_date TEXT, recipient TEXT, tracking_no TEXT, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ct_del_pet ON ct_deliveries(petition_id);

CREATE TABLE IF NOT EXISTS ct_followups (
  id INTEGER PRIMARY KEY AUTOINCREMENT, petition_id INTEGER NOT NULL, kind TEXT NOT NULL, date TEXT NOT NULL,
  org TEXT, note TEXT, next_petition_id INTEGER, created_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ct_fu_pet ON ct_followups(petition_id);
CREATE INDEX IF NOT EXISTS idx_ct_fu_date ON ct_followups(date);

CREATE TABLE IF NOT EXISTS ct_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, name TEXT, file_id INTEGER NOT NULL, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ct_tpl_code ON ct_templates(code);

CREATE TABLE IF NOT EXISTS ct_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, entity_id INTEGER NOT NULL, user_id INTEGER,
  action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ct_hist ON ct_history(entity, entity_id);

-- Vai trò nghiệp vụ (Node: 002_role)
INSERT OR IGNORE INTO roles (code, name, description, is_system, created_at) VALUES ('citizen_officer', 'Cán bộ tiếp công dân, xử lý đơn thư', 'Tổ Tiếp dân, Phòng HCTH: tiếp công dân, vào sổ đơn thư, xử lý đơn, theo dõi thời hạn, báo cáo; xem danh tính người tố cáo.', 0, datetime('now','localtime'));
