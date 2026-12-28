-- Gói 3 (nhân sự): lộ trình học bắt buộc, gắn khóa học vào đầu mục hội nhập, đánh giá khóa học.

-- Khóa bắt buộc tự ghi danh khi một người hoàn tất hội nhập. job_position_id NULL = mọi người mới.
CREATE TABLE IF NOT EXISTS tr_paths (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_position_id INTEGER,
  course_id INTEGER NOT NULL,
  created_by INTEGER, created_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tr_paths ON tr_paths(COALESCE(job_position_id, 0), course_id);

ALTER TABLE ob_template_items ADD COLUMN course_id INTEGER;
ALTER TABLE ob_items ADD COLUMN course_id INTEGER;

CREATE TABLE IF NOT EXISTS tr_reviews (
  course_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  rating INTEGER NOT NULL,
  comment TEXT,
  created_at TEXT, updated_at TEXT,
  PRIMARY KEY (course_id, user_id));

-- Khóa vòng chấm và chấm ẩn danh theo mã ứng viên.
ALTER TABLE rc_rounds ADD COLUMN locked_at TEXT;
ALTER TABLE rc_rounds ADD COLUMN locked_by INTEGER;
ALTER TABLE rc_campaigns ADD COLUMN anonymous_scoring INTEGER NOT NULL DEFAULT 0;

-- Duyệt quyết định nhân sự trước khi áp dụng.
ALTER TABLE hrm_decisions ADD COLUMN approver_id INTEGER;
ALTER TABLE hrm_decisions ADD COLUMN submitted_at TEXT;
ALTER TABLE hrm_decisions ADD COLUMN submitted_by INTEGER;
ALTER TABLE hrm_decisions ADD COLUMN approval_due TEXT;
ALTER TABLE hrm_decisions ADD COLUMN approved_at TEXT;
ALTER TABLE hrm_decisions ADD COLUMN approval_note TEXT;
ALTER TABLE hrm_decisions ADD COLUMN approval_reminded_at TEXT;

-- Vi phạm nội quy lao động.
CREATE TABLE IF NOT EXISTS hrm_violation_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_name TEXT NOT NULL, name TEXT NOT NULL, description TEXT,
  created_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS hrm_violations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL, rule_id INTEGER NOT NULL,
  occurred_on TEXT NOT NULL, record_no TEXT, description TEXT, handling TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);

-- Đổi email nhân sự xác nhận hai bước (mã gửi tới địa chỉ mới).
CREATE TABLE IF NOT EXISTS hrm_email_changes (
  user_id INTEGER PRIMARY KEY,
  new_email TEXT NOT NULL, code_hash TEXT NOT NULL, expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0, requested_by INTEGER, created_at TEXT);
