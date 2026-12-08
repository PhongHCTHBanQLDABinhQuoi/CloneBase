'use strict';
/**
 * GIẤY TỜ NHÂN SỰ:
 *  - Loại giấy tờ (mã, tên, có thời hạn, số ngày nhắc trước, người nhận nhắc: HR / chính chủ / quản lý trực tiếp, ẩn với chính nhân viên).
 *  - Giấy tờ của từng người: số hiệu, ngày cấp, nơi cấp, ngày hết hạn, tệp đính kèm (thực thể 'hrm_document').
 *  - Trang tổng hợp lọc sắp hết hạn / đã hết hạn; tác vụ nhắc hằng ngày (không gửi trùng, không đưa số hiệu vào thông báo).
 *  - Tải lên nhiều tệp một lần, tự nhận diện theo tên tệp “mãNV_mãLoại” (mã NV = mã nhân viên, không có thì tên đăng nhập).
 * Xem: chính chủ (trừ giấy tờ ẩn) và người có ĐÚNG quyền hrm.manage. Nhân viên tự bổ sung → đề xuất cập nhật, HR duyệt.
 */
const path = require('path');
const { ah, validate, badRequest, forbidden, notFound, toInt, sendCsv, now, today } = require('../../core/http');
const { inList } = require('./service');

const TYPE_SCHEMA = {
  code: { type: 'string', required: true, max: 30, label: 'Mã loại', pattern: /^[A-Za-z0-9.-]+$/ },
  name: { type: 'string', required: true, max: 200, label: 'Tên loại giấy tờ' },
  has_expiry: { type: 'bool', label: 'Có thời hạn' },
  remind_days: { type: 'int', min: 0, max: 730, label: 'Số ngày nhắc trước' },
  notify_hr: { type: 'bool' }, notify_self: { type: 'bool' }, notify_manager: { type: 'bool' },
  hidden_from_self: { type: 'bool', label: 'Ẩn với chính nhân viên' },
  note: { type: 'string', max: 1000 }, sort_order: { type: 'int', min: 0, max: 9999 }, active: { type: 'bool' },
};
const DOC_SCHEMA = {
  type_id: { type: 'int', required: true, min: 1, label: 'Loại giấy tờ' },
  doc_no: { type: 'string', max: 100, label: 'Số hiệu' },
  issue_date: { type: 'date', label: 'Ngày cấp' },
  issue_place: { type: 'string', max: 300, label: 'Nơi cấp' },
  expiry_date: { type: 'date', label: 'Ngày hết hạn' },
  note: { type: 'string', max: 2000, label: 'Ghi chú' },
  hidden_from_self: { type: 'bool', label: 'Ẩn với chính nhân viên' },
};

