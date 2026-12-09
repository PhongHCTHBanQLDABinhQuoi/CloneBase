'use strict';
/**
 * API KHO LƯU TRỮ HỒ SƠ (Chương IV Nghị định 30/2020/NĐ-CP — lập hồ sơ và nộp lưu hồ sơ, tài liệu vào Lưu trữ cơ quan):
 *  hồ sơ có mã hồ sơ, tiêu đề, năm, đơn vị lập, thời hạn bảo quản (vĩnh viễn / số năm), người lập, vị trí lưu (kho/kệ/hộp),
 *  trạng thái (đang lập → đã đóng → đã nộp lưu); đưa văn bản đến/đi/nội bộ vào hồ sơ; mục lục văn bản (tờ số tự tính);
 *  mượn – trả hồ sơ (người mượn, hạn trả, nhắc quá hạn).
 */
const C = require('./constants');
const { ah, validate, badRequest, forbidden, notFound, toInt, sendCsv, now, today, unaccent } = require('../../core/http');
const { fmtD } = require('./routes-incoming');

const KINDS = ['in', 'out', 'internal'];
const pad2 = (n) => String(n).padStart(2, '0');
/** Vị trí lưu: thêm chữ “Kho/kệ/hộp” nếu người nhập chưa ghi. */
const locPart = (w, v) => (v ? (String(v).toLowerCase().startsWith(w.toLowerCase()) ? String(v) : `${w} ${v}`) : '');
const locationText = (f) => [locPart('Kho', f.storage), locPart('kệ', f.shelf), locPart('hộp', f.box)].filter(Boolean).join(', ');

const fileSchema = {
  code: { type: 'string', max: 50, label: 'Mã hồ sơ' },
  title: { type: 'string', required: true, max: 1000, label: 'Tiêu đề hồ sơ' },
  year: { type: 'int', required: true, min: 1900, max: 2200, label: 'Năm hồ sơ' },
  dept_id: { type: 'int', label: 'Đơn vị lập hồ sơ' },
  owner_id: { type: 'int', label: 'Người lập hồ sơ' },
  retention_permanent: { type: 'bool', label: 'Bảo quản vĩnh viễn' },
  retention_years: { type: 'int', min: 1, max: 200, label: 'Thời hạn bảo quản (năm)' },
  storage: { type: 'string', max: 100, label: 'Kho' },
  shelf: { type: 'string', max: 100, label: 'Kệ' },
  box: { type: 'string', max: 100, label: 'Hộp' },
  start_date: { type: 'date', label: 'Ngày bắt đầu' },
  end_date: { type: 'date', label: 'Ngày kết thúc' },
  sheets: { type: 'int', min: 0, max: 100000, label: 'Số tờ' },
  note: { type: 'string', max: 3000, label: 'Ghi chú' },
};

