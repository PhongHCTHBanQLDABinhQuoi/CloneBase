'use strict';
/**
 * Migration module HỒ SƠ NHÂN SỰ. Thêm migration mới vào CUỐI mảng, không sửa migration đã chạy.
 *  001_init : hồ sơ, hợp đồng, quá trình công tác, diễn biến lương, khen thưởng – kỷ luật, đào tạo, nhắc việc.
 *  002_dot3 : vị trí việc làm (NĐ 106/2020) và định biên; trường tùy chỉnh; loại giấy tờ, giấy tờ nhân sự;
 *             người phụ thuộc (bảng hrm_dependents — module Tiền lương đọc); đề xuất cập nhật thông tin;
 *             quyết định nhân sự có hiệu lực; tạm nghỉ; lý do nghỉ việc; loại hợp đồng; mẫu văn bản Word.
 *             Danh mục mặc định được chèn bằng up() để CSDL đang chạy cũng có (seed chỉ chạy một lần).
 */
const { now } = require('../../core/http');

const INIT_SQL = `
CREATE TABLE IF NOT EXISTS hrm_profiles (
  user_id INTEGER PRIMARY KEY,
  birth_place TEXT, ethnicity TEXT, religion TEXT, hometown TEXT, permanent_address TEXT, current_address TEXT,
  emergency_name TEXT, emergency_relation TEXT, emergency_phone TEXT, unions TEXT,
  id_number TEXT, id_issue_date TEXT, id_issue_place TEXT, social_insurance_no TEXT, tax_code TEXT, bank_account TEXT, bank_name TEXT,
  education_level TEXT, major TEXT, political_theory TEXT, state_mgmt TEXT, it_level TEXT, foreign_language TEXT, party_date TEXT,
  staff_type TEXT, rank_title TEXT, rank_code TEXT, salary_step INTEGER, salary_coef REAL, step_date TEXT,
  grade_group TEXT, raise_cycle_months INTEGER, raise_delay_months INTEGER,
  position_allowance REAL, other_allowance TEXT, job_position TEXT, recruited_at TEXT, note TEXT,
  updated_by INTEGER, created_at TEXT, updated_at TEXT);

CREATE TABLE IF NOT EXISTS hrm_contracts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
  contract_no TEXT, contract_type TEXT, signed_date TEXT, start_date TEXT, end_date TEXT, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_hrm_contracts_user ON hrm_contracts(user_id);
CREATE INDEX IF NOT EXISTS idx_hrm_contracts_end ON hrm_contracts(end_date);

CREATE TABLE IF NOT EXISTS hrm_work_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
  from_date TEXT, to_date TEXT, unit TEXT, position TEXT, decision_no TEXT, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_hrm_work_user ON hrm_work_history(user_id);

CREATE TABLE IF NOT EXISTS hrm_salary_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
  effective_date TEXT, rank_title TEXT, rank_code TEXT, step INTEGER, coef REAL, decision_no TEXT, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_hrm_salary_user ON hrm_salary_history(user_id);

CREATE TABLE IF NOT EXISTS hrm_rewards (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'reward', date TEXT, decision_no TEXT, form TEXT, reason TEXT, level TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_hrm_rewards_user ON hrm_rewards(user_id);

CREATE TABLE IF NOT EXISTS hrm_trainings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
  course TEXT, institution TEXT, from_date TEXT, to_date TEXT, certificate TEXT, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_hrm_trainings_user ON hrm_trainings(user_id);

CREATE TABLE IF NOT EXISTS hrm_reminders (
  kind TEXT NOT NULL, ref_id INTEGER NOT NULL, due_date TEXT NOT NULL, user_id INTEGER, sent_at TEXT,
  PRIMARY KEY (kind, ref_id, due_date));
`;

