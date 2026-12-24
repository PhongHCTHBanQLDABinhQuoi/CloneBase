'use strict';
/**
 * Module VĂN BẢN – VĂN THƯ (Chương III Nghị định 30/2020/NĐ-CP):
 *  - Văn bản đến: vào sổ theo năm (số đến tự tăng), trình lãnh đạo, bút phê – phân công chủ trì/phối hợp/hạn
 *    → tự tạo công việc (module Công việc), theo dõi tiến độ, hoàn thành xử lý, chuyển để biết, lưu; văn bản mật.
 *  - Văn bản đi: dự thảo → ký nháy → ký (Giám đốc / KT. / TL.) → văn thư cấp số (giao dịch CSDL, không trùng) & phát hành.
 *  - Sổ đăng ký văn bản đến/đi, Phiếu giải quyết, Sổ theo dõi giải quyết (Phụ lục IV), tra cứu, thống kê, cảnh báo hạn.
 *  - Văn bản nội bộ (routes-internal.js): sổ riêng, cấp số theo sổ, nơi nhận phòng/cá nhân, xác nhận đã đọc, nhắc đọc.
 *  - Kho lưu trữ hồ sơ (routes-archive.js, Chương IV NĐ 30): lập hồ sơ, mục lục văn bản, đóng, nộp lưu, mượn – trả.
 *  - Sửa văn bản sau ban hành: bắt buộc lý do, lưu phiên bản cũ (doc_versions).
 *  - Đợt 3 (service-ext.js, routes-ext/numbers/send/print/import.js): văn bản mật chỉ xem + dấu chìm; hiệu lực, liên kết
 *    thay thế / sửa đổi, bổ sung / bãi bỏ; giữ số – duyệt cấp số (ctx.docsService.reserveNumber); gửi văn bản đi qua thư
 *    điện tử bằng liên kết tải có thời hạn; mẫu in .docx; nhập từ Excel; nhãn, trường tùy chỉnh, tìm kiếm nâng cao;
 *    sự kiện docs.incoming.created, docs.outgoing.issued; bàn giao (handover).
 */
const C = require('./constants');
const { makeService } = require('./service');
const { buildIncomingRoutes, fmtD } = require('./routes-incoming');
const { buildOutgoingRoutes } = require('./routes-outgoing');
const { buildReportRoutes } = require('./routes-reports');
const { buildInternalRoutes } = require('./routes-internal');
const { buildArchiveRoutes } = require('./routes-archive');
const { extendService } = require('./service-ext');
const { buildExtRoutes } = require('./routes-ext');
const { buildNumberRoutes } = require('./routes-numbers');
const { buildSendRoutes, buildPublicSendRoutes } = require('./routes-send');
const { buildPrintRoutes } = require('./routes-print');
const { buildImportRoutes } = require('./routes-import');
const { now, today, unaccent } = require('../../core/http');

const P = C.PERM;

