-- 0014_docs — schema phân hệ Văn bản – Văn thư (Chương III Nghị định 30/2020/NĐ-CP).
-- Giai đoạn chuyển tiếp: đọc/ghi ĐÚNG bảng Node hiện có (doc_incoming, doc_outgoing, doc_internal,
-- doc_archive_*, doc_history, doc_number_seq, …) — port nguyên văn từ server/modules/docs/index.js.
-- CREATE TABLE gộp SẴN các cột thêm sau (004_dot3 ở Node dùng ALTER TABLE) ngay trong CREATE TABLE
-- để migration CHỈ dùng `IF NOT EXISTS` (vô hại nếu app.db Node đã có đủ cột) — KHÔNG dùng ALTER TABLE
-- ADD COLUMN ở đây vì sẽ lỗi "duplicate column" khi áp lên app.db Node đã chạy migration 004_dot3.
-- KHÔNG sửa migration đã áp (sqlx checksum) — chỉ thêm số mới.

-- ===== Văn bản đến (sổ đến, trình/chỉ đạo, phân công xử lý) =====
CREATE TABLE IF NOT EXISTS doc_incoming (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  year INTEGER NOT NULL, number INTEGER NOT NULL,
  received_date TEXT NOT NULL, symbol TEXT, doc_date TEXT, issuer TEXT NOT NULL, type_code TEXT,
  summary TEXT NOT NULL, urgency TEXT NOT NULL DEFAULT 'normal', secrecy TEXT NOT NULL DEFAULT 'normal',
  pages INTEGER, channel TEXT, due_date TEXT, note TEXT,
  status TEXT NOT NULL DEFAULT 'registered',
  leader_id INTEGER, submitted_at TEXT, submitted_by INTEGER, submit_note TEXT,
  direction TEXT, directed_by INTEGER, directed_at TEXT, main_user_id INTEGER, main_dept_id INTEGER, task_id INTEGER,
  dept_note TEXT, dept_note_by INTEGER, dept_note_at TEXT, handler_note TEXT, handler_note_by INTEGER, handler_note_at TEXT,
  result TEXT, completed_at TEXT, completed_by INTEGER, reply_outgoing_id INTEGER, archived_note TEXT,
  search_text TEXT,
  effective_date TEXT, expiry_date TEXT, validity_note TEXT, custom_json TEXT,
  secret_until TEXT, secret_marks TEXT, import_batch TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT,
  UNIQUE (year, number));
CREATE INDEX IF NOT EXISTS idx_doc_in_status ON doc_incoming(status);
CREATE INDEX IF NOT EXISTS idx_doc_in_received ON doc_incoming(received_date);
CREATE INDEX IF NOT EXISTS idx_doc_in_leader ON doc_incoming(leader_id);
CREATE INDEX IF NOT EXISTS idx_doc_in_expiry ON doc_incoming(expiry_date);

CREATE TABLE IF NOT EXISTS doc_incoming_assignees (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id INTEGER NOT NULL REFERENCES doc_incoming(id),
  user_id INTEGER, dept_id INTEGER, role TEXT NOT NULL, note TEXT, assigned_by INTEGER, assigned_at TEXT, read_at TEXT);
CREATE INDEX IF NOT EXISTS idx_doc_in_asg_doc ON doc_incoming_assignees(doc_id);
CREATE INDEX IF NOT EXISTS idx_doc_in_asg_user ON doc_incoming_assignees(user_id);

CREATE TABLE IF NOT EXISTS doc_incoming_viewers (
  doc_id INTEGER NOT NULL REFERENCES doc_incoming(id), user_id INTEGER NOT NULL, PRIMARY KEY (doc_id, user_id));