const DOT3_SQL = `
ALTER TABLE hrm_profiles ADD COLUMN job_position_id INTEGER;
ALTER TABLE hrm_profiles ADD COLUMN seniority_pct REAL;
ALTER TABLE hrm_profiles ADD COLUMN work_status TEXT;
ALTER TABLE hrm_profiles ADD COLUMN left_at TEXT;
ALTER TABLE hrm_profiles ADD COLUMN leave_reason_id INTEGER;
ALTER TABLE hrm_profiles ADD COLUMN left_note TEXT;
CREATE INDEX IF NOT EXISTS idx_hrm_profiles_idno ON hrm_profiles(id_number);
CREATE INDEX IF NOT EXISTS idx_hrm_profiles_bhxh ON hrm_profiles(social_insurance_no);
CREATE INDEX IF NOT EXISTS idx_hrm_profiles_jp ON hrm_profiles(job_position_id);

ALTER TABLE hrm_contracts ADD COLUMN contract_type_id INTEGER;
ALTER TABLE hrm_salary_history ADD COLUMN kind TEXT;
ALTER TABLE hrm_salary_history ADD COLUMN seniority_pct REAL;
ALTER TABLE hrm_salary_history ADD COLUMN decision_id INTEGER;
ALTER TABLE hrm_work_history ADD COLUMN decision_id INTEGER;
ALTER TABLE hrm_rewards ADD COLUMN decision_id INTEGER;

-- Vị trí việc làm (NĐ 106/2020/NĐ-CP): danh mục + định biên theo phòng
CREATE TABLE IF NOT EXISTS hrm_job_positions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL, name TEXT NOT NULL,
  group_kind TEXT NOT NULL DEFAULT 'professional',   -- leader | professional | support
  description TEXT, competency TEXT,                  -- bản mô tả công việc, khung năng lực
  rank_title TEXT, rank_grade TEXT, rank_code TEXT,   -- chức danh nghề nghiệp, hạng, mã số tương ứng
  sort_order INTEGER DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrm_jp_code ON hrm_job_positions(code) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS hrm_job_position_quotas (
  id INTEGER PRIMARY KEY AUTOINCREMENT, position_id INTEGER NOT NULL, department_id INTEGER NOT NULL,
  quota INTEGER NOT NULL DEFAULT 0, note TEXT, updated_by INTEGER, updated_at TEXT,
  UNIQUE (position_id, department_id));

-- Trường tùy chỉnh của hồ sơ
CREATE TABLE IF NOT EXISTS hrm_custom_fields (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL, group_name TEXT, field_type TEXT NOT NULL DEFAULT 'text', -- text | number | date | select | multiselect | bool
  options TEXT, required INTEGER NOT NULL DEFAULT 0, sensitive INTEGER NOT NULL DEFAULT 0, help TEXT,
  sort_order INTEGER DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS hrm_custom_values (
  user_id INTEGER NOT NULL, field_id INTEGER NOT NULL, value TEXT, updated_by INTEGER, updated_at TEXT,
  PRIMARY KEY (user_id, field_id));

-- Giấy tờ nhân sự
CREATE TABLE IF NOT EXISTS hrm_doc_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, name TEXT NOT NULL,
  has_expiry INTEGER NOT NULL DEFAULT 0, remind_days INTEGER NOT NULL DEFAULT 30,
  notify_hr INTEGER NOT NULL DEFAULT 1, notify_self INTEGER NOT NULL DEFAULT 1, notify_manager INTEGER NOT NULL DEFAULT 0,
  hidden_from_self INTEGER NOT NULL DEFAULT 0, note TEXT, sort_order INTEGER DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ux_hrm_doc_types_code ON hrm_doc_types(code) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS hrm_documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, type_id INTEGER NOT NULL,
  doc_no TEXT, issue_date TEXT, issue_place TEXT, expiry_date TEXT, note TEXT,
  hidden_from_self INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_hrm_documents_user ON hrm_documents(user_id);
CREATE INDEX IF NOT EXISTS idx_hrm_documents_exp ON hrm_documents(expiry_date);

-- Người phụ thuộc, gia đình (module Tiền lương đọc bảng này để tính giảm trừ gia cảnh)
CREATE TABLE IF NOT EXISTS hrm_dependents (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
  full_name TEXT NOT NULL, relation TEXT, dob TEXT, id_number TEXT, tax_code TEXT,
  is_tax_dependent INTEGER NOT NULL DEFAULT 0, from_date TEXT, to_date TEXT, note TEXT,
  created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_hrm_dependents_user ON hrm_dependents(user_id);

-- Đề xuất cập nhật thông tin (nhân viên gửi, HR duyệt)
CREATE TABLE IF NOT EXISTS hrm_change_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
  kind TEXT NOT NULL,                       -- profile | dependent | document
  action TEXT NOT NULL DEFAULT 'update',    -- update | create | delete
  target_id INTEGER, payload TEXT, before_data TEXT, summary TEXT, note TEXT,
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | approved | rejected | cancelled
  assigned_to INTEGER, reviewer_id INTEGER, reviewed_at TEXT, review_note TEXT, result_id INTEGER,
  source TEXT, source_id INTEGER,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_hrm_cr_user ON hrm_change_requests(user_id, status);
CREATE INDEX IF NOT EXISTS idx_hrm_cr_status ON hrm_change_requests(status);

-- Quyết định nhân sự có hiệu lực
CREATE TABLE IF NOT EXISTS hrm_decisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
  kind TEXT NOT NULL, decision_no TEXT, signed_date TEXT, effective_date TEXT NOT NULL, end_date TEXT,
  signer TEXT, content TEXT, changes TEXT,
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | applied | cancelled
  applied_at TEXT, applied_by INTEGER, apply_log TEXT, cancelled_at TEXT, cancel_reason TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_hrm_decisions_user ON hrm_decisions(user_id);
CREATE INDEX IF NOT EXISTS idx_hrm_decisions_status ON hrm_decisions(status, effective_date);

-- Tạm nghỉ (thai sản, ốm dài ngày, không lương, tạm hoãn)
CREATE TABLE IF NOT EXISTS hrm_leaves (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
  kind TEXT NOT NULL, start_date TEXT NOT NULL, expected_end TEXT, actual_end TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled', -- scheduled | on_leave | returned | cancelled
  decision_id INTEGER, note TEXT, return_note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_hrm_leaves_user ON hrm_leaves(user_id, status);

-- Danh mục lý do nghỉ việc
CREATE TABLE IF NOT EXISTS hrm_leave_reasons (
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT, name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other',   -- voluntary | involuntary | retire | transfer | other
  sort_order INTEGER DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT, updated_at TEXT, deleted_at TEXT);

-- Loại hợp đồng, số ngày nhắc hết hạn riêng
CREATE TABLE IF NOT EXISTS hrm_contract_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT, name TEXT NOT NULL,
  has_term INTEGER NOT NULL DEFAULT 1, remind_days INTEGER NOT NULL DEFAULT 30, note TEXT,
  sort_order INTEGER DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT, updated_at TEXT, deleted_at TEXT);

-- Mẫu văn bản Word (.docx) để sinh hợp đồng, quyết định
CREATE TABLE IF NOT EXISTS hrm_doc_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'khac',
  description TEXT, file_id INTEGER, placeholders TEXT, active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
`;

