'use strict';
/**
 * API VĂN BẢN NỘI BỘ (quyết định, thông báo, kế hoạch, báo cáo nội bộ…):
 *  dự thảo → trình cấp số → văn thư cấp số theo SỔ RIÊNG (giao dịch BEGIN IMMEDIATE + chỉ mục duy nhất, không trùng số)
 *  → ban hành tới phòng/cá nhân → người nhận đọc, xác nhận đã đọc; theo dõi ai chưa đọc, nhắc đọc.
 *  Sửa sau ban hành: bắt buộc lý do, lưu phiên bản cũ (doc_versions, doc_kind = 'internal').
 */
const C = require('./constants');
const { ah, validate, badRequest, forbidden, notFound, toInt, sendCsv, now, today, unaccent } = require('../../core/http');
const { fmtD } = require('./routes-incoming');
const { checkReservationForDoc } = require('./routes-numbers');

const P = C.PERM;
const KIND = 'internal';

const intSchema = {
  book_id: { type: 'int', required: true, label: 'Sổ văn bản' },
  type_code: { type: 'enum', values: C.OUT_TYPE_CODES, required: true, label: 'Loại văn bản' },
  summary: { type: 'string', required: true, max: 3000, label: 'Trích yếu' },
  content: { type: 'string', max: 100000, trim: false, label: 'Nội dung' },
  dept_id: { type: 'int', required: true, label: 'Đơn vị soạn thảo' },
  signer_id: { type: 'int', label: 'Người ký' },
  urgency: { type: 'enum', values: Object.keys(C.URGENCY), label: 'Độ khẩn' },
  require_confirm: { type: 'bool', label: 'Yêu cầu xác nhận đã đọc' },
  read_deadline: { type: 'date', label: 'Hạn đọc' },
  effective_date: { type: 'date', label: 'Ngày hiệu lực' },
  expiry_date: { type: 'date', label: 'Ngày hết hiệu lực' },
  note: { type: 'string', max: 3000, label: 'Ghi chú' },
};
/** Nhãn trường dùng cho lịch sử sửa đổi. */
const FIELD_LABEL = {
  summary: 'Trích yếu', content: 'Nội dung', signer_id: 'Người ký', urgency: 'Độ khẩn', require_confirm: 'Yêu cầu xác nhận đã đọc',
  read_deadline: 'Hạn đọc', effective_date: 'Ngày hiệu lực', note: 'Ghi chú', issued_date: 'Ngày ban hành',
  recipients: 'Nơi nhận', files: 'Tệp đính kèm thêm',
};
const AMEND_FIELDS = ['summary', 'content', 'signer_id', 'urgency', 'require_confirm', 'read_deadline', 'effective_date', 'note', 'issued_date'];