function buildArchiveRoutes(r, ctx, svc) {
  const { db, audit, notify, settings } = ctx;
  const T = () => now();
  r.param('iid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  r.param('lid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));

  const loadFile = (req) => {
    const f = svc.getFile(toInt(req.params.id));
    if (!f) throw notFound('Không tìm thấy hồ sơ');
    if (!svc.canViewFile(req.user, f)) throw forbidden('Bạn không có quyền xem hồ sơ này');
    return f;
  };
  const loadEditable = (req) => {
    const f = loadFile(req);
    if (!svc.canEditFile(req.user, f)) {
      throw forbidden(f.status === 'submitted' ? 'Hồ sơ đã nộp lưu, không sửa được' : f.status === 'closed' ? 'Hồ sơ đã đóng — chỉ người làm công tác lưu trữ được điều chỉnh' : 'Bạn không được sửa hồ sơ này');
    }
    return f;
  };
  const requireArchivist = (req) => { if (!svc.canArchive(req.user)) throw forbidden('Chỉ người làm công tác lưu trữ được thực hiện thao tác này'); };
  const orgName = () => String(settings.get('org.name', '') || svc.cfg().orgCode);
  const orgShort = () => String(settings.get('org.short_name', '') || orgName());
  const retentionText = (f) => (f.retention_permanent ? 'Vĩnh viễn' : f.retention_years ? `${f.retention_years} năm` : '');
  const activeLoan = (fileId) => db.get(`SELECT l.*, u.full_name AS borrower_name FROM doc_archive_loans l LEFT JOIN users u ON u.id = l.borrower_id
                                         WHERE l.file_id = ? AND l.status = 'borrowed' AND l.deleted_at IS NULL`, fileId) || null;
  const histFile = (f, req, text) => svc.hist('archive', f.id, req.user.id, 'archive', text);

  /** Mã hồ sơ tự sinh: <mã đơn vị>.<số thứ tự 2 chữ số> — duy nhất trong năm. */
  function autoCode(year, deptId) {
    const prefix = svc.deptCode(deptId) || svc.cfg().orgCode;
    let n = (db.value('SELECT COUNT(*) FROM doc_archive_files WHERE year = ? AND COALESCE(dept_id, 0) = ?', year, deptId || 0) || 0) + 1;
    let code = `${prefix}.${pad2(n)}`;
    while (db.get('SELECT 1 FROM doc_archive_files WHERE year = ? AND code = ? AND deleted_at IS NULL', year, code)) { n += 1; code = `${prefix}.${pad2(n)}`; }
    return code;
  }
  function normRetention(data, cur = {}) {
    const perm = data.retention_permanent !== undefined ? data.retention_permanent : cur.retention_permanent;
    if (perm) { data.retention_permanent = 1; data.retention_years = null; return; }
    const yrs = data.retention_years !== undefined ? data.retention_years : cur.retention_years;
    if (!yrs) throw badRequest('Chọn thời hạn bảo quản: vĩnh viễn hoặc số năm');
    data.retention_permanent = 0;
  }

  // ------------------------------------------------------------ Thông tin văn bản trong hồ sơ (che văn bản mật nếu không có quyền)
  function docInfo(user, kind, id) {
    if (kind === 'in') {
      const d = db.get('SELECT * FROM doc_incoming WHERE id = ?', id);
      if (!d) return null;
      const can = !d.deleted_at && svc.canViewIn(user, d);
      return {
        label: `Văn bản đến số ${d.number}/${d.year}`, symbol: d.symbol || '', date: d.doc_date || d.received_date, author: d.issuer,
        summary: svc.isSecret(d) && !can ? '(Văn bản mật)' : `${(C.TYPE[d.type_code] || {}).name || ''}${d.summary ? `: ${d.summary}` : ''}`,
        pages: d.pages || null, can_view: can, link: `/docs/incoming/${d.id}`, deleted: !!d.deleted_at,
      };
    }
    if (kind === 'out') {
      const d = db.get('SELECT * FROM doc_outgoing WHERE id = ?', id);
      if (!d) return null;
      const can = !d.deleted_at && svc.canViewOut(user, d);
      return {
        label: d.symbol ? `Văn bản đi số ${d.symbol}` : `Văn bản đi #${d.id}`, symbol: d.symbol || '', date: d.issued_date, author: orgName(), author_short: orgShort(),
        summary: svc.isSecret(d) && !can ? '(Văn bản mật)' : `${(C.TYPE[d.type_code] || {}).name || ''}: ${d.summary}`,
        pages: null, can_view: can, link: `/docs/outgoing/${d.id}`, deleted: !!d.deleted_at,
      };
    }
    const d = db.get('SELECT * FROM doc_internal WHERE id = ?', id);
    if (!d) return null;
    const can = !d.deleted_at && svc.canViewInt(user, d);
    return {
      label: d.symbol ? `Văn bản nội bộ số ${d.symbol}` : `Văn bản nội bộ #${d.id}`, symbol: d.symbol || '', date: d.issued_date, author: orgName(), author_short: orgShort(),
      summary: `${(C.TYPE[d.type_code] || {}).name || ''}: ${d.summary}`, pages: null, can_view: can, link: `/docs/internal/${d.id}`, deleted: !!d.deleted_at,
    };
  }
  /** Mục lục văn bản trong hồ sơ: STT, số ký hiệu, ngày, tác giả, trích yếu, tờ số, ghi chú. */
  function itemRows(user, fileId) {
    const items = db.all('SELECT * FROM doc_archive_items WHERE file_id = ? AND deleted_at IS NULL ORDER BY sort_order, id', fileId);
    let sheet = 1;
    return items.map((it, i) => {
      const info = docInfo(user, it.doc_kind, it.doc_id) || { label: '(Không tìm thấy văn bản)', summary: '', can_view: false };
      const pages = it.pages || info.pages || null;
      const sheets = pages ? (pages > 1 ? `${sheet}-${sheet + pages - 1}` : `${sheet}`) : '';
      if (pages) sheet += pages;
      return {
        ...info, id: it.id, stt: i + 1, doc_kind: it.doc_kind, doc_id: it.doc_id, kind_name: C.DOC_KIND[it.doc_kind], pages, sheets, note: it.note,
        item_pages: it.pages, link: info.can_view ? info.link : null,
      };
    });
  }
  function fileRow(f, user) {
    const loan = activeLoan(f.id);
    return {
      ...f, search_text: undefined, retention_text: retentionText(f),
      dept_name: f.dept_id ? (svc.dept(f.dept_id) || {}).name || '' : '', owner_name: svc.nameOf(f.owner_id),
      item_count: db.value('SELECT COUNT(*) FROM doc_archive_items WHERE file_id = ? AND deleted_at IS NULL', f.id) || 0,
      loan: loan ? { id: loan.id, borrower_id: loan.borrower_id, borrower_name: loan.borrower_name, due_date: loan.due_date, overdue: loan.due_date < today() } : null,
      can_edit: svc.canEditFile(user, f),
    };
  }

  // ------------------------------------------------------------ Danh sách, cây theo năm/trạng thái
  function listQuery(user, q) {
    const where = ['f.deleted_at IS NULL']; const params = [];
    const v = svc.fileVisibleWhere(user, 'f');
    where.push(v.where); params.push(...v.params);
    if (q.year) { where.push('f.year = ?'); params.push(toInt(q.year)); }
    if (q.status && C.ARCHIVE_STATUS[q.status]) { where.push('f.status = ?'); params.push(String(q.status)); }
    if (q.dept_id) { where.push('f.dept_id = ?'); params.push(toInt(q.dept_id)); }
    if (q.mine === '1') { where.push('(f.owner_id = ? OR f.created_by = ?)'); params.push(user.id, user.id); }
    if (q.loan === 'borrowed') where.push(`EXISTS (SELECT 1 FROM doc_archive_loans l WHERE l.file_id = f.id AND l.status = 'borrowed' AND l.deleted_at IS NULL)`);
    if (q.loan === 'overdue') { where.push(`EXISTS (SELECT 1 FROM doc_archive_loans l WHERE l.file_id = f.id AND l.status = 'borrowed' AND l.deleted_at IS NULL AND l.due_date < ?)`); params.push(today()); }
    if (q.q) for (const w of unaccent(q.q).split(/\s+/).filter(Boolean).slice(0, 8)) { where.push('f.search_text LIKE ?'); params.push(`%${w}%`); }
    return { where: where.join(' AND '), params };
  }
  r.get('/archive', (req, res) => {
    const { where, params } = listQuery(req.user, req.query);
    const rows = db.all(`SELECT f.* FROM doc_archive_files f WHERE ${where} ORDER BY f.year DESC, f.code, f.id LIMIT 2000`, ...params).map((f) => fileRow(f, req.user));
    if (['csv', 'xlsx'].includes(req.query.format)) {
      return sendCsv(res, `danh-muc-ho-so-${req.query.year || 'tat-ca'}.csv`, [
        { label: 'Số và ký hiệu hồ sơ', key: 'code' }, { label: 'Tên đề mục và tiêu đề hồ sơ', key: 'title' }, { label: 'Năm', key: 'year' },
        { label: 'Thời hạn bảo quản', key: 'retention_text' }, { label: 'Đơn vị lập', key: 'dept_name' }, { label: 'Người lập hồ sơ', key: 'owner_name' },
        { label: 'Số văn bản', key: 'item_count' }, { label: 'Số tờ', key: 'sheets' },
        { label: 'Vị trí lưu', value: (f) => locationText(f) },
        { label: 'Trạng thái', value: (f) => C.ARCHIVE_STATUS[f.status] }, { label: 'Ghi chú', key: 'note' },
      ], rows);
    }
    res.json(rows);
  });
  r.get('/archive/tree', (req, res) => {
    const v = svc.fileVisibleWhere(req.user, 'f');
    const rows = db.all(`SELECT f.year, f.status, COUNT(*) AS c FROM doc_archive_files f WHERE f.deleted_at IS NULL AND ${v.where} GROUP BY f.year, f.status ORDER BY f.year DESC`, ...v.params);
    const years = new Map();
    for (const x of rows) {
      if (!years.has(x.year)) years.set(x.year, { year: x.year, total: 0, open: 0, closed: 0, submitted: 0 });
      const y = years.get(x.year); y.total += x.c; y[x.status] = (y[x.status] || 0) + x.c;
    }
    const loans = db.value(`SELECT COUNT(*) FROM doc_archive_loans l JOIN doc_archive_files f ON f.id = l.file_id AND f.deleted_at IS NULL
                            WHERE l.deleted_at IS NULL AND l.status = 'borrowed' AND ${v.where}`, ...v.params) || 0;
    const overdue = db.value(`SELECT COUNT(*) FROM doc_archive_loans l JOIN doc_archive_files f ON f.id = l.file_id AND f.deleted_at IS NULL
                              WHERE l.deleted_at IS NULL AND l.status = 'borrowed' AND l.due_date < ? AND ${v.where}`, today(), ...v.params) || 0;
    res.json({ years: [...years.values()], loans, overdue, can_manage: svc.canArchive(req.user) });
  });

  // ------------------------------------------------------------ Mượn – trả (danh sách)
  r.get('/archive/loans', (req, res) => {
    const manage = svc.canArchive(req.user);
    const where = ['l.deleted_at IS NULL', 'f.deleted_at IS NULL']; const params = [];
    if (!manage || req.query.mine === '1') { where.push('l.borrower_id = ?'); params.push(req.user.id); }
    const st = String(req.query.status || 'borrowed');
    if (st === 'borrowed') where.push(`l.status = 'borrowed'`);
    else if (st === 'overdue') { where.push(`l.status = 'borrowed' AND l.due_date < ?`); params.push(today()); }
    else if (st === 'returned') where.push(`l.status = 'returned'`);
    const rows = db.all(`SELECT l.*, f.code, f.title, f.year, u.full_name AS borrower_name, lb.full_name AS lent_by_name, rb.full_name AS received_by_name
                         FROM doc_archive_loans l JOIN doc_archive_files f ON f.id = l.file_id LEFT JOIN users u ON u.id = l.borrower_id
                         LEFT JOIN users lb ON lb.id = l.lent_by LEFT JOIN users rb ON rb.id = l.received_by
                         WHERE ${where.join(' AND ')} ORDER BY CASE l.status WHEN 'borrowed' THEN 0 ELSE 1 END, l.due_date, l.id DESC LIMIT 1000`, ...params);
    const td = today();
    res.json(rows.map((l) => ({ ...l, overdue: l.status === 'borrowed' && l.due_date < td })));
  });

  /** Văn bản có thể đưa vào hồ sơ (người dùng xem được, chưa thuộc hồ sơ nào; văn bản đi/nội bộ phải đã ban hành). */
  r.get('/archive/doc-options', (req, res) => {
    const kind = String(req.query.kind || 'in');
    if (!KINDS.includes(kind)) throw badRequest('Loại văn bản không hợp lệ');
    const words = unaccent(req.query.q || '').split(/\s+/).filter(Boolean).slice(0, 6);
    const year = toInt(req.query.year);
    const notFiled = (a) => `NOT EXISTS (SELECT 1 FROM doc_archive_items x WHERE x.doc_kind = ? AND x.doc_id = ${a}.id AND x.deleted_at IS NULL)`;
    const tail = [kind, ...words.map((w) => `%${w}%`), ...(year ? [year] : [])];
    let rows = [];
    if (kind === 'in') {
      const v = svc.inVisibleWhere(req.user, 'i');
      const where = [`i.deleted_at IS NULL`, v.where, notFiled('i'), ...words.map(() => 'i.search_text LIKE ?')];
      if (year) where.push('i.year = ?');
      rows = db.all(`SELECT i.* FROM doc_incoming i WHERE ${where.join(' AND ')} ORDER BY i.year DESC, i.number DESC LIMIT 100`, ...v.params, ...tail)
        .map((d) => ({ id: d.id, label: `Số đến ${d.number}/${d.year}${d.symbol ? `, ${d.symbol}` : ''}, ${d.issuer}${svc.isSecret(d) ? ' (văn bản mật)' : `: ${String(d.summary).slice(0, 100)}`}`, pages: d.pages }));
    } else if (kind === 'out') {
      const v = svc.outVisibleWhere(req.user, 'o');
      const where = [`o.deleted_at IS NULL`, `o.status = 'issued'`, v.where, notFiled('o'), ...words.map(() => 'o.search_text LIKE ?')];
      if (year) where.push('o.year = ?');
      rows = db.all(`SELECT o.* FROM doc_outgoing o WHERE ${where.join(' AND ')} ORDER BY o.issued_date DESC, o.id DESC LIMIT 100`, ...v.params, ...tail)
        .map((d) => ({ id: d.id, label: `${d.symbol} ngày ${fmtD(d.issued_date)}${svc.isSecret(d) ? ' (văn bản mật)' : `: ${String(d.summary).slice(0, 100)}`}` }));
    } else {
      const v = svc.intVisibleWhere(req.user, 'n');
      const where = [`n.deleted_at IS NULL`, `n.status = 'issued'`, v.where, notFiled('n'), ...words.map(() => 'n.search_text LIKE ?')];
      if (year) where.push('n.year = ?');
      rows = db.all(`SELECT n.* FROM doc_internal n WHERE ${where.join(' AND ')} ORDER BY n.issued_date DESC, n.id DESC LIMIT 100`, ...v.params, ...tail)
        .map((d) => ({ id: d.id, label: `${d.symbol} ngày ${fmtD(d.issued_date)}: ${String(d.summary).slice(0, 100)}` }));
    }
    res.json(rows);
  });

  /** Hồ sơ chứa một văn bản + các hồ sơ đang lập người dùng được thêm vào (dùng ở trang chi tiết văn bản). */
  r.get('/archive/by-doc', (req, res) => {
    const kind = String(req.query.kind || '');
    const id = toInt(req.query.id);
    if (!KINDS.includes(kind) || !id) throw badRequest('Tham số không hợp lệ');
    const info = docInfo(req.user, kind, id);
    if (!info || !info.can_view) throw forbidden('Bạn không có quyền xem văn bản này');
    const f = svc.fileOfDoc(kind, id);
    const v = svc.fileVisibleWhere(req.user, 'f');
    const open = f ? [] : db.all(`SELECT f.* FROM doc_archive_files f WHERE f.deleted_at IS NULL AND f.status <> 'submitted' AND ${v.where}
                                  ORDER BY f.year DESC, f.code LIMIT 300`, ...v.params).filter((x) => svc.canEditFile(req.user, x))
      .map((x) => ({ id: x.id, code: x.code, title: x.title, year: x.year, status: x.status }));
    res.json({ file: f ? { ...f, can_view: svc.canViewFile(req.user, f) } : null, open_files: open });
  });

  // ------------------------------------------------------------ Tạo, xem, sửa hồ sơ
  r.post('/archive', ah(async (req, res) => {
    const me = req.user;
    const data = validate({ year: Number(today().slice(0, 4)), ...req.body }, fileSchema);
    const manage = svc.canArchive(me);
    data.owner_id = data.owner_id || me.id;
    data.dept_id = data.dept_id || me.department_id || null;
    if (!manage) {
      if (data.owner_id !== me.id) throw forbidden('Bạn chỉ lập hồ sơ do mình phụ trách');
      const allowed = svc.uniq([me.department_id, ...(me.managedDeptIds || [])]);
      if (data.dept_id && !allowed.includes(data.dept_id)) throw forbidden('Bạn chỉ lập hồ sơ cho đơn vị mình');
    }
    if (data.dept_id && !svc.dept(data.dept_id)) throw badRequest('Đơn vị lập hồ sơ không hợp lệ');
    if (!db.get(`SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL`, data.owner_id)) throw badRequest('Người lập hồ sơ không hợp lệ');
    normRetention(data);
    if (data.start_date && data.end_date && data.start_date > data.end_date) throw badRequest('Ngày bắt đầu phải trước ngày kết thúc');
    const t = T();
    const id = db.tx(() => {
      const code = (data.code || '').trim() || autoCode(data.year, data.dept_id);
      if (db.get('SELECT 1 FROM doc_archive_files WHERE year = ? AND code = ? AND deleted_at IS NULL', data.year, code)) throw badRequest(`Mã hồ sơ ${code} đã có trong năm ${data.year}`);
      const newId = db.insert('doc_archive_files', { ...data, code, status: 'open', created_by: me.id, created_at: t, updated_at: t });
      svc.refreshSearchFile(newId);
      svc.hist('archive', newId, me.id, 'create', `lập hồ sơ ${code}`);
      return newId;
    });
    const f = svc.getFile(id);
    audit.log(req, 'doc_archive.create', 'doc_archive_file', id, `Lập hồ sơ ${f.code}: ${f.title}`.slice(0, 500));
    res.json({ id, code: f.code });
  }));

  r.get('/archive/:id', (req, res) => {
    const f = loadFile(req);
    const me = req.user;
    const out = fileRow(f, me);
    out.items = itemRows(me, f.id);
    out.loans = db.all(`SELECT l.*, u.full_name AS borrower_name, lb.full_name AS lent_by_name, rb.full_name AS received_by_name
                        FROM doc_archive_loans l LEFT JOIN users u ON u.id = l.borrower_id LEFT JOIN users lb ON lb.id = l.lent_by
                        LEFT JOIN users rb ON rb.id = l.received_by WHERE l.file_id = ? AND l.deleted_at IS NULL ORDER BY l.id DESC`, f.id)
      .map((l) => ({ ...l, overdue: l.status === 'borrowed' && l.due_date < today() }));
    out.history = svc.history('archive', f.id);
    out.total_pages = out.items.reduce((s, x) => s + (x.pages || 0), 0);
    out.org_name = orgName();
    out.parent_org = String(settings.get('org.parent', '') || '');
    const manage = svc.canArchive(me);
    const owner = f.owner_id === me.id || f.created_by === me.id;
    out.perm = {
      edit: svc.canEditFile(me, f), items: svc.canEditFile(me, f),
      close: f.status === 'open' && (manage || owner), reopen: f.status === 'closed' && manage, submit: f.status === 'closed' && manage,
      remove: f.status === 'open' && (manage || owner) && !out.items.length && !out.loans.length,
      lend: manage && !out.loan, giveBack: manage && !!out.loan, manage,
    };
    res.json(out);
  });

  r.put('/archive/:id', ah(async (req, res) => {
    const f = loadEditable(req);
    const me = req.user;
    const data = validate(req.body, fileSchema, { partial: true });
    const manage = svc.canArchive(me);
    if (!manage) {
      if (data.owner_id && data.owner_id !== f.owner_id) throw forbidden('Chỉ người làm công tác lưu trữ được đổi người lập hồ sơ');
      const allowed = svc.uniq([me.department_id, ...(me.managedDeptIds || []), f.dept_id]);
      if (data.dept_id && !allowed.includes(data.dept_id)) throw forbidden('Bạn chỉ lập hồ sơ cho đơn vị mình');
    }
    if (data.code !== undefined) data.code = (data.code || '').trim() || f.code;
    const year = data.year !== undefined ? data.year : f.year;
    const code = data.code !== undefined ? data.code : f.code;
    if ((year !== f.year || code !== f.code) && db.get('SELECT 1 FROM doc_archive_files WHERE year = ? AND code = ? AND id <> ? AND deleted_at IS NULL', year, code, f.id)) {
      throw badRequest(`Mã hồ sơ ${code} đã có trong năm ${year}`);
    }
    if (data.retention_permanent !== undefined || data.retention_years !== undefined) normRetention(data, f);
    const sd = data.start_date !== undefined ? data.start_date : f.start_date;
    const ed = data.end_date !== undefined ? data.end_date : f.end_date;
    if (sd && ed && sd > ed) throw badRequest('Ngày bắt đầu phải trước ngày kết thúc');
    const changed = Object.keys(data).filter((k) => String(data[k] ?? '') !== String(f[k] ?? ''));
    db.tx(() => {
      db.update('doc_archive_files', f.id, { ...data, updated_at: T() });
      svc.refreshSearchFile(f.id);
      if (changed.length) histFile(f, req, `sửa thông tin hồ sơ (${changed.join(', ')})`);
    });
    audit.log(req, 'doc_archive.update', 'doc_archive_file', f.id, `Sửa hồ sơ ${f.code}`, data);
    res.json({ ok: true });
  }));

  r.delete('/archive/:id', ah(async (req, res) => {
    const f = loadFile(req);
    const owner = f.owner_id === req.user.id || f.created_by === req.user.id;
    if (f.status !== 'open' || !(svc.canArchive(req.user) || owner)) throw forbidden('Chỉ xóa được hồ sơ đang lập của mình');
    if (db.value('SELECT COUNT(*) FROM doc_archive_items WHERE file_id = ? AND deleted_at IS NULL', f.id)) throw badRequest('Hồ sơ đã có văn bản — bỏ văn bản ra khỏi hồ sơ trước khi xóa');
    if (db.value('SELECT COUNT(*) FROM doc_archive_loans WHERE file_id = ? AND deleted_at IS NULL', f.id)) throw badRequest('Hồ sơ đã có lịch sử mượn – trả, không xóa được');
    db.update('doc_archive_files', f.id, { deleted_at: T(), updated_at: T() });
    histFile(f, req, 'xóa hồ sơ');
    audit.log(req, 'doc_archive.delete', 'doc_archive_file', f.id, `Xóa hồ sơ ${f.code}: ${f.title}`.slice(0, 500));
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Đóng, mở lại, nộp lưu
  r.post('/archive/:id/close', ah(async (req, res) => {
    const f = loadFile(req);
    const owner = f.owner_id === req.user.id || f.created_by === req.user.id;
    if (f.status !== 'open') throw badRequest('Hồ sơ không ở trạng thái đang lập');
    if (!(svc.canArchive(req.user) || owner)) throw forbidden('Chỉ người lập hồ sơ hoặc người làm công tác lưu trữ được đóng hồ sơ');
    const items = itemRows(req.user, f.id);
    if (!items.length) throw badRequest('Hồ sơ chưa có văn bản nào');
    const dates = items.map((x) => x.date).filter(Boolean).sort();
    const pages = items.reduce((s, x) => s + (x.pages || 0), 0);
    const t = T();
    db.tx(() => {
      db.update('doc_archive_files', f.id, {
        status: 'closed', closed_at: t, closed_by: req.user.id, updated_at: t,
        start_date: f.start_date || dates[0] || null, end_date: f.end_date || dates[dates.length - 1] || null, sheets: f.sheets || pages || null,
      });
      histFile(f, req, `đóng hồ sơ (${items.length} văn bản${pages ? `, ${pages} tờ` : ''})`);
    });
    audit.log(req, 'doc_archive.close', 'doc_archive_file', f.id, `Đóng hồ sơ ${f.code}`);
    res.json({ ok: true });
  }));
  r.post('/archive/:id/reopen', ah(async (req, res) => {
    const f = loadFile(req);
    requireArchivist(req);
    if (f.status !== 'closed') throw badRequest('Chỉ mở lại được hồ sơ đã đóng (chưa nộp lưu)');
    const { note } = validate(req.body, { note: { type: 'string', required: true, max: 1000, label: 'Lý do mở lại' } });
    db.tx(() => {
      db.update('doc_archive_files', f.id, { status: 'open', closed_at: null, closed_by: null, updated_at: T() });
      histFile(f, req, `mở lại hồ sơ: ${note}`);
    });
    audit.log(req, 'doc_archive.reopen', 'doc_archive_file', f.id, `Mở lại hồ sơ ${f.code}`, { note });
    res.json({ ok: true });
  }));
  r.post('/archive/:id/submit', ah(async (req, res) => {
    const f = loadFile(req);
    requireArchivist(req);
    if (f.status !== 'closed') throw badRequest('Chỉ nhận nộp lưu hồ sơ đã đóng');
    const v = validate(req.body, { storage: fileSchema.storage, shelf: fileSchema.shelf, box: fileSchema.box, note: fileSchema.note }, { partial: true });
    const storage = v.storage !== undefined ? v.storage : f.storage;
    if (!storage) throw badRequest('Nhập vị trí lưu (kho) khi nhận nộp lưu');
    const t = T();
    db.tx(() => {
      db.update('doc_archive_files', f.id, { ...v, status: 'submitted', submitted_at: t, submitted_by: req.user.id, updated_at: t });
      svc.refreshSearchFile(f.id);
      const loc = locationText({ storage, shelf: v.shelf ?? f.shelf, box: v.box ?? f.box });
      histFile(f, req, `nhận nộp lưu vào lưu trữ cơ quan (${loc})`);
    });
    notify.send([f.owner_id, f.created_by], {
      type: 'doc.archive', title: `Hồ sơ ${f.code} đã được nhận nộp lưu`, body: f.title.slice(0, 200),
      link: `/docs/archive/${f.id}`, entity: 'doc_archive_file', entityId: f.id, actorId: req.user.id,
    });
    audit.log(req, 'doc_archive.submit', 'doc_archive_file', f.id, `Nhận nộp lưu hồ sơ ${f.code}`, v);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Văn bản trong hồ sơ
  r.post('/archive/:id/items', ah(async (req, res) => {
    const f = loadEditable(req);
    const v = validate(req.body, {
      doc_kind: { type: 'enum', values: KINDS, required: true, label: 'Loại văn bản' },
      doc_id: { type: 'int', required: true, label: 'Văn bản' },
      pages: { type: 'int', min: 1, max: 100000, label: 'Số tờ' }, note: { type: 'string', max: 1000, label: 'Ghi chú' },
    });
    const info = docInfo(req.user, v.doc_kind, v.doc_id);
    if (!info || info.deleted || !info.can_view) throw badRequest('Văn bản không tồn tại hoặc bạn không có quyền xem');
    if (v.doc_kind === 'out' && db.value('SELECT status FROM doc_outgoing WHERE id = ?', v.doc_id) !== 'issued') throw badRequest('Chỉ đưa vào hồ sơ văn bản đi đã phát hành');
    if (v.doc_kind === 'internal' && db.value('SELECT status FROM doc_internal WHERE id = ?', v.doc_id) !== 'issued') throw badRequest('Chỉ đưa vào hồ sơ văn bản nội bộ đã ban hành');
    const ex = svc.fileOfDoc(v.doc_kind, v.doc_id);
    if (ex) throw badRequest(`Văn bản đã thuộc hồ sơ ${ex.code} (năm ${ex.year})`);
    const t = T();
    const id = db.tx(() => {
      const so = (db.value('SELECT MAX(sort_order) FROM doc_archive_items WHERE file_id = ? AND deleted_at IS NULL', f.id) || 0) + 1;
      const newId = db.insert('doc_archive_items', { file_id: f.id, doc_kind: v.doc_kind, doc_id: v.doc_id, sort_order: so, pages: v.pages || null, note: v.note || null, created_by: req.user.id, created_at: t, updated_at: t });
      histFile(f, req, `thêm ${info.label}`);
      svc.hist(v.doc_kind, v.doc_id, req.user.id, 'archive', `đưa vào hồ sơ ${f.code}: ${f.title}`);
      return newId;
    });
    audit.log(req, 'doc_archive.add_item', 'doc_archive_file', f.id, `Thêm ${info.label} vào hồ sơ ${f.code}`, { kind: v.doc_kind, doc_id: v.doc_id });
    res.json({ id });
  }));
  const loadItem = (req, f) => {
    const it = db.get('SELECT * FROM doc_archive_items WHERE id = ? AND file_id = ? AND deleted_at IS NULL', toInt(req.params.iid), f.id);
    if (!it) throw notFound('Không tìm thấy văn bản trong hồ sơ');
    return it;
  };
  r.put('/archive/:id/items/:iid', ah(async (req, res) => {
    const f = loadEditable(req);
    const it = loadItem(req, f);
    const v = validate(req.body, { pages: { type: 'int', min: 1, max: 100000, label: 'Số tờ' }, note: { type: 'string', max: 1000, label: 'Ghi chú' } }, { partial: true });
    db.update('doc_archive_items', it.id, { ...v, updated_at: T() });
    audit.log(req, 'doc_archive.update_item', 'doc_archive_file', f.id, `Sửa mục văn bản trong hồ sơ ${f.code}`, v);
    res.json({ ok: true });
  }));
  r.post('/archive/:id/items/:iid/move', ah(async (req, res) => {
    const f = loadEditable(req);
    const it = loadItem(req, f);
    const dir = (req.body || {}).dir === 'up' ? 'up' : 'down';
    db.tx(() => {
      const list = db.all('SELECT id FROM doc_archive_items WHERE file_id = ? AND deleted_at IS NULL ORDER BY sort_order, id', f.id).map((x) => x.id);
      const i = list.indexOf(it.id);
      const j = dir === 'up' ? i - 1 : i + 1;
      if (i < 0 || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      list.forEach((id, k) => db.run('UPDATE doc_archive_items SET sort_order = ? WHERE id = ?', k + 1, id));
    });
    audit.log(req, 'doc_archive.move_item', 'doc_archive_file', f.id, `Sắp xếp mục lục hồ sơ ${f.code}`);
    res.json({ ok: true });
  }));
  r.delete('/archive/:id/items/:iid', ah(async (req, res) => {
    const f = loadEditable(req);
    const it = loadItem(req, f);
    const info = docInfo(req.user, it.doc_kind, it.doc_id) || { label: 'văn bản' };
    db.tx(() => {
      db.update('doc_archive_items', it.id, { deleted_at: T(), updated_at: T() });
      histFile(f, req, `bỏ ${info.label} ra khỏi hồ sơ`);
      svc.hist(it.doc_kind, it.doc_id, req.user.id, 'archive', `bỏ ra khỏi hồ sơ ${f.code}`);
    });
    audit.log(req, 'doc_archive.remove_item', 'doc_archive_file', f.id, `Bỏ ${info.label} khỏi hồ sơ ${f.code}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Mượn – trả hồ sơ
  r.post('/archive/:id/loans', ah(async (req, res) => {
    const f = loadFile(req);
    requireArchivist(req);
    const v = validate(req.body, {
      borrower_id: { type: 'int', required: true, label: 'Người mượn' }, purpose: { type: 'string', max: 1000, label: 'Mục đích mượn' },
      borrowed_at: { type: 'date', label: 'Ngày mượn' }, due_date: { type: 'date', required: true, label: 'Hạn trả' },
    });
    const borrowed = v.borrowed_at || today();
    if (borrowed > today()) throw badRequest('Ngày mượn không được sau ngày hôm nay');
    if (v.due_date < borrowed) throw badRequest('Hạn trả phải từ ngày mượn trở đi');
    if (!db.get(`SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'`, v.borrower_id)) throw badRequest('Người mượn không hợp lệ');
    const t = T();
    const id = db.tx(() => {
      if (activeLoan(f.id)) throw badRequest('Hồ sơ đang được cho mượn, chưa trả');
      const newId = db.insert('doc_archive_loans', {
        file_id: f.id, borrower_id: v.borrower_id, purpose: v.purpose || null, borrowed_at: borrowed, due_date: v.due_date,
        status: 'borrowed', lent_by: req.user.id, created_by: req.user.id, created_at: t, updated_at: t,
      });
      histFile(f, req, `cho ${svc.nameOf(v.borrower_id)} mượn, hạn trả ${fmtD(v.due_date)}${v.purpose ? ` (${v.purpose})` : ''}`);
      return newId;
    });
    notify.send([v.borrower_id], {
      type: 'doc.loan', title: `Bạn mượn hồ sơ ${f.code}: ${f.title}`.slice(0, 300), body: `Hạn trả ${fmtD(v.due_date)}`,
      link: `/docs/archive/${f.id}`, entity: 'doc_archive_file', entityId: f.id, actorId: req.user.id,
    });
    audit.log(req, 'doc_archive.lend', 'doc_archive_file', f.id, `Cho mượn hồ sơ ${f.code}`, { borrower_id: v.borrower_id, due_date: v.due_date });
    res.json({ id });
  }));
  const loadLoan = (req, f) => {
    const l = db.get('SELECT * FROM doc_archive_loans WHERE id = ? AND file_id = ? AND deleted_at IS NULL', toInt(req.params.lid), f.id);
    if (!l) throw notFound('Không tìm thấy phiếu mượn');
    return l;
  };
  r.post('/archive/:id/loans/:lid/return', ah(async (req, res) => {
    const f = loadFile(req);
    requireArchivist(req);
    const l = loadLoan(req, f);
    if (l.status !== 'borrowed') throw badRequest('Hồ sơ đã được trả');
    const v = validate(req.body, { returned_at: { type: 'date', label: 'Ngày trả' }, note: { type: 'string', max: 1000, label: 'Ghi chú' } });
    const ret = v.returned_at || today();
    if (ret < l.borrowed_at) throw badRequest('Ngày trả không được trước ngày mượn');
    if (ret > today()) throw badRequest('Ngày trả không được sau ngày hôm nay');
    db.tx(() => {
      db.update('doc_archive_loans', l.id, { status: 'returned', returned_at: ret, received_by: req.user.id, return_note: v.note || null, updated_at: T() });
      histFile(f, req, `nhận lại hồ sơ từ ${svc.nameOf(l.borrower_id)}${ret > l.due_date ? ' (trả trễ hạn)' : ''}`);
    });
    audit.log(req, 'doc_archive.return', 'doc_archive_file', f.id, `Nhận trả hồ sơ ${f.code}`, { loan_id: l.id, returned_at: ret });
    res.json({ ok: true });
  }));
  r.post('/archive/:id/loans/:lid/remind', ah(async (req, res) => {
    const f = loadFile(req);
    requireArchivist(req);
    const l = loadLoan(req, f);
    if (l.status !== 'borrowed') throw badRequest('Hồ sơ đã được trả');
    const overdue = l.due_date < today();
    notify.send([l.borrower_id], {
      type: overdue ? 'doc.loan_overdue' : 'doc.loan_due', title: `${overdue ? 'Quá hạn trả hồ sơ' : 'Nhắc trả hồ sơ'}: ${f.code} ${f.title}`.slice(0, 300),
      body: `Hạn trả ${fmtD(l.due_date)}`, link: `/docs/archive/${f.id}`, entity: 'doc_archive_file', entityId: f.id, actorId: req.user.id,
    });
    db.run('UPDATE doc_archive_loans SET reminded_on = ? WHERE id = ?', today(), l.id);
    audit.log(req, 'doc_archive.remind', 'doc_archive_file', f.id, `Nhắc trả hồ sơ ${f.code}`, { loan_id: l.id });
    res.json({ ok: true });
  }));
}

module.exports = { buildArchiveRoutes };