/** Danh mục mặc định — HCTH rà soát, điều chỉnh tại Hồ sơ nhân sự, Danh mục. */
const DEFAULT_DOC_TYPES = [
  // code, name, has_expiry, remind_days, notify_hr, notify_self, notify_manager, note
  ['CCCD', 'Căn cước công dân, thẻ căn cước', 1, 60, 1, 1, 0, 'Luật Căn cước 2023: đổi thẻ khi đủ 14, 25, 40, 60 tuổi'],
  ['CCHN', 'Chứng chỉ hành nghề hoạt động xây dựng', 1, 90, 1, 1, 1, 'Thời hạn ghi trên chứng chỉ (Luật Xây dựng và nghị định hướng dẫn); HCTH xác nhận số ngày nhắc trước'],
  ['BANGCM', 'Bằng tốt nghiệp chuyên môn', 0, 0, 1, 0, 0, null],
  ['LLCT', 'Bằng, chứng nhận lý luận chính trị', 0, 0, 1, 0, 0, null],
  ['QLNN', 'Chứng chỉ bồi dưỡng quản lý nhà nước', 0, 0, 1, 0, 0, null],
  ['SYLL', 'Sơ yếu lý lịch', 0, 0, 1, 0, 0, null],
  ['GKSK', 'Giấy chứng nhận sức khỏe', 1, 30, 1, 1, 0, 'Thông thường có giá trị 12 tháng'],
  ['BHXH', 'Sổ bảo hiểm xã hội', 0, 0, 1, 0, 0, null],
  ['QDTD', 'Quyết định tuyển dụng, tiếp nhận', 0, 0, 1, 0, 0, null],
  ['GPLX', 'Giấy phép lái xe', 1, 60, 1, 1, 1, 'Áp dụng vị trí lái xe'],
  ['HOCHIEU', 'Hộ chiếu', 1, 90, 1, 1, 0, null],
];
const DEFAULT_CONTRACT_TYPES = [
  // code, name, has_term, remind_days, note
  ['HDLV_XDTH', 'Hợp đồng làm việc xác định thời hạn', 1, 60, 'Luật Viên chức (sđbs 2019), NĐ 115/2020/NĐ-CP'],
  ['HDLV_KXDTH', 'Hợp đồng làm việc không xác định thời hạn', 0, 0, null],
  ['HDLD_XDTH', 'Hợp đồng lao động xác định thời hạn', 1, 30, 'Bộ luật Lao động 2019, Điều 20'],
  ['HDLD_KXDTH', 'Hợp đồng lao động không xác định thời hạn', 0, 0, null],
  ['HD111', 'Hợp đồng theo NĐ 111/2022/NĐ-CP', 1, 30, null],
  ['THUVIEC', 'Hợp đồng thử việc', 1, 7, 'Bộ luật Lao động 2019, Điều 25'],
  ['KHOAN', 'Hợp đồng khoán việc', 1, 15, null],
  ['PHULUC', 'Phụ lục hợp đồng', 1, 30, null],
  ['KHAC', 'Khác', 1, 30, null],
];
const DEFAULT_LEAVE_REASONS = [
  ['NGHIHUU', 'Nghỉ hưu', 'retire'],
  ['CHUYENCT', 'Chuyển công tác', 'transfer'],
  ['NGUYENVONG', 'Thôi việc theo nguyện vọng', 'voluntary'],
  ['DPCD', 'Đơn phương chấm dứt hợp đồng', 'voluntary'],
  ['HETHD', 'Hết hạn hợp đồng, không ký tiếp', 'involuntary'],
  ['TINHGIAN', 'Sắp xếp tổ chức bộ máy, tinh giản biên chế', 'involuntary'],
  ['KYLUAT', 'Buộc thôi việc (kỷ luật)', 'involuntary'],
  ['KDDNV', 'Không đáp ứng yêu cầu nhiệm vụ (hai năm liên tiếp không hoàn thành nhiệm vụ)', 'involuntary'],
  ['TUTRAN', 'Từ trần', 'other'],
  ['KHAC', 'Lý do khác', 'other'],
];
/**
 * Vị trí việc làm mẫu theo ba nhóm của NĐ 106/2020/NĐ-CP. Là gợi ý ban đầu — HCTH cập nhật theo
 * Đề án vị trí việc làm đã được phê duyệt (QĐ 02/QĐ-BQLDA ngày 08/5/2026) trước khi dùng báo cáo định biên.
 */