-- ===== Văn bản đi (dự thảo → ký nháy → ký → cấp số → phát hành) =====
CREATE TABLE IF NOT EXISTS doc_outgoing (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type_code TEXT NOT NULL, summary TEXT NOT NULL, dept_id INTEGER, drafter_id INTEGER, reviewer_id INTEGER, signer_id INTEGER,
  sign_mode TEXT NOT NULL DEFAULT 'gd', recipients TEXT, copies INTEGER,
  urgency TEXT NOT NULL DEFAULT 'normal', secrecy TEXT NOT NULL DEFAULT 'normal', reply_to_incoming_id INTEGER, note TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  submitted_at TEXT, reviewed_at TEXT, review_note TEXT, signed_at TEXT, sign_note TEXT,
  returned_at TEXT, returned_by INTEGER, returned_step TEXT, return_reason TEXT,
  year INTEGER, series TEXT, number INTEGER, symbol TEXT, issued_date TEXT, numbered_by INTEGER, numbered_at TEXT,
  issued_at TEXT, issued_by INTEGER,
  search_text TEXT,
  effective_date TEXT, expiry_date TEXT, validity_note TEXT, custom_json TEXT,
  secret_until TEXT, secret_marks TEXT, reservation_id INTEGER, import_batch TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_out_number ON doc_outgoing(year, series, number) WHERE number IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_out_symbol ON doc_outgoing(year, symbol) WHERE symbol IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_doc_out_status ON doc_outgoing(status);
CREATE INDEX IF NOT EXISTS idx_doc_out_reply ON doc_outgoing(reply_to_incoming_id);
CREATE INDEX IF NOT EXISTS idx_doc_out_expiry ON doc_outgoing(expiry_date);

CREATE TABLE IF NOT EXISTS doc_outgoing_recipients (
  doc_id INTEGER NOT NULL REFERENCES doc_outgoing(id), user_id INTEGER, dept_id INTEGER);
CREATE INDEX IF NOT EXISTS idx_doc_out_rec ON doc_outgoing_recipients(doc_id);

CREATE TABLE IF NOT EXISTS doc_number_seq (
  year INTEGER NOT NULL, series TEXT NOT NULL, last_number INTEGER NOT NULL DEFAULT 0, updated_at TEXT, PRIMARY KEY (year, series));

CREATE TABLE IF NOT EXISTS doc_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_kind TEXT NOT NULL, doc_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_doc_hist ON doc_history(doc_kind, doc_id);

-- ===== Văn bản nội bộ (sổ riêng, cấp số theo sổ) =====
CREATE TABLE IF NOT EXISTS doc_internal_books (
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, name TEXT NOT NULL, type_codes TEXT, abbr TEXT, suffix TEXT,
  dept_in_symbol INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_int_book_code ON doc_internal_books(code) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS doc_internal (
  id INTEGER PRIMARY KEY AUTOINCREMENT, book_id INTEGER NOT NULL, type_code TEXT NOT NULL, summary TEXT NOT NULL, content TEXT,
  dept_id INTEGER, drafter_id INTEGER, signer_id INTEGER, urgency TEXT NOT NULL DEFAULT 'normal',
  require_confirm INTEGER NOT NULL DEFAULT 1, read_deadline TEXT, effective_date TEXT,
  status TEXT NOT NULL DEFAULT 'draft', submitted_at TEXT, returned_at TEXT, returned_by INTEGER, return_reason TEXT,
  year INTEGER, number INTEGER, symbol TEXT, issued_date TEXT, issued_at TEXT, issued_by INTEGER,
  version INTEGER NOT NULL DEFAULT 1, note TEXT, search_text TEXT,
  expiry_date TEXT, validity_note TEXT, custom_json TEXT, reservation_id INTEGER,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_int_number ON doc_internal(book_id, year, number) WHERE number IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_int_symbol ON doc_internal(year, symbol) WHERE symbol IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_doc_int_status ON doc_internal(status);

CREATE TABLE IF NOT EXISTS doc_internal_seq (
  book_id INTEGER NOT NULL, year INTEGER NOT NULL, last_number INTEGER NOT NULL DEFAULT 0, updated_at TEXT, PRIMARY KEY (book_id, year));

CREATE TABLE IF NOT EXISTS doc_internal_recipients (doc_id INTEGER NOT NULL, user_id INTEGER, dept_id INTEGER);
CREATE INDEX IF NOT EXISTS idx_doc_int_rec ON doc_internal_recipients(doc_id);

CREATE TABLE IF NOT EXISTS doc_internal_reads (
  doc_id INTEGER NOT NULL, user_id INTEGER NOT NULL, added_at TEXT, read_at TEXT, confirmed_at TEXT, reminded_at TEXT,
  remind_count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (doc_id, user_id));
CREATE INDEX IF NOT EXISTS idx_doc_int_reads_user ON doc_internal_reads(user_id);

-- ===== Lịch sử sửa đổi sau ban hành =====
CREATE TABLE IF NOT EXISTS doc_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_kind TEXT NOT NULL, doc_id INTEGER NOT NULL, version INTEGER NOT NULL,
  snapshot TEXT NOT NULL, changes TEXT, reason TEXT NOT NULL, created_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_doc_versions ON doc_versions(doc_kind, doc_id);

-- ===== Kho lưu trữ hồ sơ (Chương IV NĐ 30) =====
CREATE TABLE IF NOT EXISTS doc_archive_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL, title TEXT NOT NULL, year INTEGER NOT NULL, dept_id INTEGER, owner_id INTEGER,
  retention_permanent INTEGER NOT NULL DEFAULT 0, retention_years INTEGER,
  storage TEXT, shelf TEXT, box TEXT, status TEXT NOT NULL DEFAULT 'open', start_date TEXT, end_date TEXT, sheets INTEGER, note TEXT,
  closed_at TEXT, closed_by INTEGER, submitted_at TEXT, submitted_by INTEGER, search_text TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_arch_code ON doc_archive_files(year, code) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_doc_arch_year ON doc_archive_files(year, status);

CREATE TABLE IF NOT EXISTS doc_archive_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, file_id INTEGER NOT NULL, doc_kind TEXT NOT NULL, doc_id INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0, pages INTEGER, note TEXT,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_arch_item_doc ON doc_archive_items(doc_kind, doc_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_doc_arch_item_file ON doc_archive_items(file_id);

CREATE TABLE IF NOT EXISTS doc_archive_loans (
  id INTEGER PRIMARY KEY AUTOINCREMENT, file_id INTEGER NOT NULL, borrower_id INTEGER NOT NULL, purpose TEXT,
  borrowed_at TEXT NOT NULL, due_date TEXT NOT NULL, returned_at TEXT, received_by INTEGER, return_note TEXT,
  status TEXT NOT NULL DEFAULT 'borrowed', lent_by INTEGER, reminded_on TEXT, overdue_notified INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_doc_arch_loans ON doc_archive_loans(file_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_arch_loan_active ON doc_archive_loans(file_id) WHERE status = 'borrowed' AND deleted_at IS NULL;

-- ===== Hiệu lực & liên kết văn bản, nhãn, trường tùy chỉnh, giữ số, danh bạ & gửi, mẫu in =====
CREATE TABLE IF NOT EXISTS doc_relations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, from_kind TEXT NOT NULL, from_id INTEGER NOT NULL, to_kind TEXT NOT NULL, to_id INTEGER NOT NULL,
  rel_type TEXT NOT NULL, note TEXT, effective_date TEXT, prev_expiry TEXT, applied_expiry TEXT,
  created_by INTEGER, created_at TEXT, deleted_at TEXT, deleted_by INTEGER);
CREATE INDEX IF NOT EXISTS idx_doc_rel_from ON doc_relations(from_kind, from_id);
CREATE INDEX IF NOT EXISTS idx_doc_rel_to ON doc_relations(to_kind, to_id);

CREATE TABLE IF NOT EXISTS doc_tags (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, color TEXT, sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_tags_name ON doc_tags(name) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS doc_tag_links (tag_id INTEGER NOT NULL, doc_kind TEXT NOT NULL, doc_id INTEGER NOT NULL, PRIMARY KEY (tag_id, doc_kind, doc_id));
CREATE INDEX IF NOT EXISTS idx_doc_tag_links_doc ON doc_tag_links(doc_kind, doc_id);

CREATE TABLE IF NOT EXISTS doc_custom_fields (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, type_code TEXT, code TEXT NOT NULL, label TEXT NOT NULL,
  field_type TEXT NOT NULL DEFAULT 'text', options TEXT, required INTEGER NOT NULL DEFAULT 0, help TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_cf_code ON doc_custom_fields(kind, code) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS doc_number_reservations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, book_id INTEGER, series TEXT, year INTEGER,
  type_code TEXT NOT NULL, dept_id INTEGER, secrecy TEXT NOT NULL DEFAULT 'normal', summary TEXT NOT NULL, expected_date TEXT, note TEXT,
  status TEXT NOT NULL DEFAULT 'pending', number INTEGER, symbol TEXT,
  requested_by INTEGER NOT NULL, requested_at TEXT, decided_by INTEGER, decided_at TEXT, decision_note TEXT,
  used_kind TEXT, used_id INTEGER, used_at TEXT, source_module TEXT, source_type TEXT, source_id INTEGER,
  created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_doc_res_status ON doc_number_reservations(status, kind);
CREATE INDEX IF NOT EXISTS idx_doc_res_req ON doc_number_reservations(requested_by);
CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_res_out_no ON doc_number_reservations(year, series, number)
  WHERE kind = 'out' AND number IS NOT NULL AND status IN ('approved','used') AND deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_res_int_no ON doc_number_reservations(book_id, year, number)
  WHERE kind = 'internal' AND number IS NOT NULL AND status IN ('approved','used') AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS doc_contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT, address TEXT, phone TEXT, group_name TEXT, note TEXT,
  active INTEGER NOT NULL DEFAULT 1, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);

CREATE TABLE IF NOT EXISTS doc_sends (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_kind TEXT NOT NULL, doc_id INTEGER NOT NULL, contact_id INTEGER, name TEXT, email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, mail_id INTEGER, message TEXT, status TEXT NOT NULL DEFAULT 'queued',
  sent_by INTEGER, sent_at TEXT, download_count INTEGER NOT NULL DEFAULT 0, first_download_at TEXT, last_download_at TEXT, last_ip TEXT,
  revoked_at TEXT, revoked_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_doc_sends_doc ON doc_sends(doc_kind, doc_id);

CREATE TABLE IF NOT EXISTS doc_send_hits (id INTEGER PRIMARY KEY AUTOINCREMENT, send_id INTEGER NOT NULL, at TEXT, ip TEXT, user_agent TEXT, ok INTEGER NOT NULL DEFAULT 1);
CREATE INDEX IF NOT EXISTS idx_doc_send_hits ON doc_send_hits(send_id);

CREATE TABLE IF NOT EXISTS doc_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tpl TEXT NOT NULL, name TEXT, file_id INTEGER NOT NULL, placeholders TEXT,
  created_by INTEGER, created_at TEXT, deleted_at TEXT);
CREATE INDEX IF NOT EXISTS idx_doc_templates ON doc_templates(tpl);

-- ===== Dữ liệu mặc định (idempotent — chỉ chèn nếu chưa có) =====
INSERT INTO doc_internal_books (code, name, type_codes, abbr, suffix, dept_in_symbol, sort_order, active, created_at, updated_at)
  SELECT 'QDNB', 'Sổ quyết định nội bộ', '["QD"]', NULL, 'NB', 1, 1, 1, datetime('now','localtime'), datetime('now','localtime')
  WHERE NOT EXISTS (SELECT 1 FROM doc_internal_books WHERE code = 'QDNB');
INSERT INTO doc_internal_books (code, name, type_codes, abbr, suffix, dept_in_symbol, sort_order, active, created_at, updated_at)
  SELECT 'TBNB', 'Sổ thông báo nội bộ', '["TB","TBKL"]', 'TB', 'NB', 1, 2, 1, datetime('now','localtime'), datetime('now','localtime')
  WHERE NOT EXISTS (SELECT 1 FROM doc_internal_books WHERE code = 'TBNB');
INSERT INTO doc_internal_books (code, name, type_codes, abbr, suffix, dept_in_symbol, sort_order, active, created_at, updated_at)
  SELECT 'KHNB', 'Sổ kế hoạch nội bộ', '["KH","CTR","PA"]', NULL, 'NB', 1, 3, 1, datetime('now','localtime'), datetime('now','localtime')
  WHERE NOT EXISTS (SELECT 1 FROM doc_internal_books WHERE code = 'KHNB');
INSERT INTO doc_internal_books (code, name, type_codes, abbr, suffix, dept_in_symbol, sort_order, active, created_at, updated_at)
  SELECT 'BCNB', 'Sổ báo cáo nội bộ', '["BC"]', NULL, 'NB', 1, 4, 1, datetime('now','localtime'), datetime('now','localtime')
  WHERE NOT EXISTS (SELECT 1 FROM doc_internal_books WHERE code = 'BCNB');
INSERT INTO doc_internal_books (code, name, type_codes, abbr, suffix, dept_in_symbol, sort_order, active, created_at, updated_at)
  SELECT 'KHAC', 'Sổ văn bản nội bộ khác', '[]', NULL, 'NB', 1, 9, 1, datetime('now','localtime'), datetime('now','localtime')
  WHERE NOT EXISTS (SELECT 1 FROM doc_internal_books WHERE code = 'KHAC');

INSERT INTO doc_tags (name, color, sort_order, created_at, updated_at) SELECT 'Dự án đầu tư', 'blue', 1, datetime('now','localtime'), datetime('now','localtime') WHERE NOT EXISTS (SELECT 1 FROM doc_tags WHERE name = 'Dự án đầu tư');
INSERT INTO doc_tags (name, color, sort_order, created_at, updated_at) SELECT 'Bồi thường, giải phóng mặt bằng', 'orange', 2, datetime('now','localtime'), datetime('now','localtime') WHERE NOT EXISTS (SELECT 1 FROM doc_tags WHERE name = 'Bồi thường, giải phóng mặt bằng');
INSERT INTO doc_tags (name, color, sort_order, created_at, updated_at) SELECT 'Tài chính, kế hoạch', 'green', 3, datetime('now','localtime'), datetime('now','localtime') WHERE NOT EXISTS (SELECT 1 FROM doc_tags WHERE name = 'Tài chính, kế hoạch');
INSERT INTO doc_tags (name, color, sort_order, created_at, updated_at) SELECT 'Tổ chức, cán bộ', 'violet', 4, datetime('now','localtime'), datetime('now','localtime') WHERE NOT EXISTS (SELECT 1 FROM doc_tags WHERE name = 'Tổ chức, cán bộ');
INSERT INTO doc_tags (name, color, sort_order, created_at, updated_at) SELECT 'Cần báo cáo định kỳ', 'red', 5, datetime('now','localtime'), datetime('now','localtime') WHERE NOT EXISTS (SELECT 1 FROM doc_tags WHERE name = 'Cần báo cáo định kỳ');
