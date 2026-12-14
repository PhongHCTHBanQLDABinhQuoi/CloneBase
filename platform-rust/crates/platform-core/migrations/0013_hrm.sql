-- 0013_hrm — schema phân hệ Hồ sơ nhân sự (tiền tố hrm_). Lane B, nhánh module/hrm.
-- Port từ server/modules/hrm/migrations.js (001_init + 002_dot3). Dialect SQLite, CHUNG app.db với Node.
-- Các ALTER ADD COLUMN của 002_dot3 được GỘP vào CREATE TABLE (cột đủ ngay từ đầu) để chạy được cả khi
-- app.db đã có bảng do Node tạo (CREATE IF NOT EXISTS = no-op) lẫn khi Rust chạy trước.
-- Danh mục mặc định (loại giấy tờ/hợp đồng, lý do nghỉ việc, vị trí việc làm) chèn có điều kiện cuối tệp.
-- KHÔNG sửa migration đã áp (sqlx checksum) — chỉ thêm số mới.
-- ⚠ Node: nếu Rust chạy migration này TRƯỚC, bước 002_dot3 của Node (ALTER ADD COLUMN) sẽ trùng cột → Nền cần
--   đối soát (cùng loại lỗi 0001_node_core/manager_id đã ghi ở HANG-DOI).

CREATE TABLE IF NOT EXISTS hrm_profiles (
  user_id INTEGER PRIMARY KEY,
  birth_place TEXT, ethnicity TEXT, religion TEXT, hometown TEXT, permanent_address TEXT, current_address TEXT,
  emergency_name TEXT, emergency_relation TEXT, emergency_phone TEXT, unions TEXT,
  id_number TEXT, id_issue_date TEXT, id_issue_place TEXT, social_insurance_no TEXT, tax_code TEXT, bank_account TEXT, bank_name TEXT,
  education_level TEXT, major TEXT, political_theory TEXT, state_mgmt TEXT, it_level TEXT, foreign_language TEXT, party_date TEXT,
  staff_type TEXT, rank_title TEXT, rank_code TEXT, salary_step INTEGER, salary_coef REAL, step_date TEXT,
  grade_group TEXT, raise_cycle_months INTEGER, raise_delay_months INTEGER,
  position_allowance REAL, other_allowance TEXT, job_position TEXT, recruited_at TEXT, note TEXT,
  updated_by INTEGER, created_at TEXT, updated_at TEXT, job_position_id INTEGER, seniority_pct REAL, work_status TEXT, left_at TEXT, leave_reason_id INTEGER, left_note TEXT);

CREATE TABLE IF NOT EXISTS hrm_contracts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
  contract_no TEXT, contract_type TEXT, signed_date TEXT, start_date TEXT, end_date TEXT, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT, contract_type_id INTEGER);
CREATE INDEX IF NOT EXISTS idx_hrm_contracts_user ON hrm_contracts(user_id);
CREATE INDEX IF NOT EXISTS idx_hrm_contracts_end ON hrm_contracts(end_date);

CREATE TABLE IF NOT EXISTS hrm_work_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
  from_date TEXT, to_date TEXT, unit TEXT, position TEXT, decision_no TEXT, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT, decision_id INTEGER);
CREATE INDEX IF NOT EXISTS idx_hrm_work_user ON hrm_work_history(user_id);

CREATE TABLE IF NOT EXISTS hrm_salary_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
  effective_date TEXT, rank_title TEXT, rank_code TEXT, step INTEGER, coef REAL, decision_no TEXT, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT, kind TEXT, seniority_pct REAL, decision_id INTEGER);
CREATE INDEX IF NOT EXISTS idx_hrm_salary_user ON hrm_salary_history(user_id);

CREATE TABLE IF NOT EXISTS hrm_rewards (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'reward', date TEXT, decision_no TEXT, form TEXT, reason TEXT, level TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT, decision_id INTEGER);
CREATE INDEX IF NOT EXISTS idx_hrm_rewards_user ON hrm_rewards(user_id);

CREATE TABLE IF NOT EXISTS hrm_trainings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
  course TEXT, institution TEXT, from_date TEXT, to_date TEXT, certificate TEXT, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_hrm_trainings_user ON hrm_trainings(user_id);

CREATE TABLE IF NOT EXISTS hrm_reminders (
  kind TEXT NOT NULL, ref_id INTEGER NOT NULL, due_date TEXT NOT NULL, user_id INTEGER, sent_at TEXT,
  PRIMARY KEY (kind, ref_id, due_date));