const DEFAULT_POSITIONS = [
  ['LD-GD', 'Giám đốc', 'leader', 'Lãnh đạo, điều hành chung; trực tiếp phụ trách Phòng HCTH, Phòng KH-TC'],
  ['LD-PGD', 'Phó Giám đốc', 'leader', 'Giúp Giám đốc phụ trách, chỉ đạo lĩnh vực được phân công'],
  ['LD-TP', 'Trưởng phòng', 'leader', 'Quản lý, điều hành phòng chuyên môn'],
  ['LD-PP', 'Phó Trưởng phòng', 'leader', 'Giúp Trưởng phòng phụ trách lĩnh vực được phân công'],
  ['CM-TCNS', 'Tổ chức nhân sự, thi đua khen thưởng', 'professional', 'Tổ chức cán bộ, hồ sơ nhân sự, chế độ chính sách, thi đua khen thưởng'],
  ['CM-HCTH', 'Hành chính tổng hợp', 'professional', 'Tổng hợp, quản trị công sở, kiểm soát nội bộ'],
  ['CM-VT', 'Văn thư', 'professional', 'Văn bản đến, đi; quản lý con dấu'],
  ['CM-LT', 'Lưu trữ', 'professional', 'Nghiệp vụ lưu trữ, số hóa hồ sơ'],
  ['CM-CNTT', 'Công nghệ thông tin', 'professional', 'Quản trị hệ thống, an toàn thông tin'],
  ['CM-KT', 'Kế toán', 'professional', 'Kế toán, thu chi, quyết toán'],
  ['CM-KHDT', 'Kế hoạch đầu tư, đấu thầu', 'professional', 'Kế hoạch vốn, lựa chọn nhà thầu, hợp đồng'],
  ['CM-QLDA', 'Quản lý dự án, giám sát thi công', 'professional', 'Quản lý kỹ thuật, tiến độ, chất lượng công trình'],
  ['CM-BT', 'Bồi thường, giải phóng mặt bằng', 'professional', 'Kiểm đếm, lập phương án bồi thường, hỗ trợ, tái định cư'],
  ['CM-PC', 'Pháp chế, tiếp công dân', 'professional', 'Pháp chế, chính sách; tiếp công dân, giải quyết khiếu nại, tố cáo'],
  ['HT-LX', 'Lái xe', 'support', 'Hỗ trợ, phục vụ'],
  ['HT-BV', 'Bảo vệ', 'support', 'Hỗ trợ, phục vụ'],
  ['HT-PV', 'Phục vụ, tạp vụ', 'support', 'Hỗ trợ, phục vụ'],
];