function extend(ctx, svc) {
  const { db, rbac, notify, settings } = ctx;
  const T = () => now();
  const docType = (id) => (id ? db.get('SELECT * FROM hrm_doc_types WHERE id = ? AND deleted_at IS NULL', id) : null);
  const getDoc = (id) => (id ? db.get('SELECT * FROM hrm_documents WHERE id = ? AND deleted_at IS NULL', id) : null);
  /** Giấy tờ bị ẩn với chính nhân viên (theo giấy tờ hoặc theo loại). */
  const hiddenForSelf = (doc, type) => !!(doc.hidden_from_self || (type && type.hidden_from_self));
  function canViewDoc(user, doc) {
    if (!doc || !user) return false;
    if (svc.hasSensitive(user)) return true;
    return doc.user_id === user.id && !hiddenForSelf(doc, docType(doc.type_id));
  }
  function checkDoc(d, type) {
    if (!type) throw badRequest('Loại giấy tờ không tồn tại');
    if (d.expiry_date && d.issue_date && d.expiry_date < d.issue_date) throw badRequest('Ngày hết hạn phải sau ngày cấp');
    if (type.has_expiry && !d.expiry_date) throw badRequest(`${type.name} là loại có thời hạn: cần nhập ngày hết hạn`);
  }
  /** Thêm / sửa / xóa giấy tờ (đã qua kiểm quyền). requestId: chuyển tệp của đề xuất sang giấy tờ. */
  function applyDocument(actor, uid, action, targetId, payload, { requestId = null, fileIds = null } = {}) {
    if (action === 'create') {
      const d = validate(payload, DOC_SCHEMA);
      const type = docType(d.type_id);
      checkDoc(d, type);
      const id = db.insert('hrm_documents', { ...d, hidden_from_self: d.hidden_from_self ? 1 : 0, user_id: uid, created_by: actor ? actor.id : null, created_at: T(), updated_at: T() });
      if (requestId) svc.moveFiles('hrm_change_request', requestId, 'hrm_document', id);
      if (fileIds && fileIds.length && actor) svc.attachOwn(actor, fileIds, 'hrm_document', id);
      return id;
    }
    const row = db.get('SELECT * FROM hrm_documents WHERE id = ? AND user_id = ? AND deleted_at IS NULL', targetId, uid);
    if (!row) throw notFound('Không tìm thấy giấy tờ (có thể đã bị xóa)');
    if (action === 'delete') { db.update('hrm_documents', row.id, { deleted_at: T(), updated_at: T() }); return row.id; }
    const d = validate(payload, DOC_SCHEMA, { partial: true });
    const merged = { ...row, ...d };
    checkDoc(merged, docType(merged.type_id));
    db.update('hrm_documents', row.id, { ...d, updated_at: T() });
    if (requestId) svc.moveFiles('hrm_change_request', requestId, 'hrm_document', row.id);
    if (fileIds && fileIds.length && actor) svc.attachOwn(actor, fileIds, 'hrm_document', row.id);
    return row.id;
  }

  /** Nhắc giấy tờ sắp hết hạn (trước remind_days ngày) và đã hết hạn (một lần). Không gửi trùng theo (giấy tờ, ngày hết hạn). */
  function runDocReminders() {
    const td = today();
    const rows = db.all(`SELECT d.*, t.name AS type_name, t.remind_days, t.notify_hr, t.notify_self, t.notify_manager, t.hidden_from_self AS type_hidden,
                           u.full_name FROM hrm_documents d JOIN hrm_doc_types t ON t.id = d.type_id JOIN users u ON u.id = d.user_id
                         WHERE d.deleted_at IS NULL AND t.deleted_at IS NULL AND t.active = 1 AND t.has_expiry = 1 AND d.expiry_date IS NOT NULL
                           AND u.deleted_at IS NULL AND u.status = 'active'`);
    const hr = svc.hrIds();
    let sent = 0;
    for (const d of rows) {
      const left = svc.daysBetween(td, d.expiry_date);
      let kind = null;
      if (left < 0 && left >= -30) kind = 'doc_expired';
      else if (left >= 0 && left <= Number(d.remind_days || 0)) kind = 'doc';
      if (!kind) continue;
      const ins = db.run('INSERT OR IGNORE INTO hrm_reminders (kind, ref_id, due_date, user_id, sent_at) VALUES (?, ?, ?, ?, ?)', kind, d.id, d.expiry_date, d.user_id, T());
      if (!ins.changes) continue;
      const to = [];
      if (d.notify_hr) to.push(...hr);
      if (d.notify_self && !d.hidden_from_self && !d.type_hidden) to.push(d.user_id);
      if (d.notify_manager) { const m = rbac.directManagerOf(d.user_id); if (m) to.push(m); }
      const ids = [...new Set(to)];
      if (!ids.length) continue;
      // Thông báo KHÔNG kèm số hiệu giấy tờ (có thể là số CCCD)
      for (const uid of ids) {
        const self = uid === d.user_id;
        notify.send([uid], {
          type: 'hrm.document_expiring',
          title: kind === 'doc' ? `${self ? 'Giấy tờ của bạn sắp hết hạn' : `Giấy tờ sắp hết hạn: ${d.full_name}`}: ${d.type_name}` : `${self ? 'Giấy tờ của bạn đã hết hạn' : `Giấy tờ đã hết hạn: ${d.full_name}`}: ${d.type_name}`,
          body: kind === 'doc' ? `Hết hạn ngày ${svc.fmtD(d.expiry_date)} (còn ${left} ngày). Đề nghị làm thủ tục cấp mới, gia hạn và cập nhật hồ sơ.` : `Đã hết hạn ngày ${svc.fmtD(d.expiry_date)}. Đề nghị cập nhật giấy tờ mới.`,
          link: self ? `/hrm/${d.user_id}?tab=files` : `/hrm/documents?status=${kind === 'doc' ? 'expiring' : 'expired'}`, entity: 'hrm_document', entityId: d.id,
        });
      }
      sent++;
    }
    return { sent };
  }

  Object.assign(svc, { docType, getDocument: getDoc, canViewDocument: canViewDoc, hiddenForSelf, applyDocument, runDocReminders });
  void settings;
}