CREATE INDEX IF NOT EXISTS idx_hrm_profiles_idno ON hrm_profiles(id_number);
CREATE INDEX IF NOT EXISTS idx_hrm_profiles_bhxh ON hrm_profiles(social_insurance_no);
CREATE INDEX IF NOT EXISTS idx_hrm_profiles_jp ON hrm_profiles(job_position_id);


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

-- ===== Danh mục mặc định (chỉ chèn khi bảng còn trống) =====
INSERT INTO hrm_doc_types (code, name, has_expiry, remind_days, notify_hr, notify_self, notify_manager, note, sort_order, active, created_at, updated_at)
SELECT * FROM (
  SELECT 'CCCD', 'Căn cước công dân, thẻ căn cước', 1, 60, 1, 1, 0, 'Luật Căn cước 2023: đổi thẻ khi đủ 14, 25, 40, 60 tuổi', 1 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'CCHN', 'Chứng chỉ hành nghề hoạt động xây dựng', 1, 90, 1, 1, 1, 'Thời hạn ghi trên chứng chỉ (Luật Xây dựng và nghị định hướng dẫn); HCTH xác nhận số ngày nhắc trước', 2 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'BANGCM', 'Bằng tốt nghiệp chuyên môn', 0, 0, 1, 0, 0, NULL, 3 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'LLCT', 'Bằng, chứng nhận lý luận chính trị', 0, 0, 1, 0, 0, NULL, 4 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'QLNN', 'Chứng chỉ bồi dưỡng quản lý nhà nước', 0, 0, 1, 0, 0, NULL, 5 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'SYLL', 'Sơ yếu lý lịch', 0, 0, 1, 0, 0, NULL, 6 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'GKSK', 'Giấy chứng nhận sức khỏe', 1, 30, 1, 1, 0, 'Thông thường có giá trị 12 tháng', 7 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'BHXH', 'Sổ bảo hiểm xã hội', 0, 0, 1, 0, 0, NULL, 8 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'QDTD', 'Quyết định tuyển dụng, tiếp nhận', 0, 0, 1, 0, 0, NULL, 9 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'GPLX', 'Giấy phép lái xe', 1, 60, 1, 1, 1, 'Áp dụng vị trí lái xe', 10 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'HOCHIEU', 'Hộ chiếu', 1, 90, 1, 1, 0, NULL, 11 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
) WHERE NOT EXISTS (SELECT 1 FROM hrm_doc_types);
INSERT INTO hrm_contract_types (code, name, has_term, remind_days, note, sort_order, active, created_at, updated_at)
SELECT * FROM (
  SELECT 'HDLV_XDTH', 'Hợp đồng làm việc xác định thời hạn', 1, 60, 'Luật Viên chức (sđbs 2019), NĐ 115/2020/NĐ-CP', 1 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'HDLV_KXDTH', 'Hợp đồng làm việc không xác định thời hạn', 0, 0, NULL, 2 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'HDLD_XDTH', 'Hợp đồng lao động xác định thời hạn', 1, 30, 'Bộ luật Lao động 2019, Điều 20', 3 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'HDLD_KXDTH', 'Hợp đồng lao động không xác định thời hạn', 0, 0, NULL, 4 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'HD111', 'Hợp đồng theo NĐ 111/2022/NĐ-CP', 1, 30, NULL, 5 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'THUVIEC', 'Hợp đồng thử việc', 1, 7, 'Bộ luật Lao động 2019, Điều 25', 6 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'KHOAN', 'Hợp đồng khoán việc', 1, 15, NULL, 7 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'PHULUC', 'Phụ lục hợp đồng', 1, 30, NULL, 8 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'KHAC', 'Khác', 1, 30, NULL, 9 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
) WHERE NOT EXISTS (SELECT 1 FROM hrm_contract_types);
INSERT INTO hrm_leave_reasons (code, name, category, sort_order, active, created_at, updated_at)
SELECT * FROM (
  SELECT 'NGHIHUU', 'Nghỉ hưu', 'retire', 1 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'CHUYENCT', 'Chuyển công tác', 'transfer', 2 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'NGUYENVONG', 'Thôi việc theo nguyện vọng', 'voluntary', 3 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'DPCD', 'Đơn phương chấm dứt hợp đồng', 'voluntary', 4 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'HETHD', 'Hết hạn hợp đồng, không ký tiếp', 'involuntary', 5 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'TINHGIAN', 'Sắp xếp tổ chức bộ máy, tinh giản biên chế', 'involuntary', 6 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'KYLUAT', 'Buộc thôi việc (kỷ luật)', 'involuntary', 7 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'KDDNV', 'Không đáp ứng yêu cầu nhiệm vụ (hai năm liên tiếp không hoàn thành nhiệm vụ)', 'involuntary', 8 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'TUTRAN', 'Từ trần', 'other', 9 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'KHAC', 'Lý do khác', 'other', 10 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
) WHERE NOT EXISTS (SELECT 1 FROM hrm_leave_reasons);
INSERT INTO hrm_job_positions (code, name, group_kind, description, note, sort_order, active, created_at, updated_at)
SELECT * FROM (
  SELECT 'LD-GD', 'Giám đốc', 'leader', 'Lãnh đạo, điều hành chung; trực tiếp phụ trách Phòng HCTH, Phòng KH-TC', 'Mẫu ban đầu, cập nhật theo Đề án vị trí việc làm' AS n, 1 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'LD-PGD', 'Phó Giám đốc', 'leader', 'Giúp Giám đốc phụ trách, chỉ đạo lĩnh vực được phân công', 'Mẫu ban đầu, cập nhật theo Đề án vị trí việc làm' AS n, 2 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'LD-TP', 'Trưởng phòng', 'leader', 'Quản lý, điều hành phòng chuyên môn', 'Mẫu ban đầu, cập nhật theo Đề án vị trí việc làm' AS n, 3 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'LD-PP', 'Phó Trưởng phòng', 'leader', 'Giúp Trưởng phòng phụ trách lĩnh vực được phân công', 'Mẫu ban đầu, cập nhật theo Đề án vị trí việc làm' AS n, 4 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'CM-TCNS', 'Tổ chức nhân sự, thi đua khen thưởng', 'professional', 'Tổ chức cán bộ, hồ sơ nhân sự, chế độ chính sách, thi đua khen thưởng', 'Mẫu ban đầu, cập nhật theo Đề án vị trí việc làm' AS n, 5 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'CM-HCTH', 'Hành chính tổng hợp', 'professional', 'Tổng hợp, quản trị công sở, kiểm soát nội bộ', 'Mẫu ban đầu, cập nhật theo Đề án vị trí việc làm' AS n, 6 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'CM-VT', 'Văn thư', 'professional', 'Văn bản đến, đi; quản lý con dấu', 'Mẫu ban đầu, cập nhật theo Đề án vị trí việc làm' AS n, 7 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'CM-LT', 'Lưu trữ', 'professional', 'Nghiệp vụ lưu trữ, số hóa hồ sơ', 'Mẫu ban đầu, cập nhật theo Đề án vị trí việc làm' AS n, 8 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'CM-CNTT', 'Công nghệ thông tin', 'professional', 'Quản trị hệ thống, an toàn thông tin', 'Mẫu ban đầu, cập nhật theo Đề án vị trí việc làm' AS n, 9 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'CM-KT', 'Kế toán', 'professional', 'Kế toán, thu chi, quyết toán', 'Mẫu ban đầu, cập nhật theo Đề án vị trí việc làm' AS n, 10 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'CM-KHDT', 'Kế hoạch đầu tư, đấu thầu', 'professional', 'Kế hoạch vốn, lựa chọn nhà thầu, hợp đồng', 'Mẫu ban đầu, cập nhật theo Đề án vị trí việc làm' AS n, 11 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'CM-QLDA', 'Quản lý dự án, giám sát thi công', 'professional', 'Quản lý kỹ thuật, tiến độ, chất lượng công trình', 'Mẫu ban đầu, cập nhật theo Đề án vị trí việc làm' AS n, 12 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'CM-BT', 'Bồi thường, giải phóng mặt bằng', 'professional', 'Kiểm đếm, lập phương án bồi thường, hỗ trợ, tái định cư', 'Mẫu ban đầu, cập nhật theo Đề án vị trí việc làm' AS n, 13 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'CM-PC', 'Pháp chế, tiếp công dân', 'professional', 'Pháp chế, chính sách; tiếp công dân, giải quyết khiếu nại, tố cáo', 'Mẫu ban đầu, cập nhật theo Đề án vị trí việc làm' AS n, 14 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'HT-LX', 'Lái xe', 'support', 'Hỗ trợ, phục vụ', 'Mẫu ban đầu, cập nhật theo Đề án vị trí việc làm' AS n, 15 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'HT-BV', 'Bảo vệ', 'support', 'Hỗ trợ, phục vụ', 'Mẫu ban đầu, cập nhật theo Đề án vị trí việc làm' AS n, 16 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
  UNION ALL
  SELECT 'HT-PV', 'Phục vụ, tạp vụ', 'support', 'Hỗ trợ, phục vụ', 'Mẫu ban đầu, cập nhật theo Đề án vị trí việc làm' AS n, 17 AS so, 1 AS ac, datetime('now','localtime') AS c, datetime('now','localtime') AS u
) WHERE NOT EXISTS (SELECT 1 FROM hrm_job_positions);