function seedCatalogs(db) {
  const t = now();
  if (!db.value('SELECT COUNT(*) FROM hrm_doc_types')) {
    DEFAULT_DOC_TYPES.forEach(([code, name, exp, days, hr, self, mgr, note], i) => db.insert('hrm_doc_types', {
      code, name, has_expiry: exp, remind_days: days, notify_hr: hr, notify_self: self, notify_manager: mgr, note, sort_order: i + 1, active: 1, created_at: t, updated_at: t,
    }));
  }
  if (!db.value('SELECT COUNT(*) FROM hrm_contract_types')) {
    DEFAULT_CONTRACT_TYPES.forEach(([code, name, term, days, note], i) => db.insert('hrm_contract_types', {
      code, name, has_term: term, remind_days: days, note, sort_order: i + 1, active: 1, created_at: t, updated_at: t,
    }));
  }
  if (!db.value('SELECT COUNT(*) FROM hrm_leave_reasons')) {
    DEFAULT_LEAVE_REASONS.forEach(([code, name, category], i) => db.insert('hrm_leave_reasons', { code, name, category, sort_order: i + 1, active: 1, created_at: t, updated_at: t }));
  }
  if (!db.value('SELECT COUNT(*) FROM hrm_job_positions')) {
    DEFAULT_POSITIONS.forEach(([code, name, group, description], i) => db.insert('hrm_job_positions', {
      code, name, group_kind: group, description, sort_order: i + 1, active: 1, note: 'Mẫu ban đầu, cập nhật theo Đề án vị trí việc làm', created_at: t, updated_at: t,
    }));
  }
  // Hợp đồng đã có: gắn loại theo tên (giữ nguyên trường chữ cũ)
  for (const ct of db.all('SELECT id, name FROM hrm_contract_types WHERE deleted_at IS NULL')) {
    db.run('UPDATE hrm_contracts SET contract_type_id = ? WHERE contract_type_id IS NULL AND contract_type = ?', ct.id, ct.name);
  }
  // Vị trí việc làm đang ghi bằng chữ: gắn liên kết khi trùng tên
  for (const jp of db.all('SELECT id, name FROM hrm_job_positions WHERE deleted_at IS NULL')) {
    db.run('UPDATE hrm_profiles SET job_position_id = ? WHERE job_position_id IS NULL AND lower(trim(job_position)) = lower(?)', jp.id, jp.name);
  }
}

const migrations = [
  { id: '001_init', sql: INIT_SQL },
  { id: '002_dot3', sql: DOT3_SQL, up: seedCatalogs },
];

module.exports = { migrations, DEFAULT_DOC_TYPES, DEFAULT_CONTRACT_TYPES, DEFAULT_LEAVE_REASONS };