function routes(r, ctx, H) {
  const { db, audit } = ctx;
  const { svc, needManage, needSensitive, T } = H;

  // ------------------------------------------------------------------ Loại giấy tờ
  r.get('/doc-types', (req, res) => {
    const all = req.query.all === '1' && svc.canManage(req.user);
    res.json(db.all(`SELECT t.*, (SELECT COUNT(*) FROM hrm_documents d WHERE d.type_id = t.id AND d.deleted_at IS NULL) AS doc_count
                     FROM hrm_doc_types t WHERE t.deleted_at IS NULL ${all ? '' : 'AND t.active = 1'} ORDER BY t.sort_order, t.id`));
  });
  r.post('/doc-types', ah(async (req, res) => {
    needManage(req);
    const d = validate(req.body, TYPE_SCHEMA);
    d.code = d.code.toUpperCase();
    if (db.get('SELECT 1 FROM hrm_doc_types WHERE code = ? AND deleted_at IS NULL', d.code)) throw badRequest(`Mã loại giấy tờ ${d.code} đã tồn tại`);
    const id = db.insert('hrm_doc_types', {
      ...d, has_expiry: d.has_expiry ? 1 : 0, remind_days: d.remind_days || 0, notify_hr: d.notify_hr === 0 ? 0 : 1, notify_self: d.notify_self === 0 ? 0 : 1,
      notify_manager: d.notify_manager ? 1 : 0, hidden_from_self: d.hidden_from_self ? 1 : 0, active: d.active === 0 ? 0 : 1, created_by: req.user.id, created_at: T(), updated_at: T(),
    });
    audit.log(req, 'hrm.doc_type.create', 'hrm_doc_type', id, `Thêm loại giấy tờ: ${d.name}`);
    res.json({ id });
  }));
  r.put('/doc-types/:rid', ah(async (req, res) => {
    needManage(req);
    const t = svc.docType(toInt(req.params.rid));
    if (!t) throw notFound('Không tìm thấy loại giấy tờ');
    const d = validate(req.body, TYPE_SCHEMA, { partial: true });
    if (d.code) {
      d.code = d.code.toUpperCase();
      if (db.get('SELECT 1 FROM hrm_doc_types WHERE code = ? AND id <> ? AND deleted_at IS NULL', d.code, t.id)) throw badRequest(`Mã loại giấy tờ ${d.code} đã tồn tại`);
    }
    db.update('hrm_doc_types', t.id, { ...d, updated_at: T() });
    audit.log(req, 'hrm.doc_type.update', 'hrm_doc_type', t.id, `Sửa loại giấy tờ: ${d.name || t.name}`, d);
    res.json({ ok: true });
  }));
  r.delete('/doc-types/:rid', ah(async (req, res) => {
    needManage(req);
    const t = svc.docType(toInt(req.params.rid));
    if (!t) throw notFound('Không tìm thấy loại giấy tờ');
    const used = db.value('SELECT COUNT(*) FROM hrm_documents WHERE type_id = ? AND deleted_at IS NULL', t.id);
    if (used) throw badRequest(`Loại giấy tờ đang có ${used} giấy tờ: hãy ngừng sử dụng thay vì xóa`);
    db.update('hrm_doc_types', t.id, { deleted_at: T(), updated_at: T() });
    audit.log(req, 'hrm.doc_type.delete', 'hrm_doc_type', t.id, `Xóa loại giấy tờ: ${t.name}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ Giấy tờ của một người
  const statusOf = (d, td) => {
    if (!d.expiry_date) return 'noexpiry';
    const left = svc.daysBetween(td, d.expiry_date);
    if (left < 0) return 'expired';
    if (left <= Number(d.remind_days || 0)) return 'expiring';
    return 'valid';
  };
  const decorate = (d, td = today()) => ({ ...d, days_left: d.expiry_date ? svc.daysBetween(td, d.expiry_date) : null, status: statusOf(d, td) });
  const DOC_SQL = `SELECT d.*, t.code AS type_code, t.name AS type_name, t.has_expiry, t.remind_days, t.hidden_from_self AS type_hidden,
                     (SELECT COUNT(*) FROM files f WHERE f.entity = 'hrm_document' AND f.entity_id = d.id AND f.deleted_at IS NULL) AS file_count
                   FROM hrm_documents d JOIN hrm_doc_types t ON t.id = d.type_id`;

  r.get('/people/:uid/documents', (req, res) => {
    const uid = toInt(req.params.uid);
    if (!svc.userRow(uid)) throw notFound('Không tìm thấy nhân sự');
    const hr = svc.hasSensitive(req.user);
    if (!hr && uid !== req.user.id) throw forbidden('Chỉ chính chủ và cán bộ tổ chức – nhân sự xem được giấy tờ');
    const rows = db.all(`${DOC_SQL} WHERE d.user_id = ? AND d.deleted_at IS NULL ORDER BY t.sort_order, d.issue_date DESC, d.id DESC`, uid)
      .filter((d) => hr || !(d.hidden_from_self || d.type_hidden)).map((d) => decorate(d));
    const pending = db.all(`SELECT id, action, target_id, summary, created_at FROM hrm_change_requests WHERE user_id = ? AND kind = 'document' AND status = 'pending' AND deleted_at IS NULL ORDER BY id`, uid);
    res.json({ rows, pending, can: { manage: hr, request: uid === req.user.id && !hr } });
  });

  r.post('/people/:uid/documents', ah(async (req, res) => {
    const uid = toInt(req.params.uid);
    const u = svc.userRow(uid);
    if (!u) throw notFound('Không tìm thấy nhân sự');
    const hr = svc.hasSensitive(req.user);
    if (!hr && uid !== req.user.id) throw forbidden('Bạn chỉ được bổ sung giấy tờ của chính mình');
    const d = validate(req.body, DOC_SCHEMA);
    const type = svc.docType(d.type_id);
    if (!type || !type.active) throw badRequest('Loại giấy tờ không tồn tại hoặc đã ngừng sử dụng');
    if (d.expiry_date && d.issue_date && d.expiry_date < d.issue_date) throw badRequest('Ngày hết hạn phải sau ngày cấp');
    if (type.has_expiry && !d.expiry_date) throw badRequest(`${type.name} là loại có thời hạn: cần nhập ngày hết hạn`);
    const fileIds = Array.isArray(req.body.file_ids) ? req.body.file_ids.map(Number).filter(Number.isInteger) : [];
    if (hr) {
      const id = db.tx(() => svc.applyDocument(req.user, uid, 'create', null, d, { fileIds }));
      audit.log(req, 'hrm.document.create', 'user', uid, `Thêm giấy tờ cho ${u.full_name}: ${type.name}`);
      return res.json({ id, request_id: null });
    }
    delete d.hidden_from_self;
    const cr = svc.createChangeRequest(req, uid, { kind: 'document', action: 'create', payload: d, file_ids: fileIds, note: req.body.request_note || null });
    res.json({ id: null, request_id: cr.id });
  }));

  const loadDoc = (req) => {
    const d = svc.getDocument(toInt(req.params.rid));
    if (!d || !svc.canViewDocument(req.user, d)) throw notFound('Không tìm thấy giấy tờ');
    return d;
  };
  r.get('/documents/:rid', (req, res) => {
    const d = loadDoc(req);
    const row = db.get(`${DOC_SQL} WHERE d.id = ?`, d.id);
    res.json({ ...decorate(row), files: ctx.files.listFor('hrm_document', d.id), can: { manage: svc.hasSensitive(req.user) } });
  });
  r.put('/documents/:rid', ah(async (req, res) => {
    const doc = loadDoc(req);
    const d = validate(req.body, DOC_SCHEMA, { partial: true });
    const fileIds = Array.isArray(req.body.file_ids) ? req.body.file_ids.map(Number).filter(Number.isInteger) : [];
    if (svc.hasSensitive(req.user)) {
      db.tx(() => svc.applyDocument(req.user, doc.user_id, 'update', doc.id, d, { fileIds }));
      audit.log(req, 'hrm.document.update', 'user', doc.user_id, `Sửa giấy tờ #${doc.id}`);
      return res.json({ ok: true, request_id: null });
    }
    if (doc.user_id !== req.user.id) throw forbidden('Bạn chỉ được đề nghị sửa giấy tờ của chính mình');
    delete d.hidden_from_self;
    const cr = svc.createChangeRequest(req, doc.user_id, { kind: 'document', action: 'update', target_id: doc.id, payload: d, file_ids: fileIds, note: req.body.request_note || null });
    res.json({ ok: true, request_id: cr.id });
  }));
  r.delete('/documents/:rid', ah(async (req, res) => {
    needSensitive(req);
    const doc = loadDoc(req);
    svc.applyDocument(req.user, doc.user_id, 'delete', doc.id, {});
    audit.log(req, 'hrm.document.delete', 'user', doc.user_id, `Xóa giấy tờ #${doc.id}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ Trang tổng hợp "Giấy tờ"
  function listDocs(q) {
    const td = today();
    const where = ['d.deleted_at IS NULL', 'u.deleted_at IS NULL', 't.deleted_at IS NULL']; const params = [];
    if (q.include_inactive !== '1') where.push(`u.status = 'active'`);
    if (toInt(q.type_id)) { where.push('d.type_id = ?'); params.push(toInt(q.type_id)); }
    if (toInt(q.user_id)) { where.push('d.user_id = ?'); params.push(toInt(q.user_id)); }
    if (toInt(q.department_id)) { const ids = [...ctx.rbac.withDescendants([toInt(q.department_id)])]; where.push(`u.department_id IN (${inList(ids)})`); params.push(...ids); }
    if (q.q) { where.push('(u.full_name LIKE ? OR t.name LIKE ? OR u.username LIKE ?)'); params.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
    const days = toInt(q.days);
    let rows = db.all(`${DOC_SQL.replace('FROM hrm_documents d', 'FROM hrm_documents d JOIN users u ON u.id = d.user_id LEFT JOIN departments dp ON dp.id = u.department_id')
      .replace('SELECT d.*,', 'SELECT d.*, u.full_name, u.username, u.employee_code, dp.name AS department_name,')}
      WHERE ${where.join(' AND ')} ORDER BY CASE WHEN d.expiry_date IS NULL THEN 1 ELSE 0 END, d.expiry_date, u.full_name`, ...params).map((d) => decorate(d, td));
    if (days) rows = rows.filter((d) => d.expiry_date && d.days_left >= 0 && d.days_left <= days);
    if (['expiring', 'expired', 'valid', 'noexpiry'].includes(q.status)) rows = rows.filter((d) => d.status === q.status);
    return rows;
  }
  r.get('/documents', (req, res) => {
    needSensitive(req);
    const rows = listDocs(req.query);
    const STATUS = { expiring: 'Sắp hết hạn', expired: 'Đã hết hạn', valid: 'Còn hạn', noexpiry: 'Không thời hạn' };
    if (req.query.format === 'xlsx' || req.query.format === 'csv') {
      rows.forEach((x, i) => { x._stt = i + 1; });
      audit.log(req, 'hrm.document.export', 'hrm_document', null, `Xuất danh sách giấy tờ nhân sự (${rows.length} dòng)`);
      return sendCsv(res, `giay-to-nhan-su-${today()}.csv`, [
        { label: 'STT', key: '_stt' }, { label: 'Mã nhân sự', value: (x) => x.employee_code || x.username }, { label: 'Họ và tên', key: 'full_name' }, { label: 'Phòng', key: 'department_name' },
        { label: 'Loại giấy tờ', key: 'type_name' }, { label: 'Số hiệu', key: 'doc_no', type: 'text' }, { label: 'Ngày cấp', key: 'issue_date', type: 'date' },
        { label: 'Nơi cấp', key: 'issue_place' }, { label: 'Ngày hết hạn', key: 'expiry_date', type: 'date' }, { label: 'Còn (ngày)', key: 'days_left' },
        { label: 'Tình trạng', value: (x) => STATUS[x.status] }, { label: 'Số tệp', key: 'file_count' }, { label: 'Ghi chú', key: 'note' },
      ], rows);
    }
    const counts = { expiring: 0, expired: 0, valid: 0, noexpiry: 0 };
    for (const d of listDocs({ ...req.query, status: '', days: '' })) counts[d.status]++;
    const { page, size } = H.listParams(req.query);
    res.json({ rows: rows.slice((page - 1) * size, page * size), total: rows.length, page, size, counts });
  });

  /**
   * Tải lên nhiều tệp: tệp đã tải qua /api/files (chưa gắn), tên dạng “mãNV_mãLoại[_phần khác].đuôi”.
   * dry_run = true → chỉ nhận diện. Tệp cùng người, cùng loại trong một lần gộp vào MỘT giấy tờ mới.
   */
  r.post('/documents/bulk', ah(async (req, res) => {
    needSensitive(req);
    const data = validate(req.body, { file_ids: { type: 'array', of: 'int', required: true, label: 'Tệp' }, dry_run: { type: 'bool' } });
    if (!data.file_ids.length) throw badRequest('Chưa chọn tệp');
    if (data.file_ids.length > 300) throw badRequest('Tối đa 300 tệp mỗi lần');
    const files = db.all(`SELECT id, original_name FROM files WHERE id IN (${inList(data.file_ids)}) AND uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL`, ...data.file_ids, req.user.id);
    const types = db.all('SELECT * FROM hrm_doc_types WHERE deleted_at IS NULL AND active = 1');
    const typeByCode = new Map(types.map((t) => [t.code.toUpperCase(), t]));
    const users = db.all(`SELECT id, username, employee_code, full_name FROM users WHERE deleted_at IS NULL`);
    const byCode = new Map();
    for (const u of users) { byCode.set(String(u.username).toUpperCase(), u); if (u.employee_code) byCode.set(String(u.employee_code).toUpperCase(), u); }
    const items = files.map((f) => {
      const base = path.basename(f.original_name, path.extname(f.original_name)).trim();
      const parts = base.split('_').map((s) => s.trim()).filter(Boolean);
      const u = parts[0] ? byCode.get(parts[0].toUpperCase()) : null;
      const t = parts[1] ? typeByCode.get(parts[1].toUpperCase()) : null;
      let error = null;
      if (parts.length < 2) error = 'Tên tệp chưa đúng dạng mãNV_mãLoại';
      else if (!u) error = `Không tìm thấy nhân sự mã ${parts[0]}`;
      else if (!t) error = `Không có loại giấy tờ mã ${parts[1]}`;
      return { file_id: f.id, file_name: f.original_name, user_id: u ? u.id : null, user_name: u ? u.full_name : null, type_id: t ? t.id : null, type_name: t ? t.name : null, has_expiry: t ? !!t.has_expiry : false, error };
    });
    const missing = data.file_ids.filter((id) => !files.some((f) => f.id === id));
    for (const id of missing) items.push({ file_id: id, file_name: `#${id}`, error: 'Tệp không hợp lệ hoặc đã được gắn' });
    const ok = items.filter((x) => !x.error);
    if (data.dry_run) return res.json({ items, matched: ok.length, failed: items.length - ok.length });
    const groups = new Map();
    for (const it of ok) { const k = `${it.user_id}:${it.type_id}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
    const created = [];
    db.tx(() => {
      for (const list of groups.values()) {
        const id = db.insert('hrm_documents', { user_id: list[0].user_id, type_id: list[0].type_id, note: 'Tải lên hàng loạt: bổ sung số hiệu, ngày cấp, ngày hết hạn', hidden_from_self: 0, created_by: req.user.id, created_at: T(), updated_at: T() });
        svc.attachOwn(req.user, list.map((x) => x.file_id), 'hrm_document', id);
        created.push({ id, user_id: list[0].user_id, user_name: list[0].user_name, type_name: list[0].type_name, files: list.length, needs_expiry: list[0].has_expiry });
      }
    });
    audit.log(req, 'hrm.document.bulk', 'hrm_document', null, `Tải lên hàng loạt giấy tờ: ${created.length} giấy tờ từ ${ok.length} tệp`);
    res.json({ items, created, matched: ok.length, failed: items.length - ok.length });
  }));

  r.post('/documents/reminders/run', ah(async (req, res) => {
    needManage(req);
    const out = svc.runDocReminders();
    audit.log(req, 'hrm.document.remind', 'settings', null, `Chạy nhắc giấy tờ: ${out.sent} giấy tờ`);
    res.json(out);
  }));
}

module.exports = { extend, routes };
