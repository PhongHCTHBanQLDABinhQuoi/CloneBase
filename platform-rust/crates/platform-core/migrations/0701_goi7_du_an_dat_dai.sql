-- Gói 7 (dự án đầu tư, bồi thường GPMB, tài sản): bảng chỉ có ở cổng Rust.
-- Chống nhắc trùng hạn hồ sơ bồi thường: mỗi (hồ sơ, loại, mức, ngày hạn, người nhận) một lần.
CREATE TABLE IF NOT EXISTS gpmb_reminders (
  case_id INTEGER NOT NULL, kind TEXT NOT NULL, level TEXT NOT NULL, due_date TEXT NOT NULL,
  user_id INTEGER NOT NULL, sent_at TEXT,
  PRIMARY KEY (case_id, kind, level, due_date, user_id));
-- Phiếu đề xuất đã duyệt làm căn cứ cho một lần giải ngân (bảng riêng để không đổi bảng dùng chung với Node).
CREATE TABLE IF NOT EXISTS ipm_disbursement_requests (
  disbursement_id INTEGER PRIMARY KEY, request_id INTEGER NOT NULL, created_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_ipm_disb_req ON ipm_disbursement_requests(request_id);