module.exports = {
  id: 'docs',
  name: 'Văn bản – Văn thư',
  icon: 'file-text',
  order: 15,
  nav: [{ path: '/docs', label: 'Văn bản', icon: 'file-text', order: 15 }],
  permissions: [
    { code: P.inManage, name: 'Vào sổ, trình, chuyển văn bản đến (văn thư)' },
    { code: P.outIssue, name: 'Cấp số, phát hành văn bản đi (văn thư)' },
    { code: P.direct, name: 'Cho ý kiến chỉ đạo, phân công xử lý văn bản đến (lãnh đạo)' },
    { code: P.viewAll, name: 'Xem toàn bộ văn bản đến/đi (trừ văn bản mật)' },
    { code: P.intIssue, name: 'Cấp số, ban hành văn bản nội bộ; quản lý sổ văn bản nội bộ (văn thư)' },
    { code: P.archive, name: 'Quản lý kho lưu trữ hồ sơ: đóng, nhận nộp lưu, cho mượn – nhận trả hồ sơ' },
    { code: P.secretOriginal, name: 'Tải bản gốc (không dấu chìm) tệp văn bản mật — có ghi nhật ký' },
  ],
  roleDefaults: {
    director: [P.direct, P.viewAll],
    clerk: [P.inManage, P.outIssue, P.viewAll, P.intIssue, P.archive, P.secretOriginal],
    manager: [], hr: [], staff: [],
  },
  CONST: C,

  migrations: [{
    id: '001_init',
    sql: `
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
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT,
  UNIQUE (year, number));
CREATE INDEX IF NOT EXISTS idx_doc_in_status ON doc_incoming(status);
CREATE INDEX IF NOT EXISTS idx_doc_in_received ON doc_incoming(received_date);
CREATE INDEX IF NOT EXISTS idx_doc_in_leader ON doc_incoming(leader_id);
CREATE TABLE IF NOT EXISTS doc_incoming_assignees (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id INTEGER NOT NULL REFERENCES doc_incoming(id),
  user_id INTEGER, dept_id INTEGER, role TEXT NOT NULL, note TEXT, assigned_by INTEGER, assigned_at TEXT, read_at TEXT);
CREATE INDEX IF NOT EXISTS idx_doc_in_asg_doc ON doc_incoming_assignees(doc_id);
CREATE INDEX IF NOT EXISTS idx_doc_in_asg_user ON doc_incoming_assignees(user_id);
CREATE TABLE IF NOT EXISTS doc_incoming_viewers (
  doc_id INTEGER NOT NULL REFERENCES doc_incoming(id), user_id INTEGER NOT NULL, PRIMARY KEY (doc_id, user_id));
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
  created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_out_number ON doc_outgoing(year, series, number) WHERE number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_doc_out_status ON doc_outgoing(status);
CREATE INDEX IF NOT EXISTS idx_doc_out_reply ON doc_outgoing(reply_to_incoming_id);
CREATE TABLE IF NOT EXISTS doc_outgoing_recipients (
  doc_id INTEGER NOT NULL REFERENCES doc_outgoing(id), user_id INTEGER, dept_id INTEGER);
CREATE INDEX IF NOT EXISTS idx_doc_out_rec ON doc_outgoing_recipients(doc_id);
CREATE TABLE IF NOT EXISTS doc_number_seq (
  year INTEGER NOT NULL, series TEXT NOT NULL, last_number INTEGER NOT NULL DEFAULT 0, updated_at TEXT, PRIMARY KEY (year, series));
CREATE TABLE IF NOT EXISTS doc_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_kind TEXT NOT NULL, doc_id INTEGER NOT NULL, user_id INTEGER, action TEXT, text TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_doc_hist ON doc_history(doc_kind, doc_id);
`,
  }, {
    // Số và ký hiệu văn bản đi là duy nhất trong năm (khoản 1 Điều 15 NĐ 30/2020/NĐ-CP)
    id: '002_symbol_unique',
    sql: 'CREATE UNIQUE INDEX IF NOT EXISTS idx_doc_out_symbol ON doc_outgoing(year, symbol) WHERE symbol IS NOT NULL;',
  }, {
    // Văn bản nội bộ (sổ riêng, cấp số theo sổ), kho lưu trữ hồ sơ, lịch sử sửa đổi sau ban hành
    id: '003_internal_archive',
    sql: `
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
CREATE TABLE IF NOT EXISTS doc_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_kind TEXT NOT NULL, doc_id INTEGER NOT NULL, version INTEGER NOT NULL,
  snapshot TEXT NOT NULL, changes TEXT, reason TEXT NOT NULL, created_by INTEGER, created_at TEXT);
CREATE INDEX IF NOT EXISTS idx_doc_versions ON doc_versions(doc_kind, doc_id);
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
`,
  }, {
    // Đợt 3: hiệu lực & liên kết văn bản, nhãn, trường tùy chỉnh, giữ số – duyệt cấp số, danh bạ & gửi thư điện tử,
    // mẫu in .docx, nhập từ Excel, độ mật (thời hạn bảo vệ, chỉ dẫn phạm vi lưu hành)
    id: '004_dot3',
    sql: `
ALTER TABLE doc_incoming ADD COLUMN effective_date TEXT;
ALTER TABLE doc_incoming ADD COLUMN expiry_date TEXT;
ALTER TABLE doc_incoming ADD COLUMN validity_note TEXT;
ALTER TABLE doc_incoming ADD COLUMN custom_json TEXT;
ALTER TABLE doc_incoming ADD COLUMN secret_until TEXT;
ALTER TABLE doc_incoming ADD COLUMN secret_marks TEXT;
ALTER TABLE doc_incoming ADD COLUMN import_batch TEXT;
ALTER TABLE doc_outgoing ADD COLUMN effective_date TEXT;
ALTER TABLE doc_outgoing ADD COLUMN expiry_date TEXT;
ALTER TABLE doc_outgoing ADD COLUMN validity_note TEXT;
ALTER TABLE doc_outgoing ADD COLUMN custom_json TEXT;
ALTER TABLE doc_outgoing ADD COLUMN secret_until TEXT;
ALTER TABLE doc_outgoing ADD COLUMN secret_marks TEXT;
ALTER TABLE doc_outgoing ADD COLUMN reservation_id INTEGER;
ALTER TABLE doc_outgoing ADD COLUMN import_batch TEXT;
ALTER TABLE doc_internal ADD COLUMN expiry_date TEXT;
ALTER TABLE doc_internal ADD COLUMN validity_note TEXT;
ALTER TABLE doc_internal ADD COLUMN custom_json TEXT;
ALTER TABLE doc_internal ADD COLUMN reservation_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_doc_in_expiry ON doc_incoming(expiry_date);
CREATE INDEX IF NOT EXISTS idx_doc_out_expiry ON doc_outgoing(expiry_date);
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
INSERT INTO doc_tags (name, color, sort_order, created_at, updated_at) SELECT 'Dự án đầu tư', 'blue', 1, datetime('now','localtime'), datetime('now','localtime') WHERE NOT EXISTS (SELECT 1 FROM doc_tags WHERE name = 'Dự án đầu tư');
INSERT INTO doc_tags (name, color, sort_order, created_at, updated_at) SELECT 'Bồi thường, giải phóng mặt bằng', 'orange', 2, datetime('now','localtime'), datetime('now','localtime') WHERE NOT EXISTS (SELECT 1 FROM doc_tags WHERE name = 'Bồi thường, giải phóng mặt bằng');
INSERT INTO doc_tags (name, color, sort_order, created_at, updated_at) SELECT 'Tài chính, kế hoạch', 'green', 3, datetime('now','localtime'), datetime('now','localtime') WHERE NOT EXISTS (SELECT 1 FROM doc_tags WHERE name = 'Tài chính, kế hoạch');
INSERT INTO doc_tags (name, color, sort_order, created_at, updated_at) SELECT 'Tổ chức, cán bộ', 'violet', 4, datetime('now','localtime'), datetime('now','localtime') WHERE NOT EXISTS (SELECT 1 FROM doc_tags WHERE name = 'Tổ chức, cán bộ');
INSERT INTO doc_tags (name, color, sort_order, created_at, updated_at) SELECT 'Cần báo cáo định kỳ', 'red', 5, datetime('now','localtime'), datetime('now','localtime') WHERE NOT EXISTS (SELECT 1 FROM doc_tags WHERE name = 'Cần báo cáo định kỳ');
`,
  }],

  seed(ctx) {
    const { settings } = ctx;
    if (settings.get('docs.org_code', null) === null) settings.set('docs.org_code', 'BQLDA');
    if (settings.get('docs.tl_dept_code', null) === null) settings.set('docs.tl_dept_code', 'HCTH');
    if (settings.get('docs.due_days', null) === null) settings.set('docs.due_days', 7);
  },

  init(ctx) {
    const { db, entities, scheduler, notify, calendar, rbac } = ctx;
    const svc = extendService(ctx, makeService(ctx));
    ctx.docsService = svc;
    // Tệp đang là tệp nguồn của hồ sơ ký điện tử chờ ký: KHÔNG ai xóa được, kể cả quản trị (core/files.js kiểm isFileLocked trước mọi quyền).
    const signLocked = (f) => svc.fileSigningLocked(f);
    entities.register('doc_incoming', {
      canView: (user, id) => svc.canViewIn(user, svc.getIn(id)),
      canAttach: (user, id) => { const d = svc.getIn(id); return !!d && !svc.isSecret(d) && svc.canViewIn(user, d) && (svc.canManageIn(user) || d.created_by === user.id); },
      isFileLocked: signLocked,
      canDeleteFile: (user, id) => svc.canManageIn(user) && !!svc.getIn(id),
      title: (id) => { const d = svc.getIn(id); return d ? svc.inTitle(d) : 'Văn bản đến'; },
      link: (id) => `/docs/incoming/${id}`,
      watchers: (id) => svc.inWatchers(id),
    });
    entities.register('doc_outgoing', {
      canView: (user, id) => svc.canViewOut(user, svc.getOut(id)),
      canAttach: (user, id) => {
        const d = svc.getOut(id);
        if (!d || svc.isSecret(d) || !svc.canViewOut(user, d)) return false;
        return (svc.isDrafter(user, d) && ['draft', 'returned'].includes(d.status)) || d.reviewer_id === user.id || d.signer_id === user.id;
      },
      isFileLocked: signLocked,
      canDeleteFile: (user, id, f) => { const d = svc.getOut(id); return !!d && svc.isDrafter(user, d) && ['draft', 'returned'].includes(d.status) && !!f; },
      title: (id) => { const d = svc.getOut(id); return d ? svc.outTitle(d) : 'Văn bản đi'; },
      link: (id) => `/docs/outgoing/${id}`,
      watchers: (id) => svc.outWatchers(id),
    });
    entities.register('doc_outgoing_signed', {
      canView: (user, id) => svc.canViewOut(user, svc.getOut(id)),
      canComment: () => false,
      canAttach: (user, id) => {
        const d = svc.getOut(id);
        if (!d || svc.isSecret(d) || !svc.canViewOut(user, d)) return false;
        return (['signing', 'signed'].includes(d.status) && d.signer_id === user.id) || (['signed', 'issued'].includes(d.status) && rbac.can(user, P.outIssue));
      },
      isFileLocked: signLocked,
      canDeleteFile: (user, id) => { const d = svc.getOut(id); return !!d && d.status !== 'issued' && rbac.can(user, P.outIssue); },
      title: (id) => { const d = svc.getOut(id); return d ? `Bản đã ký – ${svc.outTitle(d)}` : 'Văn bản đi'; },
      link: (id) => `/docs/outgoing/${id}`,
    });
    entities.register('doc_internal', {
      canView: (user, id) => svc.canViewInt(user, svc.getInt(id)),
      canAttach: (user, id) => {
        const d = svc.getInt(id);
        if (!d || !svc.canViewInt(user, d)) return false;
        return (svc.isIntDrafter(user, d) && ['draft', 'returned'].includes(d.status)) || (svc.canIssueInt(user) && d.status !== 'draft');
      },
      canDeleteFile: (user, id) => {
        const d = svc.getInt(id);
        return !!d && d.status !== 'issued' && (svc.isIntDrafter(user, d) || svc.canIssueInt(user));
      },
      title: (id) => { const d = svc.getInt(id); return d ? svc.intTitle(d) : 'Văn bản nội bộ'; },
      link: (id) => `/docs/internal/${id}`,
      watchers: (id) => svc.intWatchers(id),
    });
    entities.register('doc_archive_file', {
      canView: (user, id) => svc.canViewFile(user, svc.getFile(id)),
      canAttach: (user, id) => svc.canEditFile(user, svc.getFile(id)),
      canDeleteFile: (user, id) => svc.canEditFile(user, svc.getFile(id)),
      title: (id) => { const f = svc.getFile(id); return f ? `Hồ sơ ${f.code}: ${f.title}` : 'Hồ sơ lưu trữ'; },
      link: (id) => `/docs/archive/${id}`,
      watchers: (id) => { const f = svc.getFile(id); return f ? svc.uniq([f.owner_id, f.created_by]) : []; },
    });
    // Tệp của văn bản mật: không ai tải bản gốc qua /api/files (kể cả quản trị) — xem/tải qua /api/docs/secure (dấu chìm)
    entities.register('doc_incoming_mat', {
      canView: () => false, canComment: () => false,
      canAttach: (user, id) => { const d = svc.getIn(id); return !!d && svc.isSecret(d) && svc.canViewIn(user, d) && (svc.canManageIn(user) || d.created_by === user.id); },
      isFileLocked: signLocked,
      canDeleteFile: (user, id) => svc.canManageIn(user) && !!svc.getIn(id),
      title: (id) => { const d = svc.getIn(id); return d ? svc.inTitle(d) : 'Văn bản đến'; },
      link: (id) => `/docs/incoming/${id}`,
    });
    entities.register('doc_outgoing_mat', {
      canView: () => false, canComment: () => false,
      canAttach: (user, id) => {
        const d = svc.getOut(id);
        if (!d || !svc.isSecret(d) || !svc.canViewOut(user, d)) return false;
        return (svc.isDrafter(user, d) && ['draft', 'returned'].includes(d.status)) || d.reviewer_id === user.id || d.signer_id === user.id;
      },
      isFileLocked: signLocked,
      canDeleteFile: (user, id, f) => { const d = svc.getOut(id); return !!d && svc.isDrafter(user, d) && ['draft', 'returned'].includes(d.status) && !!f; },
      title: (id) => { const d = svc.getOut(id); return d ? svc.outTitle(d) : 'Văn bản đi'; },
      link: (id) => `/docs/outgoing/${id}`,
    });
    entities.register('doc_outgoing_signed_mat', {
      canView: () => false, canComment: () => false,
      canAttach: (user, id) => {
        const d = svc.getOut(id);
        if (!d || !svc.isSecret(d) || !svc.canViewOut(user, d)) return false;
        return (['signing', 'signed'].includes(d.status) && d.signer_id === user.id) || (['signed', 'issued'].includes(d.status) && rbac.can(user, P.outIssue));
      },
      isFileLocked: signLocked,
      canDeleteFile: (user, id) => { const d = svc.getOut(id); return !!d && d.status !== 'issued' && rbac.can(user, P.outIssue); },
      title: (id) => { const d = svc.getOut(id); return d ? `Bản đã ký – ${svc.outTitle(d)}` : 'Văn bản đi'; },
      link: (id) => `/docs/outgoing/${id}`,
    });
    // Mẫu in Word (.docx) do văn thư tải lên
    entities.register('doc_template', {
      canView: (user) => svc.canSetup(user), canComment: () => false, canAttach: () => false, canDeleteFile: () => false,
      title: () => 'Mẫu in văn bản', link: () => '/docs/setup?tab=templates',
    });

    // Nhắc đọc văn bản nội bộ quá hạn xác nhận (một lần, 08:15) và nhắc trả hồ sơ mượn (08:05)
    scheduler.daily('docs.internal_read_remind', '08:15', () => {
      const td = today();
      const rows = db.all(`SELECT n.*, r.user_id FROM doc_internal n JOIN doc_internal_reads r ON r.doc_id = n.id
                           WHERE n.deleted_at IS NULL AND n.status = 'issued' AND n.read_deadline IS NOT NULL AND n.read_deadline < ?
                             AND r.reminded_at IS NULL AND ((n.require_confirm = 1 AND r.confirmed_at IS NULL) OR (n.require_confirm = 0 AND r.read_at IS NULL))`, td);
      const byDoc = new Map();
      for (const x of rows) { if (!byDoc.has(x.id)) byDoc.set(x.id, { d: x, users: [] }); byDoc.get(x.id).users.push(x.user_id); }
      for (const { d, users } of byDoc.values()) {
        notify.send(users, {
          type: 'doc.internal_remind', title: `Nhắc ${d.require_confirm ? 'xác nhận đã đọc' : 'đọc'}: ${svc.intTitle(d)}`.slice(0, 300),
          body: `Hạn đọc ${fmtD(d.read_deadline)} đã qua`, link: `/docs/internal/${d.id}`, entity: 'doc_internal', entityId: d.id,
        });
        db.run(`UPDATE doc_internal_reads SET reminded_at = ?, remind_count = remind_count + 1 WHERE doc_id = ? AND user_id IN (${users.map(() => '?').join(',')})`, now(), d.id, ...users);
      }
    });
    scheduler.daily('docs.archive_loans', '08:05', () => {
      const td = today();
      const tomorrow = today(new Date(Date.now() + 86400000));
      const rows = db.all(`SELECT l.*, f.code, f.title FROM doc_archive_loans l JOIN doc_archive_files f ON f.id = l.file_id
                           WHERE l.deleted_at IS NULL AND l.status = 'borrowed' AND l.due_date <= ? AND (l.reminded_on IS NULL OR l.reminded_on < ?)`, tomorrow, td);
      const keepers = svc.archivists();
      for (const l of rows) {
        const overdue = l.due_date < td;
        if (!overdue && l.due_date !== tomorrow) continue;
        notify.send([l.borrower_id], {
          type: overdue ? 'doc.loan_overdue' : 'doc.loan_due', title: `${overdue ? 'Quá hạn trả hồ sơ' : 'Ngày mai đến hạn trả hồ sơ'}: ${l.code} ${l.title}`.slice(0, 300),
          body: `Hạn trả ${fmtD(l.due_date)}`, link: `/docs/archive/${l.file_id}`, entity: 'doc_archive_file', entityId: l.file_id,
        });
        if (overdue && !l.overdue_notified) {
          notify.send(keepers, {
            type: 'doc.loan_overdue', title: `Hồ sơ mượn quá hạn chưa trả: ${l.code} ${l.title}`.slice(0, 300),
            body: `Người mượn ${svc.nameOf(l.borrower_id)}, hạn trả ${fmtD(l.due_date)}`, link: `/docs/archive/${l.file_id}`, entity: 'doc_archive_file', entityId: l.file_id,
          });
        }
        db.run('UPDATE doc_archive_loans SET reminded_on = ?, overdue_notified = ? WHERE id = ?', td, overdue ? 1 : l.overdue_notified, l.id);
      }
    });

    // Khi mọi công việc liên kết của văn bản đến đã hoàn thành → nhắc người chủ trì & văn thư "Hoàn thành xử lý"
    if (ctx.events) ctx.events.on('task.status', ({ task, to }) => {
      if (!task || to !== 'done') return;
      let docId = task.source_type === 'doc_incoming' ? task.source_id : null;
      if (!docId && task.parent_id) {
        const parent = db.get('SELECT source_type, source_id FROM tasks WHERE id = ?', task.parent_id);
        if (parent && parent.source_type === 'doc_incoming') docId = parent.source_id;
      }
      if (!docId) return;
      const d = svc.getIn(docId);
      if (!d || d.status !== 'processing') return;
      const open = db.value(`SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND source_type = 'doc_incoming' AND source_id = ? AND status IN ('todo','doing','review')`, docId);
      if (open) return;
      notify.send([d.main_user_id, ...svc.clerks()], {
        type: 'doc.tasks_done', title: `Đã hoàn thành công việc xử lý: ${svc.inTitle(d)}`,
        body: 'Đề nghị cập nhật “Hoàn thành xử lý” cho văn bản đến (kèm văn bản trả lời nếu có).',
        link: `/docs/incoming/${docId}`, entity: 'doc_incoming', entityId: docId,
      });
    });

    // Cảnh báo văn bản đến sắp đến hạn (≤ 2 ngày làm việc) / quá hạn xử lý — 08:00 mỗi ngày làm việc
    scheduler.daily('docs.due_check', '08:00', () => {
      const td = today();
      if (!calendar.isWorkingDay(td)) return;
      const soon = calendar.addWorkingDays(td, 2);
      const rows = db.all(`SELECT * FROM doc_incoming WHERE deleted_at IS NULL AND status IN ('registered','pending_direction','processing')
                           AND due_date IS NOT NULL AND due_date <= ?`, soon);
      const clerks = svc.clerks();
      for (const d of rows) {
        const overdue = d.due_date < td;
        let to;
        if (d.status === 'processing') to = [d.main_user_id, ...db.all(`SELECT user_id FROM doc_incoming_assignees WHERE doc_id = ? AND role IN ('collab','handler') AND user_id IS NOT NULL`, d.id).map((x) => x.user_id)];
        else if (d.status === 'pending_direction') to = [d.leader_id];
        else to = [...clerks];
        if (overdue) to.push(...clerks, d.directed_by, d.main_dept_id ? svc.deptHead(d.main_dept_id) : null);
        notify.send(to, {
          type: overdue ? 'doc.overdue' : 'doc.due_soon',
          title: `${overdue ? 'Quá hạn xử lý' : 'Sắp đến hạn xử lý'}: ${svc.inTitle(d)}`.slice(0, 300),
          body: `Hạn xử lý ${fmtD(d.due_date)}${overdue ? ' — đề nghị khẩn trương xử lý, báo cáo kết quả' : ''}`,
          link: `/docs/incoming/${d.id}`, entity: 'doc_incoming', entityId: d.id,
        });
      }
    });
  },

  routes(r, ctx) {
    const svc = ctx.docsService;
    // Chỉ khớp :id là số; đường dẫn khác chuyển sang route tiếp theo
    r.param('id', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));

    r.get('/meta', (req, res) => {
      const u = req.user;
      const year = Number(today().slice(0, 4));
      const c = svc.cfg();
      res.json({
        types: C.TYPES, urgency: C.URGENCY, secrecy: C.SECRECY, channels: C.CHANNEL, inStatus: C.IN_STATUS, outStatus: C.OUT_STATUS,
        signModes: C.SIGN_MODE, roles: C.ROLE,
        orgCode: c.orgCode, tlDeptCode: c.tlDeptCode, dueDays: c.dueDays, separateSeries: c.separateSeries, secretSeries: c.secretSeries,
        directorId: ctx.rbac.directorId(), deputyIds: ctx.rbac.usersWithRole('director').filter((x) => x !== ctx.rbac.directorId()),
        tlSignerIds: svc.tlSigners(), leaderIds: svc.leaders(),
        today: today(), defaultDue: svc.defaultDue(today()),
        nextIncoming: ctx.rbac.can(u, P.inManage) ? { year, number: svc.nextInNumber(year) } : null,
        hasTasks: svc.hasTasks(),
        intStatus: C.INT_STATUS, archiveStatus: C.ARCHIVE_STATUS, loanStatus: C.LOAN_STATUS, retentionYears: C.RETENTION_YEARS, docKinds: C.DOC_KIND,
        books: svc.books().filter((b) => b.active),
        relTypes: C.REL_TYPE, relInverse: C.REL_INVERSE, validity: C.VALIDITY, resStatus: C.RES_STATUS, cfTypes: C.CF_TYPES,
        secretMarks: C.SECRET_MARK, secretTermYears: svc.secretTerms(),
        tags: svc.tags(), customFields: { in: svc.customFields('in'), out: svc.customFields('out'), internal: svc.customFields('internal') },
        mailConfigured: !!(ctx.mail && ctx.mail.isConfigured()),
        perms: {
          manage: ctx.rbac.can(u, P.inManage), issue: ctx.rbac.can(u, P.outIssue), direct: ctx.rbac.can(u, P.direct),
          viewAll: ctx.rbac.can(u, P.viewAll), settings: ctx.rbac.can(u, 'admin.settings.manage'),
          intIssue: ctx.rbac.can(u, P.intIssue), archive: ctx.rbac.can(u, P.archive),
          setup: svc.canSetup(u), secretOriginal: svc.canSecretOriginal(u),
        },
      });
    });
    buildReportRoutes(r, ctx, svc);
    buildIncomingRoutes(r, ctx, svc);
    buildOutgoingRoutes(r, ctx, svc);
    buildInternalRoutes(r, ctx, svc);
    buildArchiveRoutes(r, ctx, svc);
    buildExtRoutes(r, ctx, svc);
    buildNumberRoutes(r, ctx, svc);
    buildSendRoutes(r, ctx, svc);
    buildPrintRoutes(r, ctx, svc);
    buildImportRoutes(r, ctx, svc);
  },

  /** Liên kết tải văn bản đi gửi nơi nhận bên ngoài qua thư điện tử (mã bí mật, có thời hạn, giới hạn tần suất). */
  publicRoutes(r, ctx) { buildPublicSendRoutes(r, ctx, ctx.docsService); },

  /** Bàn giao khi nhân sự nghỉ / điều chuyển: văn bản đến đang xử lý, dự thảo đang trình, yêu cầu giữ số. */
  handover: async (ctx, { from, to, dryRun, actor } = {}) => ctx.docsService.handover({
    from: Number(from), to: Number(to), dryRun: !!dryRun, actorId: actor && actor.id ? actor.id : (Number(actor) || null),
  }),

  summary(ctx, user) {
    const svc = ctx.docsService;
    const { db, rbac } = ctx;
    const td = today();
    const waitDirect = db.value(`SELECT COUNT(*) FROM doc_incoming WHERE deleted_at IS NULL AND status = 'pending_direction' AND leader_id = ?`, user.id);
    const waitHandle = db.value(`SELECT COUNT(DISTINCT i.id) FROM doc_incoming i JOIN doc_incoming_assignees x ON x.doc_id = i.id
                                 WHERE i.deleted_at IS NULL AND i.status = 'processing' AND x.user_id = ? AND x.role IN ('main','collab','handler')`, user.id);
    const overdueMine = db.value(`SELECT COUNT(DISTINCT i.id) FROM doc_incoming i JOIN doc_incoming_assignees x ON x.doc_id = i.id
                                  WHERE i.deleted_at IS NULL AND i.status = 'processing' AND x.user_id = ? AND x.role IN ('main','collab','handler') AND i.due_date < ?`, user.id, td);
    const waitSign = db.value(`SELECT COUNT(*) FROM doc_outgoing WHERE deleted_at IS NULL AND ((status = 'reviewing' AND reviewer_id = ?) OR (status = 'signing' AND signer_id = ?))`, user.id, user.id);
    const cards = [
      { label: 'Văn bản đến chờ tôi chỉ đạo/xử lý', value: waitDirect + waitHandle, link: '/docs/incoming?scope=todo', tone: overdueMine ? 'red' : 'blue', icon: 'inbox' },
      { label: 'Văn bản đi chờ tôi ký nháy/ký', value: waitSign, link: '/docs/outgoing?scope=todo', tone: 'violet', icon: 'edit' },
    ];
    if (rbac.can(user, P.outIssue)) {
      cards.push({ label: 'Văn bản chờ cấp số, phát hành', value: db.value(`SELECT COUNT(*) FROM doc_outgoing WHERE deleted_at IS NULL AND status = 'signed'`), link: '/docs/outgoing?scope=issue', tone: 'orange', icon: 'hash' });
    }
    if (rbac.can(user, P.inManage)) {
      const od = db.value(`SELECT COUNT(*) FROM doc_incoming WHERE deleted_at IS NULL AND status IN ('registered','pending_direction','processing') AND due_date < ?`, td);
      cards.push({ label: 'Văn bản đến quá hạn xử lý', value: od, link: '/docs/incoming?overdue=1&status=open&scope=all', tone: od ? 'red' : 'green', icon: 'alert' });
    }
    // Văn bản nội bộ chưa đọc / chưa xác nhận
    const intUnread = db.value(`SELECT COUNT(*) FROM doc_internal n JOIN doc_internal_reads r ON r.doc_id = n.id AND r.user_id = ?
                                WHERE n.deleted_at IS NULL AND n.status = 'issued'
                                  AND ((n.require_confirm = 1 AND r.confirmed_at IS NULL) OR (n.require_confirm = 0 AND r.read_at IS NULL))`, user.id) || 0;
    if (intUnread) cards.push({ label: 'Văn bản nội bộ chưa đọc, chưa xác nhận', value: intUnread, link: '/docs/internal?scope=unread', tone: 'red', icon: 'file-text' });
    if (svc.canIssueInt(user)) {
      const n = db.value(`SELECT COUNT(*) FROM doc_internal WHERE deleted_at IS NULL AND status = 'pending'`) || 0;
      if (n) cards.push({ label: 'Văn bản nội bộ chờ cấp số, ban hành', value: n, link: '/docs/internal?scope=issue', tone: 'orange', icon: 'hash' });
    }
    if (svc.canArchive(user)) {
      const n = db.value(`SELECT COUNT(*) FROM doc_archive_loans WHERE deleted_at IS NULL AND status = 'borrowed' AND due_date < ?`, td) || 0;
      if (n) cards.push({ label: 'Hồ sơ cho mượn quá hạn chưa trả', value: n, link: '/docs/archive?loans=overdue', tone: 'red', icon: 'archive' });
    }
    const resKinds = [rbac.can(user, P.outIssue) ? 'out' : null, rbac.can(user, P.intIssue) ? 'internal' : null].filter(Boolean);
    if (resKinds.length) {
      const n = db.value(`SELECT COUNT(*) FROM doc_number_reservations WHERE deleted_at IS NULL AND status = 'pending' AND kind IN (${resKinds.map(() => '?').join(',')})`, ...resKinds) || 0;
      if (n) cards.push({ label: 'Yêu cầu giữ số chờ duyệt cấp số', value: n, link: '/docs/numbers?scope=pending', tone: 'orange', icon: 'hash' });
    }
    const myLoans = db.value(`SELECT COUNT(*) FROM doc_archive_loans WHERE deleted_at IS NULL AND status = 'borrowed' AND borrower_id = ? AND due_date < ?`, user.id, td) || 0;
    if (myLoans) cards.push({ label: 'Hồ sơ tôi mượn đã quá hạn trả', value: myLoans, link: '/docs/archive?loans=mine', tone: 'red', icon: 'archive' });
    const { where, params } = svc.inVisibleWhere(user, 'i');
    const recent = db.all(`SELECT i.* FROM doc_incoming i WHERE i.deleted_at IS NULL AND ${where} ORDER BY i.id DESC LIMIT 8`, ...params);
    const badge = (d) => {
      if (d.due_date && d.due_date < td && ['registered', 'pending_direction', 'processing'].includes(d.status)) return ['Quá hạn', 'red'];
      if (d.urgency !== 'normal') return [C.URGENCY[d.urgency], 'red'];
      return [C.IN_STATUS[d.status], { registered: 'gray', pending_direction: 'orange', processing: 'blue', done: 'green', archived: 'gray' }[d.status]];
    };
    return {
      cards,
      lists: [{
        title: 'Văn bản đến mới', link: '/docs/incoming', icon: 'inbox', emptyText: 'Chưa có văn bản đến',
        items: recent.map((d) => ({
          title: svc.isSecret(d) ? `${svc.inLabel(d)} (văn bản mật)` : d.summary,
          subtitle: `Số đến ${d.number}/${d.year}, ${d.symbol || ''}, ${d.issuer}, ${fmtD(d.received_date)}`,
          link: `/docs/incoming/${d.id}`, badge: badge(d)[0], badgeColor: badge(d)[1],
        })),
      }],
    };
  },

  search(ctx, user, q) {
    const svc = ctx.docsService;
    const { db } = ctx;
    const words = unaccent(q).split(/\s+/).filter(Boolean).slice(0, 6);
    if (!words.length) return [];
    const like = (a) => words.map(() => `${a}.search_text LIKE ?`).join(' AND ');
    const wp = words.map((w) => `%${w}%`);
    const vi = svc.inVisibleWhere(user, 'i');
    const ins = db.all(`SELECT i.* FROM doc_incoming i WHERE i.deleted_at IS NULL AND ${vi.where} AND ${like('i')} ORDER BY i.id DESC LIMIT 6`, ...vi.params, ...wp)
      .map((d) => ({ type: 'Văn bản đến', title: svc.isSecret(d) ? `${svc.inLabel(d)} (văn bản mật)` : d.summary, subtitle: `Số đến ${d.number}/${d.year}, ${d.symbol || ''}, ${d.issuer}`, link: `/docs/incoming/${d.id}` }));
    const vo = svc.outVisibleWhere(user, 'o');
    const outs = db.all(`SELECT o.* FROM doc_outgoing o WHERE o.deleted_at IS NULL AND ${vo.where} AND ${like('o')} ORDER BY o.id DESC LIMIT 6`, ...vo.params, ...wp)
      .map((d) => ({ type: 'Văn bản đi', title: svc.isSecret(d) ? svc.outTitle(d) : d.summary, subtitle: `${d.symbol || 'Chưa cấp số'}, ${C.OUT_STATUS[d.status]}`, link: `/docs/outgoing/${d.id}` }));
    const vn = svc.intVisibleWhere(user, 'n');
    const ints = db.all(`SELECT n.* FROM doc_internal n WHERE n.deleted_at IS NULL AND ${vn.where} AND ${like('n')} ORDER BY n.id DESC LIMIT 6`, ...vn.params, ...wp)
      .map((d) => ({ type: 'Văn bản nội bộ', title: d.summary, subtitle: `${d.symbol || 'Chưa cấp số'}, ${C.INT_STATUS[d.status]}`, link: `/docs/internal/${d.id}` }));
    const vf = svc.fileVisibleWhere(user, 'f');
    const files = db.all(`SELECT f.* FROM doc_archive_files f WHERE f.deleted_at IS NULL AND ${vf.where} AND ${like('f')} ORDER BY f.year DESC, f.id DESC LIMIT 5`, ...vf.params, ...wp)
      .map((f) => ({ type: 'Hồ sơ lưu trữ', title: `${f.code}: ${f.title}`, subtitle: `Năm ${f.year}, ${C.ARCHIVE_STATUS[f.status]}`, link: `/docs/archive/${f.id}` }));
    return [...ins, ...outs, ...ints, ...files];
  },
};

void now;