function buildInternalRoutes(r, ctx, svc) {
  const { db, rbac, audit, notify, files, settings } = ctx;
  const T = () => now();
  r.param('bid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));

  const loadInt = (req) => {
    const d = svc.getInt(toInt(req.params.id));
    if (!d) throw notFound('Không tìm thấy văn bản nội bộ');
    if (!svc.canViewInt(req.user, d)) throw forbidden('Bạn không có quyền xem văn bản này');
    return d;
  };
  const notifyInt = (d, ids, title, body, actorId) => notify.send(ids, {
    type: 'doc.internal', title: `${title}: ${svc.intTitle(d)}`.slice(0, 300), body,
    link: `/docs/internal/${d.id}`, entity: 'doc_internal', entityId: d.id, actorId,
  });
  const fileCount = (id) => db.value(`SELECT COUNT(*) FROM files WHERE entity = 'doc_internal' AND entity_id = ? AND deleted_at IS NULL`, id) || 0;
  const recipientRows = (id) => db.all('SELECT user_id, dept_id FROM doc_internal_recipients WHERE doc_id = ?', id);
  function setRecipients(docId, userIds, deptIds) {
    db.run('DELETE FROM doc_internal_recipients WHERE doc_id = ?', docId);
    for (const u of svc.uniq(userIds)) db.run('INSERT INTO doc_internal_recipients (doc_id, user_id) VALUES (?, ?)', docId, u);
    for (const dep of svc.uniq(deptIds)) db.run('INSERT INTO doc_internal_recipients (doc_id, dept_id) VALUES (?, ?)', docId, dep);
  }
  function checkRecipients(userIds, deptIds) {
    const us = svc.uniq(userIds); const ds = svc.uniq(deptIds);
    if (us.length) {
      const ok = db.all(`SELECT id FROM users WHERE deleted_at IS NULL AND id IN (${us.map(() => '?').join(',')})`, ...us).length;
      if (ok !== us.length) throw badRequest('Người nhận không hợp lệ');
    }
    if (ds.length) {
      const ok = db.all(`SELECT id FROM departments WHERE deleted_at IS NULL AND id IN (${ds.map(() => '?').join(',')})`, ...ds).length;
      if (ok !== ds.length) throw badRequest('Phòng nhận không hợp lệ');
    }
    return { us, ds };
  }
  function checkBook(bookId, typeCode) {
    const b = svc.getBook(bookId);
    if (!b || !b.active) throw badRequest('Sổ văn bản nội bộ không tồn tại hoặc đã ngừng sử dụng');
    const types = svc.bookTypes(b);
    if (types.length && !types.includes(typeCode)) {
      throw badRequest(`“${(C.TYPE[typeCode] || {}).name || typeCode}” không thuộc ${b.name} (sổ dùng cho: ${types.map((t) => (C.TYPE[t] || {}).name || t).join(', ')})`);
    }
    if (!types.length) {
      // Sổ "mọi loại": loại văn bản đã có sổ riêng thì phải vào sổ riêng (tránh hai sổ cấp trùng ký hiệu)
      const own = svc.books().find((x) => x.active && x.id !== b.id && x.type_codes.includes(typeCode));
      if (own) throw badRequest(`“${(C.TYPE[typeCode] || {}).name || typeCode}” được cấp số trong ${own.name}`);
    }
    return b;
  }
  function checkSignerUser(id) {
    if (!id) return;
    if (!db.get(`SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'`, id)) throw badRequest('Người ký không hợp lệ');
  }
  /** Người nhận thực tế (trừ người soạn, người tạo, người ký). */
  const targetUsers = (d) => {
    const skip = new Set([d.drafter_id, d.created_by, d.signer_id].filter(Boolean));
    return svc.resolveIntRecipients(d.id).filter((u) => !skip.has(u));
  };
  const orgName = () => String(settings.get('org.name', '') || settings.get('org.short_name', '') || '');

  // ------------------------------------------------------------ Sổ văn bản nội bộ
  r.get('/internal/books', (req, res) => {
    const { where, params } = svc.intVisibleWhere(req.user, 'n');
    const counts = new Map(db.all(`SELECT n.book_id, COUNT(*) AS c FROM doc_internal n WHERE n.deleted_at IS NULL AND ${where} GROUP BY n.book_id`, ...params)
      .map((x) => [x.book_id, x.c]));
    const all = svc.canIssueInt(req.user);
    res.json(svc.books().filter((b) => all || b.active).map((b) => ({
      ...b, doc_count: counts.get(b.id) || 0,
      issued_total: all ? db.value(`SELECT COUNT(*) FROM doc_internal WHERE book_id = ? AND number IS NOT NULL AND deleted_at IS NULL`, b.id) || 0 : undefined,
    })));
  });
  const bookSchema = {
    code: { type: 'string', required: true, max: 20, pattern: /^[A-Za-z0-9_-]{2,20}$/, label: 'Mã sổ' },
    name: { type: 'string', required: true, max: 200, label: 'Tên sổ' },
    type_codes: { type: 'array', label: 'Loại văn bản' },
    abbr: { type: 'string', max: 20, label: 'Viết tắt trong ký hiệu' },
    suffix: { type: 'string', max: 20, pattern: /^[A-Za-zĐđ0-9.]*$/, label: 'Hậu tố ký hiệu' },
    dept_in_symbol: { type: 'bool' }, sort_order: { type: 'int' }, active: { type: 'bool' }, note: { type: 'string', max: 1000 },
  };
  const normBook = (v) => {
    if (v.type_codes !== undefined) v.type_codes = JSON.stringify(v.type_codes.map(String).filter((c) => C.OUT_TYPE_CODES.includes(c)));
    if (v.code !== undefined) v.code = v.code.toUpperCase();
    if (v.abbr !== undefined) v.abbr = v.abbr || null;
    if (v.suffix !== undefined) v.suffix = v.suffix || null;
    return v;
  };
  r.post('/internal/books', ah(async (req, res) => {
    if (!svc.canIssueInt(req.user)) throw forbidden('Chỉ văn thư được quản lý sổ văn bản nội bộ');
    const v = normBook(validate(req.body, bookSchema));
    if (db.get('SELECT 1 FROM doc_internal_books WHERE code = ? AND deleted_at IS NULL', v.code)) throw badRequest('Mã sổ đã tồn tại');
    const t = T();
    const id = db.insert('doc_internal_books', {
      ...v, dept_in_symbol: v.dept_in_symbol === undefined ? 1 : v.dept_in_symbol, active: v.active === undefined ? 1 : v.active,
      sort_order: v.sort_order ?? ((db.value('SELECT MAX(sort_order) FROM doc_internal_books') || 0) + 1), created_by: req.user.id, created_at: t, updated_at: t,
    });
    audit.log(req, 'doc_internal_book.create', 'doc_internal_book', id, `Thêm sổ văn bản nội bộ ${v.name}`, v);
    res.json({ id });
  }));
  r.put('/internal/books/:bid', ah(async (req, res) => {
    if (!svc.canIssueInt(req.user)) throw forbidden('Chỉ văn thư được quản lý sổ văn bản nội bộ');
    const b = svc.getBook(toInt(req.params.bid));
    if (!b) throw notFound('Không tìm thấy sổ');
    const v = normBook(validate(req.body, bookSchema, { partial: true }));
    if (v.code && v.code !== b.code) {
      if (db.value('SELECT COUNT(*) FROM doc_internal WHERE book_id = ? AND deleted_at IS NULL', b.id)) throw badRequest('Sổ đã có văn bản, không đổi được mã sổ');
      if (db.get('SELECT 1 FROM doc_internal_books WHERE code = ? AND id <> ? AND deleted_at IS NULL', v.code, b.id)) throw badRequest('Mã sổ đã tồn tại');
    }
    db.update('doc_internal_books', b.id, { ...v, updated_at: T() });
    audit.log(req, 'doc_internal_book.update', 'doc_internal_book', b.id, `Sửa sổ văn bản nội bộ ${b.name}`, v);
    res.json({ ok: true });
  }));
  r.delete('/internal/books/:bid', ah(async (req, res) => {
    if (!svc.canIssueInt(req.user)) throw forbidden('Chỉ văn thư được quản lý sổ văn bản nội bộ');
    const b = svc.getBook(toInt(req.params.bid));
    if (!b) throw notFound('Không tìm thấy sổ');
    if (db.value('SELECT COUNT(*) FROM doc_internal WHERE book_id = ? AND deleted_at IS NULL', b.id)) throw badRequest('Sổ đã có văn bản — chỉ có thể ngừng sử dụng sổ');
    db.update('doc_internal_books', b.id, { deleted_at: T(), updated_at: T() });
    audit.log(req, 'doc_internal_book.delete', 'doc_internal_book', b.id, `Xóa sổ văn bản nội bộ ${b.name}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Danh sách
  function listQuery(user, q) {
    const where = ['n.deleted_at IS NULL']; const params = [];
    const vis = svc.intVisibleWhere(user, 'n');
    where.push(vis.where); params.push(...vis.params);
    const uid = user.id;
    switch (q.scope) {
      case 'received': where.push(`n.status = 'issued' AND EXISTS (SELECT 1 FROM doc_internal_reads x WHERE x.doc_id = n.id AND x.user_id = ?)`); params.push(uid); break;
      case 'unread':
        where.push(`n.status = 'issued' AND EXISTS (SELECT 1 FROM doc_internal_reads x WHERE x.doc_id = n.id AND x.user_id = ?
                     AND ((n.require_confirm = 1 AND x.confirmed_at IS NULL) OR (n.require_confirm = 0 AND x.read_at IS NULL)))`); params.push(uid); break;
      case 'mine': where.push('(n.drafter_id = ? OR n.created_by = ?)'); params.push(uid, uid); break;
      case 'issue': where.push(`n.status = 'pending'`); if (!svc.canIssueInt(user)) where.push('0'); break;
      default: break;
    }
    if (q.book_id) { where.push('n.book_id = ?'); params.push(toInt(q.book_id)); }
    if (q.type_code) { where.push('n.type_code = ?'); params.push(String(q.type_code)); }
    if (q.year) { where.push(`COALESCE(n.year, CAST(substr(n.created_at, 1, 4) AS INTEGER)) = ?`); params.push(toInt(q.year)); }
    if (q.status === 'open') where.push(`n.status IN ('draft','pending','returned')`);
    else if (q.status) { where.push('n.status = ?'); params.push(String(q.status)); }
    if (q.dept_id) { where.push('n.dept_id = ?'); params.push(toInt(q.dept_id)); }
    if (q.q) for (const w of unaccent(q.q).split(/\s+/).filter(Boolean).slice(0, 8)) { where.push('n.search_text LIKE ?'); params.push(`%${w}%`); }
    if (q.from) { where.push('n.issued_date >= ?'); params.push(String(q.from).slice(0, 10)); }
    if (q.to) { where.push('n.issued_date <= ?'); params.push(String(q.to).slice(0, 10)); }
    svc.advFilters('internal', 'n', q, where, params);
    return { where: where.join(' AND '), params };
  }
  const LIST_SQL = (where) => `SELECT n.*, b.name AS book_name, b.code AS book_code, dp.name AS dept_name, dr.full_name AS drafter_name, ${svc.tagNamesSql('internal', 'n')},
      sg.full_name AS signer_name, ib.full_name AS issued_by_name, me.read_at AS my_read_at, me.confirmed_at AS my_confirmed_at,
      CASE WHEN me.user_id IS NULL THEN 0 ELSE 1 END AS is_recipient,
      (SELECT COUNT(*) FROM doc_internal_reads x WHERE x.doc_id = n.id) AS rec_total,
      (SELECT COUNT(*) FROM doc_internal_reads x WHERE x.doc_id = n.id AND x.read_at IS NOT NULL) AS rec_read,
      (SELECT COUNT(*) FROM doc_internal_reads x WHERE x.doc_id = n.id AND x.confirmed_at IS NOT NULL) AS rec_confirmed
    FROM doc_internal n LEFT JOIN doc_internal_books b ON b.id = n.book_id LEFT JOIN departments dp ON dp.id = n.dept_id
    LEFT JOIN users dr ON dr.id = n.drafter_id LEFT JOIN users sg ON sg.id = n.signer_id LEFT JOIN users ib ON ib.id = n.issued_by
    LEFT JOIN doc_internal_reads me ON me.doc_id = n.id AND me.user_id = ?
    WHERE ${where}`;
  const decorate = (user, d) => {
    d.type_name = (C.TYPE[d.type_code] || {}).name || '';
    d.is_recipient = !!d.is_recipient;
    d.my_pending = d.is_recipient && d.status === 'issued' && (d.require_confirm ? !d.my_confirmed_at : !d.my_read_at);
    if (!svc.canTrackInt(user, d)) { delete d.rec_total; delete d.rec_read; delete d.rec_confirmed; }
    delete d.search_text;
    if (d.content) d.excerpt = String(d.content).slice(0, 200);
    delete d.content;
    svc.decorateExt('internal', d);
    return d;
  };

  r.get('/internal', (req, res) => {
    const { where, params } = listQuery(req.user, req.query);
    const limit = Math.min(5000, toInt(req.query.limit) || 1000);
    const rows = db.all(`${LIST_SQL(where)} ORDER BY CASE n.status WHEN 'issued' THEN 1 ELSE 0 END, COALESCE(n.issued_date, '9999') DESC,
                         n.year DESC, n.number DESC, n.id DESC LIMIT ${limit}`, req.user.id, ...params).map((d) => decorate(req.user, d));
    if (['csv', 'xlsx'].includes(req.query.format)) {
      return sendCsv(res, `van-ban-noi-bo-${req.query.year || 'tat-ca'}.csv`, [
        { label: 'Số, ký hiệu', key: 'symbol' }, { label: 'Ngày ban hành', value: (d) => fmtD(d.issued_date) }, { label: 'Sổ', key: 'book_name' },
        { label: 'Loại', key: 'type_name' }, { label: 'Trích yếu', key: 'summary' }, { label: 'Đơn vị soạn thảo', key: 'dept_name' },
        { label: 'Người soạn', key: 'drafter_name' }, { label: 'Người ký', key: 'signer_name' },
        { label: 'Đã đọc', value: (d) => (d.rec_total !== undefined ? `${d.rec_read}/${d.rec_total}` : '') },
        { label: 'Đã xác nhận', value: (d) => (d.rec_total !== undefined && d.require_confirm ? `${d.rec_confirmed}/${d.rec_total}` : '') },
        { label: 'Trạng thái', value: (d) => C.INT_STATUS[d.status] },
        { label: 'Hiệu lực', value: (d) => (d.validity ? C.VALIDITY[d.validity] : '') }, { label: 'Nhãn', value: (d) => d.tags.join(', ') },
        ...svc.customFields('internal').map((f) => ({ label: f.label, value: (d) => d.custom[f.code] ?? '' })),
      ], rows);
    }
    res.json(rows);
  });

  /** Số lượng theo phạm vi (thẻ) và theo sổ, loại (cây thư mục bên trái). */
  r.get('/internal/counts', (req, res) => {
    const out = { scopes: {}, books: {}, types: {}, years: {} };
    for (const scope of ['received', 'unread', 'mine', 'issue']) {
      const { where, params } = listQuery(req.user, { scope });
      out.scopes[scope] = db.value(`SELECT COUNT(*) FROM doc_internal n WHERE ${where}`, ...params) || 0;
    }
    const { where, params } = listQuery(req.user, {});
    for (const x of db.all(`SELECT n.book_id, COUNT(*) AS c FROM doc_internal n WHERE ${where} GROUP BY n.book_id`, ...params)) out.books[x.book_id] = x.c;
    for (const x of db.all(`SELECT n.type_code, COUNT(*) AS c FROM doc_internal n WHERE ${where} GROUP BY n.type_code`, ...params)) out.types[x.type_code] = x.c;
    for (const x of db.all(`SELECT COALESCE(n.year, CAST(substr(n.created_at, 1, 4) AS INTEGER)) AS y, COUNT(*) AS c FROM doc_internal n WHERE ${where} GROUP BY y`, ...params)) out.years[x.y] = x.c;
    res.json(out);
  });

  /** Xem trước ký hiệu (không cấp số). */
  r.get('/internal/preview-symbol', (req, res) => {
    const b = svc.getBook(toInt(req.query.book_id));
    if (!b) throw badRequest('Sổ không hợp lệ');
    const d = { type_code: String(req.query.type_code || 'TB'), dept_id: toInt(req.query.dept_id) };
    const year = Number(today().slice(0, 4));
    const seq = db.get('SELECT last_number FROM doc_internal_seq WHERE book_id = ? AND year = ?', b.id, year);
    const used = db.value('SELECT MAX(number) FROM doc_internal WHERE book_id = ? AND year = ?', b.id, year) || 0;
    const n = Math.max(seq ? seq.last_number : 0, used) + 1;
    res.json({ next: n, symbol: svc.makeIntSymbol(b, d, n) });
  });

  // ------------------------------------------------------------ Sổ đăng ký văn bản nội bộ
  const internalRows = (user, from, to, bookId) => db.all(`SELECT n.*, b.name AS book_name, sg.full_name AS signer_name, dp.code AS dept_code, dp.name AS dept_name
                         FROM doc_internal n LEFT JOIN doc_internal_books b ON b.id = n.book_id LEFT JOIN users sg ON sg.id = n.signer_id
                         LEFT JOIN departments dp ON dp.id = n.dept_id
                         WHERE n.deleted_at IS NULL AND n.number IS NOT NULL AND n.issued_date BETWEEN ? AND ? ${bookId ? 'AND n.book_id = ?' : ''}
                         ORDER BY b.sort_order, n.book_id, n.year, n.number`, from, to, ...(bookId ? [bookId] : [])).map((d) => {
      const rec = recipientRows(d.id);
      const names = [...rec.filter((x) => x.dept_id).map((x) => (svc.dept(x.dept_id) || {}).name), ...rec.filter((x) => x.user_id).map((x) => svc.nameOf(x.user_id))].filter(Boolean);
      return {
        id: d.id, book_name: d.book_name, symbol: d.symbol, issued_date: d.issued_date, number: d.number,
        type_summary: `${(C.TYPE[d.type_code] || {}).name || ''} – ${d.summary}`, signer: d.signer_name || '',
        recipients: names.join('; '), archive: `VT, ${d.dept_code || svc.cfg().orgCode}`, copies: '',
        transfer_date: d.issued_at ? d.issued_at.slice(0, 10) : null, sign: '', note: d.version > 1 ? `Đã sửa đổi (lần ${d.version - 1})` : '',
      };
    });
  svc.registerRows = svc.registerRows || {};
  svc.registerRows.internal = internalRows;
  r.get('/registers/internal', (req, res) => {
    const u = req.user;
    if (!(rbac.can(u, P.viewAll) || rbac.can(u, P.intIssue) || rbac.can(u, P.inManage) || rbac.can(u, P.outIssue))) throw forbidden('Chỉ văn thư, lãnh đạo được xem sổ đăng ký văn bản');
    const y = today().slice(0, 4);
    const from = String(req.query.from || `${y}-01-01`).slice(0, 10);
    const to = String(req.query.to || today()).slice(0, 10);
    if (from > to) throw badRequest('Khoảng thời gian không hợp lệ');
    const bookId = toInt(req.query.book_id);
    const rows = internalRows(req.user, from, to, bookId);
    if (['csv', 'xlsx'].includes(req.query.format)) {
      return sendCsv(res, `so-dang-ky-van-ban-noi-bo-${from}-${to}.csv`, [
        { label: 'Sổ', key: 'book_name' }, { label: '(1) Số, ký hiệu văn bản', key: 'symbol' }, { label: '(2) Ngày tháng văn bản', value: (x) => fmtD(x.issued_date) },
        { label: '(3) Tên loại và trích yếu nội dung văn bản', key: 'type_summary' }, { label: '(4) Người ký', key: 'signer' },
        { label: '(5) Nơi nhận văn bản', key: 'recipients' }, { label: '(6) Đơn vị, người nhận bản lưu', key: 'archive' },
        { label: '(7) Số lượng bản', key: 'copies' }, { label: '(8) Ngày chuyển', value: (x) => fmtD(x.transfer_date) },
        { label: '(9) Ký nhận', key: 'sign' }, { label: '(10) Ghi chú', key: 'note' },
      ], rows);
    }
    res.json({ from, to, rows });
  });

  // ------------------------------------------------------------ Tạo, ban hành
  function submitDoc(req, d) {
    if (!svc.isIntDrafter(req.user, d)) throw forbidden('Chỉ người soạn được trình');
    if (!['draft', 'returned'].includes(d.status)) throw badRequest('Văn bản đã được trình');
    db.tx(() => {
      db.update('doc_internal', d.id, { status: 'pending', submitted_at: T(), return_reason: null, updated_at: T() });
      svc.hist(KIND, d.id, req.user.id, 'submit', 'trình văn thư cấp số, ban hành');
    });
    notifyInt(d, svc.intIssuers(), `${req.user.full_name} trình cấp số, ban hành`, d.summary.slice(0, 200), req.user.id);
    audit.log(req, 'doc_internal.submit', 'doc_internal', d.id, `Trình ban hành văn bản nội bộ #${d.id}`);
    return 'pending';
  }
  /** Cấp số theo sổ & ban hành — toàn bộ trong một giao dịch BEGIN IMMEDIATE. */
  function issueDoc(req, d, issuedDate) {
    const me = req.user;
    if (!svc.canIssueInt(me)) throw forbidden('Chỉ văn thư được cấp số, ban hành văn bản nội bộ');
    if (d.status === 'issued' || (d.number && !d.reservation_id)) throw badRequest(`Văn bản đã được cấp số ${d.symbol || ''}`);
    if (d.status === 'draft' && !svc.isIntDrafter(me, d)) throw badRequest('Dự thảo chưa được trình ban hành');
    if (!['draft', 'pending', 'returned'].includes(d.status)) throw badRequest('Trạng thái văn bản không cho phép ban hành');
    if (!String(d.content || '').trim() && !fileCount(d.id)) throw badRequest('Cần có nội dung hoặc tệp văn bản (bản đã ký) trước khi ban hành');
    if (issuedDate > today()) throw badRequest('Ngày ban hành không được sau ngày hôm nay');
    const targets = targetUsers(d);
    if (!targets.length) throw badRequest('Chưa có nơi nhận (phòng hoặc cá nhân)');
    const year = Number(issuedDate.slice(0, 4));
    const fresh = db.tx(() => {
      const cur = svc.getInt(d.id);
      if (!cur || cur.status === 'issued' || (cur.number && !cur.reservation_id)) throw badRequest('Văn bản đã được cấp số');
      let a;
      if (cur.number) {
        // Số giữ trước (duyệt cấp số)
        if (cur.year !== year) throw badRequest(`Số ${cur.symbol} được giữ cho năm ${cur.year} — ngày ban hành phải thuộc năm ${cur.year}`);
        a = { number: cur.number, symbol: cur.symbol, book: svc.getBook(cur.book_id) || { name: '' } };
      } else a = svc.allocateIntNumber(cur, year);
      const t = T();
      db.update('doc_internal', d.id, { year, number: a.number, symbol: a.symbol, issued_date: issuedDate, issued_at: t, issued_by: me.id, status: 'issued', updated_at: t });
      for (const uid of targets) db.run('INSERT OR IGNORE INTO doc_internal_reads (doc_id, user_id, added_at) VALUES (?, ?, ?)', d.id, uid, t);
      svc.refreshSearchInt(d.id);
      svc.hist(KIND, d.id, me.id, 'issue', `cấp số ${a.symbol} (${a.book.name}) ngày ${fmtD(issuedDate)}, ban hành tới ${targets.length} người nhận`);
      svc.applyPendingRelations(KIND, d.id, me.id);
      return svc.getInt(d.id);
    });
    notifyInt(fresh, targets, fresh.require_confirm ? 'Văn bản nội bộ gửi đến bạn (yêu cầu xác nhận đã đọc)' : 'Văn bản nội bộ gửi đến bạn',
      `${fresh.summary.slice(0, 160)}${fresh.read_deadline ? `. Hạn đọc ${fmtD(fresh.read_deadline)}` : ''}`, me.id);
    notifyInt(fresh, [fresh.drafter_id, fresh.created_by, fresh.signer_id], 'Đã ban hành', `Số ${fresh.symbol} ngày ${fmtD(fresh.issued_date)}`, me.id);
    audit.log(req, 'doc_internal.issue', 'doc_internal', d.id, `Cấp số, ban hành văn bản nội bộ ${fresh.symbol}`, { recipients: targets.length });
    return fresh;
  }
  const issuedDateOf = (body) => {
    const v = validate(body, { issued_date: { type: 'date', label: 'Ngày ban hành' } });
    return v.issued_date || today();
  };

  r.post('/internal', ah(async (req, res) => {
    const data = validate(req.body, intSchema);
    const me = req.user;
    checkBook(data.book_id, data.type_code);
    if (!svc.dept(data.dept_id)) throw badRequest('Đơn vị soạn thảo không hợp lệ');
    checkSignerUser(data.signer_id);
    const { us, ds } = checkRecipients(req.body.recipient_user_ids, req.body.recipient_dept_ids);
    data.urgency = data.urgency || 'normal';
    data.require_confirm = data.require_confirm === undefined ? 1 : data.require_confirm;
    if (data.effective_date && data.expiry_date && data.expiry_date <= data.effective_date) throw badRequest('Ngày hết hiệu lực phải sau ngày có hiệu lực');
    data.custom_json = svc.normCustom('internal', data.type_code, req.body.custom || {}, null);
    const resId = toInt(req.body.reservation_id);
    const t = T();
    const id = db.tx(() => {
      let numbered = {};
      if (resId) {
        const x = checkReservationForDoc(svc, me, resId, 'internal', data);
        numbered = { year: x.year, number: x.number, symbol: x.symbol, reservation_id: x.id };
      }
      const newId = db.insert('doc_internal', { ...data, ...numbered, drafter_id: me.id, status: 'draft', version: 1, created_by: me.id, created_at: t, updated_at: t });
      if (resId) svc.markReservationUsed(resId, { kind: 'internal', docId: newId });
      setRecipients(newId, us, ds);
      files.attach(me, req.body.file_ids || [], 'doc_internal', newId);
      if (req.body.tag_ids) svc.setTags('internal', newId, req.body.tag_ids);
      svc.refreshSearchInt(newId);
      svc.hist(KIND, newId, me.id, 'create', `tạo dự thảo văn bản nội bộ${numbered.symbol ? ` từ số đã giữ ${numbered.symbol}` : ''}`);
      return newId;
    });
    audit.log(req, 'doc_internal.create', 'doc_internal', id, `Tạo văn bản nội bộ: ${data.summary.slice(0, 200)}`, { book_id: data.book_id, type: data.type_code });
    let status = 'draft'; let error = null; let symbol = null;
    try {
      if (req.body.issue && svc.canIssueInt(me)) { const f = issueDoc(req, svc.getInt(id), issuedDateOf(req.body)); status = f.status; symbol = f.symbol; }
      else if (req.body.submit) status = submitDoc(req, svc.getInt(id));
    } catch (e) { error = e.message; }
    res.json({ id, status, symbol, error });
  }));

  // ------------------------------------------------------------ Chi tiết
  r.get('/internal/:id', (req, res) => {
    const d = loadInt(req);
    const me = req.user;
    const t = T();
    const myRead = db.get('SELECT * FROM doc_internal_reads WHERE doc_id = ? AND user_id = ?', d.id, me.id);
    if (myRead && d.status === 'issued' && !myRead.read_at) {
      db.run('UPDATE doc_internal_reads SET read_at = ? WHERE doc_id = ? AND user_id = ? AND read_at IS NULL', t, d.id, me.id);
      myRead.read_at = t;
    }
    const full = decorate(me, db.get(LIST_SQL('n.id = ?'), me.id, d.id));
    full.content = d.content;
    const rec = recipientRows(d.id);
    full.recipient_user_ids = rec.filter((x) => x.user_id).map((x) => x.user_id);
    full.recipient_dept_ids = rec.filter((x) => x.dept_id).map((x) => x.dept_id);
    full.my_read = myRead ? { read_at: myRead.read_at, confirmed_at: myRead.confirmed_at } : null;
    full.history = svc.history(KIND, d.id);
    full.versions = svc.versions(KIND, d.id);
    full.file_count = fileCount(d.id);
    const af = svc.fileOfDoc(KIND, d.id);
    full.archive_file = af ? { ...af, can_view: svc.canViewFile(me, af) } : null;
    const drafter = svc.isIntDrafter(me, d);
    const issuer = svc.canIssueInt(me);
    const track = svc.canTrackInt(me, d) && d.status === 'issued';
    full.perm = {
      edit: (drafter && ['draft', 'returned'].includes(d.status)) || (issuer && d.status === 'pending'),
      remove: drafter && ['draft', 'returned'].includes(d.status) && (!d.number || !!d.reservation_id),
      submit: drafter && ['draft', 'returned'].includes(d.status),
      returnBack: issuer && d.status === 'pending',
      issue: issuer && (d.status === 'pending' || (['draft', 'returned'].includes(d.status) && drafter)),
      confirm: !!myRead && d.status === 'issued' && !!d.require_confirm && !myRead.confirmed_at,
      track, amend: d.status === 'issued' && (issuer || drafter),
      upload: (drafter && ['draft', 'returned'].includes(d.status)) || (issuer && d.status !== 'draft'),
    };
    full.org_name = orgName();
    res.json(full);
  });

  // ------------------------------------------------------------ Sửa / xóa trước ban hành
  r.put('/internal/:id', ah(async (req, res) => {
    req.body = req.body || {};
    const d = loadInt(req);
    const me = req.user;
    const ok = (svc.isIntDrafter(me, d) && ['draft', 'returned'].includes(d.status)) || (svc.canIssueInt(me) && d.status === 'pending');
    if (!ok) throw forbidden(d.status === 'issued' ? 'Văn bản đã ban hành — dùng chức năng “Sửa sau ban hành” (bắt buộc lý do)' : 'Bạn không được sửa văn bản ở bước này');
    const data = validate(req.body, intSchema, { partial: true });
    const merged = { ...d, ...data };
    if (d.number && (merged.book_id !== d.book_id || merged.type_code !== d.type_code || merged.dept_id !== d.dept_id)) throw badRequest(`Văn bản đã có số giữ trước ${d.symbol} — không đổi sổ, loại hoặc đơn vị soạn được`);
    if (merged.effective_date && merged.expiry_date && merged.expiry_date <= merged.effective_date) throw badRequest('Ngày hết hiệu lực phải sau ngày có hiệu lực');
    if (req.body.custom !== undefined) data.custom_json = svc.normCustom('internal', merged.type_code, req.body.custom, d.custom_json);
    checkBook(merged.book_id, merged.type_code);
    if (data.dept_id && !svc.dept(data.dept_id)) throw badRequest('Đơn vị soạn thảo không hợp lệ');
    if (data.signer_id) checkSignerUser(data.signer_id);
    const recChange = req.body.recipient_user_ids !== undefined || req.body.recipient_dept_ids !== undefined;
    const cur = recipientRows(d.id);
    const { us, ds } = recChange ? checkRecipients(
      req.body.recipient_user_ids !== undefined ? req.body.recipient_user_ids : cur.filter((x) => x.user_id).map((x) => x.user_id),
      req.body.recipient_dept_ids !== undefined ? req.body.recipient_dept_ids : cur.filter((x) => x.dept_id).map((x) => x.dept_id)) : {};
    db.tx(() => {
      db.update('doc_internal', d.id, { ...data, updated_at: T() });
      if (recChange) setRecipients(d.id, us, ds);
      if (req.body.file_ids) files.attach(me, req.body.file_ids, 'doc_internal', d.id);
      if (req.body.tag_ids !== undefined) svc.setTags('internal', d.id, req.body.tag_ids || []);
      svc.refreshSearchInt(d.id);
      svc.hist(KIND, d.id, me.id, 'update', `sửa ${[...Object.keys(data), recChange ? 'nơi nhận' : null].filter(Boolean).join(', ') || 'tệp đính kèm'}`);
    });
    audit.log(req, 'doc_internal.update', 'doc_internal', d.id, `Sửa văn bản nội bộ #${d.id}`, data);
    res.json({ ok: true });
  }));
  r.delete('/internal/:id', ah(async (req, res) => {
    const d = loadInt(req);
    const fromRes = !!d.reservation_id && d.status !== 'issued';
    if (!svc.isIntDrafter(req.user, d) || !['draft', 'returned'].includes(d.status) || (d.number && !fromRes)) throw forbidden('Chỉ người soạn được xóa dự thảo chưa cấp số');
    db.tx(() => {
      if (fromRes) {
        db.update('doc_internal', d.id, { deleted_at: T(), updated_at: T(), number: null, symbol: null });
        db.run(`UPDATE doc_number_reservations SET status = 'approved', used_kind = NULL, used_id = NULL, used_at = NULL, updated_at = ? WHERE id = ? AND status = 'used'`, T(), d.reservation_id);
      } else db.update('doc_internal', d.id, { deleted_at: T(), updated_at: T() });
    });
    svc.hist(KIND, d.id, req.user.id, 'delete', 'xóa dự thảo');
    audit.log(req, 'doc_internal.delete', 'doc_internal', d.id, `Xóa dự thảo văn bản nội bộ: ${d.summary.slice(0, 200)}`);
    res.json({ ok: true });
  }));

  r.post('/internal/:id/submit', ah(async (req, res) => {
    const d = loadInt(req);
    res.json({ ok: true, status: submitDoc(req, d) });
  }));
  r.post('/internal/:id/return', ah(async (req, res) => {
    const d = loadInt(req);
    if (!svc.canIssueInt(req.user)) throw forbidden('Chỉ văn thư được trả lại');
    if (d.status !== 'pending') throw badRequest('Văn bản không ở bước chờ cấp số, ban hành');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 3000, label: 'Lý do trả lại' } });
    db.tx(() => {
      db.update('doc_internal', d.id, { status: 'returned', returned_at: T(), returned_by: req.user.id, return_reason: reason, updated_at: T() });
      svc.hist(KIND, d.id, req.user.id, 'return', `trả lại: ${reason}`);
    });
    notifyInt(d, [d.drafter_id, d.created_by], `${req.user.full_name} trả lại`, reason, req.user.id);
    audit.log(req, 'doc_internal.return', 'doc_internal', d.id, `Trả lại văn bản nội bộ #${d.id}`, { reason });
    res.json({ ok: true });
  }));
  r.post('/internal/:id/issue', ah(async (req, res) => {
    const d = loadInt(req);
    const f = issueDoc(req, d, issuedDateOf(req.body));
    res.json({ ok: true, number: f.number, symbol: f.symbol, year: f.year });
  }));

  // ------------------------------------------------------------ Đọc, xác nhận, nhắc đọc
  r.post('/internal/:id/confirm', ah(async (req, res) => {
    const d = loadInt(req);
    if (d.status !== 'issued') throw badRequest('Văn bản chưa ban hành');
    const row = db.get('SELECT * FROM doc_internal_reads WHERE doc_id = ? AND user_id = ?', d.id, req.user.id);
    if (!row) throw forbidden('Bạn không thuộc nơi nhận văn bản này');
    const t = T();
    db.run('UPDATE doc_internal_reads SET read_at = COALESCE(read_at, ?), confirmed_at = COALESCE(confirmed_at, ?) WHERE doc_id = ? AND user_id = ?', t, t, d.id, req.user.id);
    audit.log(req, 'doc_internal.confirm', 'doc_internal', d.id, `Xác nhận đã đọc văn bản nội bộ ${d.symbol}`);
    res.json({ ok: true, confirmed_at: db.value('SELECT confirmed_at FROM doc_internal_reads WHERE doc_id = ? AND user_id = ?', d.id, req.user.id) });
  }));
  r.get('/internal/:id/reads', (req, res) => {
    const d = loadInt(req);
    if (!svc.canTrackInt(req.user, d)) throw forbidden('Bạn không được xem tình hình đọc văn bản này');
    const items = db.all(`SELECT r.user_id, r.read_at, r.confirmed_at, r.reminded_at, r.remind_count, r.added_at, u.full_name, u.title, u.avatar_color,
                            dp.name AS department_name FROM doc_internal_reads r JOIN users u ON u.id = r.user_id
                          LEFT JOIN departments dp ON dp.id = u.department_id WHERE r.doc_id = ?
                          ORDER BY dp.sort_order, u.sort_order, u.full_name`, d.id);
    res.json({
      require_confirm: !!d.require_confirm, read_deadline: d.read_deadline, total: items.length,
      read: items.filter((x) => x.read_at).length, confirmed: items.filter((x) => x.confirmed_at).length, items,
    });
  });
  r.post('/internal/:id/remind', ah(async (req, res) => {
    const d = loadInt(req);
    if (!svc.canTrackInt(req.user, d)) throw forbidden('Bạn không được nhắc đọc văn bản này');
    if (d.status !== 'issued') throw badRequest('Văn bản chưa ban hành');
    const pend = db.all(`SELECT user_id FROM doc_internal_reads WHERE doc_id = ? AND ${d.require_confirm ? 'confirmed_at' : 'read_at'} IS NULL`, d.id).map((x) => x.user_id);
    const pick = svc.uniq((req.body || {}).user_ids);
    const targets = pick.length ? pend.filter((u) => pick.includes(u)) : pend;
    const n = notifyInt(d, targets, `Nhắc ${d.require_confirm ? 'xác nhận đã đọc' : 'đọc'} văn bản`,
      `${d.require_confirm ? 'Đề nghị đọc và bấm “Xác nhận đã đọc”.' : 'Đề nghị đọc văn bản.'}${d.read_deadline ? ` Hạn đọc ${fmtD(d.read_deadline)}.` : ''}`, req.user.id);
    if (targets.length) {
      db.run(`UPDATE doc_internal_reads SET reminded_at = ?, remind_count = remind_count + 1 WHERE doc_id = ? AND user_id IN (${targets.map(() => '?').join(',')})`, T(), d.id, ...targets);
    }
    svc.hist(KIND, d.id, req.user.id, 'remind', `nhắc ${targets.length} người ${d.require_confirm ? 'xác nhận đã đọc' : 'đọc'}`);
    audit.log(req, 'doc_internal.remind', 'doc_internal', d.id, `Nhắc ${n} người đọc văn bản nội bộ ${d.symbol}`);
    res.json({ ok: true, count: n });
  }));

  // ------------------------------------------------------------ Sửa sau ban hành (bắt buộc lý do, lưu phiên bản cũ)
  r.get('/internal/:id/versions', (req, res) => {
    const d = loadInt(req);
    res.json(svc.versions(KIND, d.id));
  });
  r.post('/internal/:id/amend', ah(async (req, res) => {
    const d = loadInt(req);
    const me = req.user;
    if (d.status !== 'issued') throw badRequest('Chỉ áp dụng cho văn bản đã ban hành');
    if (!svc.canIssueInt(me) && !svc.isIntDrafter(me, d)) throw forbidden('Chỉ văn thư hoặc người soạn được sửa văn bản sau ban hành');
    const amendSchema = {};
    for (const k of AMEND_FIELDS) amendSchema[k] = k === 'issued_date' ? { type: 'date', label: 'Ngày ban hành' } : intSchema[k];
    const data = validate(req.body, amendSchema, { partial: true });
    const { reason, reconfirm, notify: notifyAll } = validate(req.body, {
      reason: { type: 'string', required: true, max: 2000, label: 'Lý do sửa đổi' }, reconfirm: { type: 'bool' }, notify: { type: 'bool' },
    });
    if (!String(reason || '').trim()) throw badRequest('Lý do sửa đổi là bắt buộc');
    if (data.summary !== undefined && !data.summary) throw badRequest('Trích yếu là bắt buộc');
    if (data.signer_id) checkSignerUser(data.signer_id);
    if (data.issued_date) {
      if (Number(data.issued_date.slice(0, 4)) !== d.year) throw badRequest('Không đổi được năm ban hành (số đã cấp theo năm)');
      if (data.issued_date > today()) throw badRequest('Ngày ban hành không được sau ngày hôm nay');
    }
    const curRec = recipientRows(d.id);
    const curUsers = curRec.filter((x) => x.user_id).map((x) => x.user_id).sort((a, b) => a - b);
    const curDepts = curRec.filter((x) => x.dept_id).map((x) => x.dept_id).sort((a, b) => a - b);
    const recChange = req.body.recipient_user_ids !== undefined || req.body.recipient_dept_ids !== undefined;
    let newUsers = curUsers; let newDepts = curDepts;
    if (recChange) {
      const c = checkRecipients(req.body.recipient_user_ids !== undefined ? req.body.recipient_user_ids : curUsers,
        req.body.recipient_dept_ids !== undefined ? req.body.recipient_dept_ids : curDepts);
      newUsers = c.us.sort((a, b) => a - b); newDepts = c.ds.sort((a, b) => a - b);
    }
    const disp = (k, v) => {
      if (v === null || v === undefined || v === '') return '';
      if (k === 'signer_id') return svc.nameOf(v);
      if (k === 'urgency') return C.URGENCY[v] || v;
      if (k === 'require_confirm') return v ? 'Có' : 'Không';
      if (['read_deadline', 'effective_date', 'issued_date'].includes(k)) return fmtD(v);
      return String(v).slice(0, 20000);
    };
    const changes = [];
    for (const k of AMEND_FIELDS) {
      if (data[k] === undefined) continue;
      const before = d[k] ?? null; const after = data[k] ?? null;
      if (String(before ?? '') === String(after ?? '')) { delete data[k]; continue; }
      changes.push({ field: k, label: FIELD_LABEL[k], before: disp(k, before), after: disp(k, after) });
    }
    const recText = (us, ds) => [...ds.map((x) => (svc.dept(x) || {}).name), ...us.map((x) => svc.nameOf(x))].filter(Boolean).join('; ');
    const recChanged = recChange && (newUsers.join(',') !== curUsers.join(',') || newDepts.join(',') !== curDepts.join(','));
    if (recChanged) changes.push({ field: 'recipients', label: FIELD_LABEL.recipients, before: recText(curUsers, curDepts), after: recText(newUsers, newDepts) });
    const fileIds = svc.uniq(req.body.file_ids);
    if (fileIds.length) {
      const names = db.all(`SELECT original_name FROM files WHERE id IN (${fileIds.map(() => '?').join(',')})`, ...fileIds).map((x) => x.original_name);
      changes.push({ field: 'files', label: FIELD_LABEL.files, before: '', after: names.join('; ') });
    }
    if (!changes.length) throw badRequest('Không có nội dung nào thay đổi');
    const snapshot = {
      ...Object.fromEntries(AMEND_FIELDS.map((k) => [k, d[k] ?? null])), symbol: d.symbol, version: d.version,
      recipient_user_ids: curUsers, recipient_dept_ids: curDepts,
      file_ids: db.all(`SELECT id FROM files WHERE entity = 'doc_internal' AND entity_id = ? AND deleted_at IS NULL`, d.id).map((x) => x.id),
    };
    let added = [];
    const t = T();
    db.tx(() => {
      svc.saveVersion(KIND, d.id, d.version || 1, snapshot, changes, reason, me.id);
      db.update('doc_internal', d.id, { ...data, version: (d.version || 1) + 1, updated_at: t });
      if (recChanged) {
        setRecipients(d.id, newUsers, newDepts);
        const before = new Set(db.all('SELECT user_id FROM doc_internal_reads WHERE doc_id = ?', d.id).map((x) => x.user_id));
        added = targetUsers({ ...d, ...data }).filter((u) => !before.has(u));
        for (const uid of added) db.run('INSERT OR IGNORE INTO doc_internal_reads (doc_id, user_id, added_at) VALUES (?, ?, ?)', d.id, uid, t);
      }
      if (fileIds.length) files.attach(me, fileIds, 'doc_internal', d.id);
      if (reconfirm) db.run('UPDATE doc_internal_reads SET read_at = NULL, confirmed_at = NULL, reminded_at = NULL WHERE doc_id = ?', d.id);
      svc.refreshSearchInt(d.id);
      svc.hist(KIND, d.id, me.id, 'amend', `sửa đổi sau ban hành (phiên bản ${(d.version || 1) + 1}): ${changes.map((c) => c.label.toLowerCase()).join(', ')}. Lý do: ${reason}`);
    });
    const fresh = svc.getInt(d.id);
    if (added.length) notifyInt(fresh, added, 'Văn bản nội bộ gửi đến bạn', fresh.summary.slice(0, 200), me.id);
    if (reconfirm || notifyAll) {
      const all = db.all('SELECT user_id FROM doc_internal_reads WHERE doc_id = ?', d.id).map((x) => x.user_id).filter((u) => !added.includes(u));
      notifyInt(fresh, all, reconfirm ? 'Văn bản nội bộ đã sửa đổi, đề nghị đọc và xác nhận lại' : 'Văn bản nội bộ đã được sửa đổi', `Lý do: ${reason}`.slice(0, 300), me.id);
    }
    audit.log(req, 'doc_internal.amend', 'doc_internal', d.id, `Sửa văn bản nội bộ ${d.symbol} sau ban hành: ${reason}`.slice(0, 500),
      { changes: changes.map((c) => c.field), version: (d.version || 1) + 1, reconfirm: !!reconfirm });
    res.json({ ok: true, version: fresh.version });
  }));

  void orgName;
}

module.exports = { buildInternalRoutes };
