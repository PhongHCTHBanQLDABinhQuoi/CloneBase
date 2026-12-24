'use strict';
/**
 * API VĂN BẢN ĐI: Dự thảo → Trình ký nháy (trưởng phòng) → Trình ký (Giám đốc / KT. / TL.) → Đã ký
 * → Văn thư cấp số (một dãy số theo năm, tùy chọn dãy riêng theo loại; văn bản mật dãy riêng) & phát hành (bắt buộc bản đã ký).
 * Trả lại ở mọi bước kèm lý do.
 */
const C = require('./constants');
const { ah, validate, badRequest, forbidden, notFound, toInt, sendCsv, now, today, unaccent } = require('../../core/http');
const { fmtD } = require('./routes-incoming');
const { checkReservationForDoc } = require('./routes-numbers');

const P = C.PERM;

const outSchema = {
  type_code: { type: 'enum', values: C.OUT_TYPE_CODES, required: true, label: 'Loại văn bản' },
  summary: { type: 'string', required: true, max: 3000, label: 'Trích yếu' },
  dept_id: { type: 'int', required: true, label: 'Phòng soạn thảo' },
  reviewer_id: { type: 'int', label: 'Người ký nháy' },
  signer_id: { type: 'int', required: true, label: 'Người ký' },
  sign_mode: { type: 'enum', values: Object.keys(C.SIGN_MODE), required: true, label: 'Hình thức ký' },
  recipients: { type: 'string', max: 5000, label: 'Nơi nhận' },
  copies: { type: 'int', min: 1, max: 100000, label: 'Số bản' },
  urgency: { type: 'enum', values: Object.keys(C.URGENCY), label: 'Độ khẩn' },
  secrecy: { type: 'enum', values: Object.keys(C.SECRECY), label: 'Độ mật' },
  reply_to_incoming_id: { type: 'int' },
  note: { type: 'string', max: 3000 },
  effective_date: { type: 'date', label: 'Ngày có hiệu lực' },
  expiry_date: { type: 'date', label: 'Ngày hết hiệu lực' },
  secret_until: { type: 'date', label: 'Thời hạn bảo vệ bí mật nhà nước' },
};

function buildOutgoingRoutes(r, ctx, svc) {
  const { db, rbac, audit, notify, files } = ctx;
  const T = () => now();

  const loadOut = (req) => {
    const d = svc.getOut(toInt(req.params.id));
    if (!d) throw notFound('Không tìm thấy văn bản đi');
    if (!svc.canViewOut(req.user, d)) throw forbidden('Bạn không có quyền xem văn bản này');
    return d;
  };
  const notifyOut = (d, ids, title, body, actorId) => notify.send(ids, {
    type: 'doc.outgoing', title: `${title}: ${svc.outTitle(d)}`.slice(0, 300), body,
    link: `/docs/outgoing/${d.id}`, entity: 'doc_outgoing', entityId: d.id, actorId,
  });
  const canIssue = (user) => rbac.can(user, P.outIssue);
  const signedCount = (id) => svc.countFiles('doc_outgoing_signed', id);

  function setRecipients(docId, userIds, deptIds) {
    db.run('DELETE FROM doc_outgoing_recipients WHERE doc_id = ?', docId);
    for (const u of svc.uniq(userIds)) db.run('INSERT INTO doc_outgoing_recipients (doc_id, user_id) VALUES (?, ?)', docId, u);
    for (const dep of svc.uniq(deptIds)) db.run('INSERT INTO doc_outgoing_recipients (doc_id, dept_id) VALUES (?, ?)', docId, dep);
  }
  /** Chuẩn hóa người ký nháy: mặc định trưởng phòng soạn thảo; bỏ qua nếu trùng người soạn / người ký. */
  function normReviewer(data, drafterId) {
    let rv = data.reviewer_id === undefined ? svc.deptHead(data.dept_id) : data.reviewer_id;
    if (rv && (rv === drafterId || rv === data.signer_id)) rv = null;
    return rv || null;
  }
  function checkReply(user, id) {
    if (!id) return;
    const i = svc.getIn(id);
    if (!i || !svc.canViewIn(user, i)) throw badRequest('Văn bản đến được trả lời không hợp lệ');
  }

  // ------------------------------------------------------------ Danh sách
  function listQuery(user, q) {
    const where = ['o.deleted_at IS NULL']; const params = [];
    const vis = svc.outVisibleWhere(user, 'o');
    where.push(vis.where); params.push(...vis.params);
    const uid = user.id;
    switch (q.scope) {
      case 'mine': where.push('(o.drafter_id = ? OR o.created_by = ?)'); params.push(uid, uid); break;
      case 'review': where.push(`o.status = 'reviewing' AND o.reviewer_id = ?`); params.push(uid); break;
      case 'sign': where.push(`o.status = 'signing' AND o.signer_id = ?`); params.push(uid); break;
      case 'todo': where.push(`((o.status = 'reviewing' AND o.reviewer_id = ?) OR (o.status = 'signing' AND o.signer_id = ?) OR (o.status = 'returned' AND o.drafter_id = ?))`); params.push(uid, uid, uid); break;
      case 'issue': where.push(`o.status = 'signed'`); if (!canIssue(user)) where.push('0'); break;
      case 'received': where.push(`o.status = 'issued' AND EXISTS (SELECT 1 FROM doc_outgoing_recipients rr WHERE rr.doc_id = o.id AND (rr.user_id = ? OR rr.dept_id = ?))`); params.push(uid, user.department_id || 0); break;
      default: break;
    }
    if (q.year) { where.push(`COALESCE(o.year, CAST(substr(o.created_at, 1, 4) AS INTEGER)) = ?`); params.push(toInt(q.year)); }
    if (q.status === 'open') where.push(`o.status IN ('draft','reviewing','signing','signed','returned')`);
    else if (q.status) { where.push('o.status = ?'); params.push(String(q.status)); }
    if (q.type_code) { where.push('o.type_code = ?'); params.push(String(q.type_code)); }
    if (q.dept_id) { where.push('o.dept_id = ?'); params.push(toInt(q.dept_id)); }
    if (q.from) { where.push('o.issued_date >= ?'); params.push(String(q.from).slice(0, 10)); }
    if (q.to) { where.push('o.issued_date <= ?'); params.push(String(q.to).slice(0, 10)); }
    if (q.q) {
      for (const w of unaccent(q.q).split(/\s+/).filter(Boolean).slice(0, 8)) { where.push('o.search_text LIKE ?'); params.push(`%${w}%`); }
    }
    // Tìm kiếm nâng cao: sổ (dãy số), người ký, độ mật, hiệu lực, nhãn, trường tùy chỉnh
    if (q.series) { where.push('o.series = ?'); params.push(String(q.series)); }
    if (q.signer_id) { where.push('o.signer_id = ?'); params.push(toInt(q.signer_id)); }
    if (q.secrecy === 'secret') where.push(`o.secrecy <> 'normal'`);
    else if (q.secrecy && C.SECRECY[q.secrecy]) { where.push('o.secrecy = ?'); params.push(q.secrecy); }
    svc.advFilters('out', 'o', q, where, params);
    return { where: where.join(' AND '), params };
  }
  /**
   * Câu truy vấn danh sách/chi tiết. `reply_to_label` (số đến của văn bản được trả lời) CHỈ có khi người xem được xem
   * văn bản đến đó; không thì là chuỗi trung tính — không lộ số đến của văn bản người xem không có quyền.
   * `params` (tham số của mệnh đề nhìn thấy văn bản đến) phải đứng TRƯỚC tham số của `where`.
   */
  const LIST_SQL = (user, where) => {
    const vi = svc.inVisibleWhere(user, 'i');
    return {
      sql: `SELECT o.*, dr.full_name AS drafter_name, rv.full_name AS reviewer_name, sg.full_name AS signer_name, ${svc.tagNamesSql('out', 'o')},
      dp.name AS dept_name, dp.code AS dept_code, ib.full_name AS issued_by_name,
      CASE WHEN o.reply_to_incoming_id IS NULL THEN NULL ELSE COALESCE((SELECT i.number || '/' || i.year FROM doc_incoming i
        WHERE i.id = o.reply_to_incoming_id AND i.deleted_at IS NULL AND ${vi.where}), '${C.NO_VIEW}') END AS reply_to_label
    FROM doc_outgoing o LEFT JOIN users dr ON dr.id = o.drafter_id LEFT JOIN users rv ON rv.id = o.reviewer_id
    LEFT JOIN users sg ON sg.id = o.signer_id LEFT JOIN departments dp ON dp.id = o.dept_id LEFT JOIN users ib ON ib.id = o.issued_by
    WHERE ${where}`,
      params: vi.params,
    };
  };
  const decorate = (d) => {
    const t = C.TYPE[d.type_code] || {};
    d.type_name = t.name || ''; d.type_abbr = t.abbr || '';
    delete d.search_text;
    svc.decorateExt('out', d);
    return d;
  };

  r.get('/outgoing', (req, res) => {
    const { where, params } = listQuery(req.user, req.query);
    const limit = Math.min(5000, toInt(req.query.limit) || 1000);
    const L = LIST_SQL(req.user, where);
    const rows = db.all(`${L.sql} ORDER BY CASE o.status WHEN 'issued' THEN 1 ELSE 0 END, COALESCE(o.issued_date, '9999') DESC,
                         o.year DESC, o.number DESC, o.id DESC LIMIT ${limit}`, ...L.params, ...params).map(decorate);
    if (['csv', 'xlsx'].includes(req.query.format)) {
      return sendCsv(res, `van-ban-di-${req.query.year || 'tat-ca'}.csv`, [
        { label: 'Số, ký hiệu', key: 'symbol' }, { label: 'Ngày ban hành', value: (d) => fmtD(d.issued_date) },
        { label: 'Loại', key: 'type_name' }, { label: 'Trích yếu', value: (d) => (svc.isSecret(d) ? '(Văn bản mật)' : d.summary) },
        { label: 'Phòng soạn thảo', key: 'dept_name' }, { label: 'Người soạn', key: 'drafter_name' }, { label: 'Người ký nháy', key: 'reviewer_name' },
        { label: 'Người ký', key: 'signer_name' }, { label: 'Hình thức ký', value: (d) => C.SIGN_MODE[d.sign_mode] },
        { label: 'Nơi nhận', key: 'recipients' }, { label: 'Số bản', key: 'copies' }, { label: 'Độ khẩn', value: (d) => C.URGENCY[d.urgency] },
        { label: 'Trả lời VB đến số', key: 'reply_to_label' }, { label: 'Trạng thái', value: (d) => C.OUT_STATUS[d.status] },
        { label: 'Hiệu lực', value: (d) => (d.validity ? C.VALIDITY[d.validity] : '') }, { label: 'Nhãn', value: (d) => d.tags.join(', ') },
        ...svc.customFields('out').map((f) => ({ label: f.label, value: (d) => (svc.isSecret(d) ? '' : d.custom[f.code] ?? '') })),
      ], rows);
    }
    res.json(rows);
  });

  r.get('/outgoing/counts', (req, res) => {
    const out = {};
    for (const scope of ['todo', 'mine', 'review', 'sign', 'issue', 'received']) {
      const { where, params } = listQuery(req.user, { scope, status: ['mine'].includes(scope) ? 'open' : '' });
      out[scope] = db.value(`SELECT COUNT(*) FROM doc_outgoing o WHERE ${where}`, ...params);
    }
    res.json(out);
  });

  /** Văn bản đi đã phát hành dùng để chọn “văn bản trả lời”. */
  r.get('/outgoing/options', (req, res) => {
    const { where, params } = svc.outVisibleWhere(req.user, 'o');
    const rows = db.all(`SELECT o.id, o.symbol, o.summary, o.secrecy, o.issued_date FROM doc_outgoing o WHERE o.deleted_at IS NULL AND o.status = 'issued' AND ${where}
                         ORDER BY o.issued_date DESC, o.id DESC LIMIT 400`, ...params);
    res.json(rows.map((o) => ({ id: o.id, label: `${o.symbol} ngày ${fmtD(o.issued_date)}${svc.isSecret(o) ? '' : ` – ${String(o.summary).slice(0, 90)}`}` })));
  });

  /** Xem trước ký hiệu (không cấp số). */
  r.get('/outgoing/preview-symbol', (req, res) => {
    const d = { type_code: String(req.query.type_code || 'CV'), dept_id: toInt(req.query.dept_id), secrecy: String(req.query.secrecy || 'normal') };
    if (!C.TYPE[d.type_code]) throw badRequest('Loại văn bản không hợp lệ');
    const year = Number(today().slice(0, 4));
    const series = svc.seriesFor(d);
    const seq = db.get('SELECT last_number FROM doc_number_seq WHERE year = ? AND series = ?', year, series);
    const used = db.value('SELECT MAX(number) FROM doc_outgoing WHERE year = ? AND series = ?', year, series) || 0;
    const n = Math.max(seq ? seq.last_number : 0, used) + 1;
    res.json({ series, next: n, symbol: svc.makeSymbol(d, n) });
  });

  // ------------------------------------------------------------ Tạo dự thảo
  r.post('/outgoing', ah(async (req, res) => {
    const data = validate(req.body, outSchema);
    data.urgency = data.urgency || 'normal';
    data.secrecy = data.secrecy || 'normal';
    if (!svc.dept(data.dept_id)) throw badRequest('Phòng soạn thảo không hợp lệ');
    svc.checkSigner(data.type_code, data.sign_mode, data.signer_id);
    checkReply(req.user, data.reply_to_incoming_id);
    data.reviewer_id = normReviewer(data, req.user.id);
    if (data.effective_date && data.expiry_date && data.expiry_date <= data.effective_date) throw badRequest('Ngày hết hiệu lực phải sau ngày có hiệu lực');
    data.custom_json = svc.normCustom('out', data.type_code, req.body.custom || {}, null);
    if (data.secrecy !== 'normal') data.secret_marks = svc.normMarks(req.body.secret_marks) || null; else data.secret_until = null;
    const resId = toInt(req.body.reservation_id);
    const t = T();
    const id = db.tx(() => {
      let numbered = {};
      if (resId) {
        const x = checkReservationForDoc(svc, req.user, resId, 'out', data);
        numbered = { year: x.year, series: x.series, number: x.number, symbol: x.symbol, reservation_id: x.id, numbered_by: x.decided_by, numbered_at: x.decided_at };
      }
      const newId = db.insert('doc_outgoing', { ...data, ...numbered, drafter_id: req.user.id, status: 'draft', created_by: req.user.id, created_at: t, updated_at: t });
      if (resId) svc.markReservationUsed(resId, { kind: 'out', docId: newId });
      setRecipients(newId, req.body.internal_user_ids, req.body.internal_dept_ids);
      files.attach(req.user, req.body.file_ids || [], 'doc_outgoing', newId);
      svc.syncSecureFiles('out', newId);
      if (req.body.tag_ids) svc.setTags('out', newId, req.body.tag_ids);
      svc.refreshSearchOut(newId);
      svc.hist('out', newId, req.user.id, 'create', `tạo dự thảo${numbered.symbol ? ` từ số đã giữ ${numbered.symbol}` : ''}`);
      return newId;
    });
    audit.log(req, 'doc_outgoing.create', 'doc_outgoing', id, `Tạo dự thảo: ${data.summary.slice(0, 200)}`, { type: data.type_code });
    // Trình ngay (nếu chọn): lỗi khi trình không làm mất dự thảo đã lưu — trả về để giao diện báo
    let status = 'draft'; let submitError = null;
    if (req.body.submit) { try { status = submitDoc(req, svc.getOut(id)); } catch (e) { submitError = e.message; } }
    res.json({ id, status, submit_error: submitError });
  }));

  // ------------------------------------------------------------ Chi tiết
  r.get('/outgoing/:id', (req, res) => {
    const d = loadOut(req);
    const me = req.user;
    const L = LIST_SQL(me, 'o.id = ?');
    const full = decorate(db.get(L.sql, ...L.params, d.id));
    const rec = db.all('SELECT user_id, dept_id FROM doc_outgoing_recipients WHERE doc_id = ?', d.id);
    full.internal_user_ids = rec.filter((x) => x.user_id).map((x) => x.user_id);
    full.internal_dept_ids = rec.filter((x) => x.dept_id).map((x) => x.dept_id);
    full.reply_to = d.reply_to_incoming_id ? (() => {
      const i = svc.getIn(d.reply_to_incoming_id);
      if (!i) return null;
      // Không được xem văn bản đến đó → chỉ biết "có trả lời một văn bản đến", không số/ký hiệu/cơ quan ban hành.
      if (!svc.canViewIn(me, i)) return { id: i.id, can_view: false };
      return { id: i.id, number: i.number, year: i.year, symbol: i.symbol, issuer: i.issuer, summary: svc.isSecret(i) ? null : i.summary, can_view: true };
    })() : null;
    full.signed_count = signedCount(d.id);
    full.draft_count = svc.countFiles('doc_outgoing', d.id);
    full.secret_marks = svc.marksOf(d);
    if (svc.isSecret(d)) svc.syncSecureFiles('out', d.id);
    full.send_count = db.value(`SELECT COUNT(*) FROM doc_sends WHERE doc_kind = 'out' AND doc_id = ?`, d.id) || 0;
    full.history = svc.history('out', d.id);
    full.versions = svc.versions('out', d.id);
    const af = svc.fileOfDoc('out', d.id);
    full.archive_file = af ? { ...af, can_view: svc.canViewFile(me, af) } : null;
    const drafter = svc.isDrafter(me, d);
    const issue = canIssue(me);
    full.perm = {
      amend: d.status === 'issued' && issue,
      edit: (drafter && ['draft', 'returned'].includes(d.status)) || (issue && d.status === 'signed'),
      editFull: drafter && ['draft', 'returned'].includes(d.status),
      remove: drafter && ['draft', 'returned'].includes(d.status) && (!d.number || (!!d.reservation_id && !d.issued_date)),
      submit: drafter && ['draft', 'returned'].includes(d.status),
      withdraw: drafter && ['reviewing', 'signing'].includes(d.status),
      review: d.status === 'reviewing' && d.reviewer_id === me.id,
      sign: d.status === 'signing' && d.signer_id === me.id,
      returnBack: (d.status === 'reviewing' && d.reviewer_id === me.id) || (d.status === 'signing' && d.signer_id === me.id) || (d.status === 'signed' && issue),
      number: d.status === 'signed' && issue && (!d.number || !d.issued_date),
      issue: d.status === 'signed' && issue,
      uploadDraft: (drafter && ['draft', 'returned'].includes(d.status)) || d.reviewer_id === me.id || d.signer_id === me.id,
      uploadSigned: (['signing', 'signed'].includes(d.status) && d.signer_id === me.id) || (['signed', 'issued'].includes(d.status) && issue),
      send: d.status === 'issued' && issue && !svc.isSecret(d),
    };
    full.preview_symbol = d.number ? null : svc.makeSymbol(d, 0).replace(/^00/, '…');
    res.json(full);
  });

  // ------------------------------------------------------------ Sửa / xóa
  r.put('/outgoing/:id', ah(async (req, res) => {
    const d = loadOut(req);
    const me = req.user;
    const drafter = svc.isDrafter(me, d);
    let data;
    if (drafter && ['draft', 'returned'].includes(d.status)) {
      data = validate(req.body, outSchema, { partial: true });
      const merged = { ...d, ...data };
      if (data.dept_id && !svc.dept(data.dept_id)) throw badRequest('Phòng soạn thảo không hợp lệ');
      svc.checkSigner(merged.type_code, merged.sign_mode, merged.signer_id);
      if (data.reply_to_incoming_id) checkReply(me, data.reply_to_incoming_id);
      if (data.reviewer_id !== undefined || data.dept_id || data.signer_id) data.reviewer_id = normReviewer({ ...merged, reviewer_id: data.reviewer_id === undefined ? merged.reviewer_id : data.reviewer_id }, d.drafter_id);
      if (d.number && (data.type_code && data.type_code !== d.type_code || data.dept_id && data.dept_id !== d.dept_id || (data.secrecy && svc.seriesFor({ ...d, ...data }) !== d.series))) {
        throw badRequest(`Văn bản đã có số giữ trước ${d.symbol} — không đổi loại, đơn vị soạn hoặc dãy số được`);
      }
      const eff = data.effective_date !== undefined ? data.effective_date : d.effective_date;
      const exp = data.expiry_date !== undefined ? data.expiry_date : d.expiry_date;
      if (eff && exp && exp <= eff) throw badRequest('Ngày hết hiệu lực phải sau ngày có hiệu lực');
      if (req.body.custom !== undefined) data.custom_json = svc.normCustom('out', merged.type_code, req.body.custom, d.custom_json);
      if (merged.secrecy !== 'normal') { const mk = svc.normMarks(req.body.secret_marks); if (mk !== undefined) data.secret_marks = mk; } else { data.secret_marks = null; data.secret_until = null; }
    } else if (canIssue(me) && d.status === 'signed') {
      data = validate(req.body, { recipients: outSchema.recipients, copies: outSchema.copies, note: outSchema.note }, { partial: true });
    } else if (d.status === 'issued') {
      throw forbidden('Văn bản đã phát hành — dùng chức năng “Sửa sau ban hành” (bắt buộc nhập lý do)');
    } else throw forbidden('Chỉ người soạn được sửa dự thảo (khi chưa trình hoặc bị trả lại)');
    db.tx(() => {
      db.update('doc_outgoing', d.id, { ...data, updated_at: T() });
      svc.syncSecureFiles('out', d.id);
      if (req.body.tag_ids !== undefined && (drafter || canIssue(me))) svc.setTags('out', d.id, req.body.tag_ids || []);
      if (req.body.internal_user_ids || req.body.internal_dept_ids) {
        const rec = db.all('SELECT user_id, dept_id FROM doc_outgoing_recipients WHERE doc_id = ?', d.id);
        setRecipients(d.id, req.body.internal_user_ids || rec.filter((x) => x.user_id).map((x) => x.user_id),
          req.body.internal_dept_ids || rec.filter((x) => x.dept_id).map((x) => x.dept_id));
      }
      svc.refreshSearchOut(d.id);
      svc.hist('out', d.id, me.id, 'update', `sửa ${Object.keys(data).length ? `(${Object.keys(data).join(', ')})` : 'nơi nhận nội bộ'}`);
    });
    audit.log(req, 'doc_outgoing.update', 'doc_outgoing', d.id, `Sửa văn bản đi #${d.id}`, data);
    res.json({ ok: true });
  }));

  r.delete('/outgoing/:id', ah(async (req, res) => {
    const d = loadOut(req);
    const fromRes = !!d.reservation_id && !d.issued_date;
    if (!svc.isDrafter(req.user, d) || !['draft', 'returned'].includes(d.status) || (d.number && !fromRes)) throw forbidden('Chỉ người soạn được xóa dự thảo chưa cấp số');
    if (svc.signingPending('out', d.id)) throw badRequest(C.SIGNING_LOCKED);
    db.tx(() => {
      if (fromRes) {
        // Trả số đã giữ về trạng thái "đã cấp, chưa dùng" để dùng cho văn bản khác
        db.update('doc_outgoing', d.id, { deleted_at: T(), number: null, symbol: null, series: null });
        db.run(`UPDATE doc_number_reservations SET status = 'approved', used_kind = NULL, used_id = NULL, used_at = NULL, updated_at = ? WHERE id = ? AND status = 'used'`, T(), d.reservation_id);
      } else db.update('doc_outgoing', d.id, { deleted_at: T() });
    });
    svc.hist('out', d.id, req.user.id, 'delete', `xóa dự thảo${fromRes ? ` (trả lại số đã giữ ${d.symbol})` : ''}`);
    audit.log(req, 'doc_outgoing.delete', 'doc_outgoing', d.id, `Xóa dự thảo: ${d.summary.slice(0, 200)}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Trình
  function submitDoc(req, d) {
    if (!svc.isDrafter(req.user, d)) throw forbidden('Chỉ người soạn được trình');
    if (!['draft', 'returned'].includes(d.status)) throw badRequest('Văn bản đã được trình');
    svc.checkSigner(d.type_code, d.sign_mode, d.signer_id);
    const draftFiles = svc.countFiles('doc_outgoing', d.id);
    if (!draftFiles) throw badRequest('Cần đính kèm tệp dự thảo trước khi trình');
    const to = d.reviewer_id ? 'reviewing' : 'signing';
    db.tx(() => {
      db.update('doc_outgoing', d.id, { status: to, submitted_at: T(), return_reason: null, reviewed_at: to === 'signing' ? null : d.reviewed_at, updated_at: T() });
      svc.hist('out', d.id, req.user.id, 'submit', to === 'reviewing' ? `trình ${svc.nameOf(d.reviewer_id)} ký nháy` : `trình ${svc.nameOf(d.signer_id)} ký`);
    });
    if (to === 'reviewing') notifyOut(d, [d.reviewer_id], `${req.user.full_name} trình ký nháy`, d.summary.slice(0, 200), req.user.id);
    else notifyOut(d, [d.signer_id], `${req.user.full_name} trình ký`, d.summary.slice(0, 200), req.user.id);
    audit.log(req, 'doc_outgoing.submit', 'doc_outgoing', d.id, `Trình ${to === 'reviewing' ? 'ký nháy' : 'ký'} văn bản đi #${d.id}`);
    return to;
  }
  r.post('/outgoing/:id/submit', ah(async (req, res) => {
    const d = loadOut(req);
    res.json({ ok: true, status: submitDoc(req, d) });
  }));

  r.post('/outgoing/:id/withdraw', ah(async (req, res) => {
    const d = loadOut(req);
    if (!svc.isDrafter(req.user, d) || !['reviewing', 'signing'].includes(d.status)) throw forbidden('Chỉ rút lại được văn bản đang chờ ký nháy/ký');
    db.tx(() => {
      db.update('doc_outgoing', d.id, { status: 'returned', returned_at: T(), returned_by: req.user.id, returned_step: d.status, return_reason: 'Người soạn rút lại để chỉnh sửa', updated_at: T() });
      svc.hist('out', d.id, req.user.id, 'withdraw', 'rút lại dự thảo để chỉnh sửa');
    });
    notifyOut(d, [d.status === 'reviewing' ? d.reviewer_id : d.signer_id], `${req.user.full_name} rút lại dự thảo`, null, req.user.id);
    audit.log(req, 'doc_outgoing.withdraw', 'doc_outgoing', d.id, 'Rút lại dự thảo');
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Ký nháy
  r.post('/outgoing/:id/review', ah(async (req, res) => {
    const d = loadOut(req);
    if (d.status !== 'reviewing') throw badRequest('Văn bản không ở bước ký nháy');
    // Ký nháy là thao tác đích danh của người được giao — quản trị (`*`) không ký thay.
    if (d.reviewer_id !== req.user.id) throw forbidden('Bạn không phải người ký nháy văn bản này');
    const { note } = validate(req.body, { note: { type: 'string', max: 2000 } });
    db.tx(() => {
      db.update('doc_outgoing', d.id, { status: 'signing', reviewed_at: T(), review_note: note || null, updated_at: T() });
      svc.hist('out', d.id, req.user.id, 'review', `ký nháy, trình ${svc.nameOf(d.signer_id)} ký${note ? `: ${note}` : ''}`);
    });
    notifyOut(d, [d.signer_id], 'Trình ký', `Đã được ${req.user.full_name} ký nháy${note ? ` — ${note}` : ''}`, req.user.id);
    notifyOut(d, [d.drafter_id], `${req.user.full_name} đã ký nháy`, note || null, req.user.id);
    audit.log(req, 'doc_outgoing.review', 'doc_outgoing', d.id, `Ký nháy văn bản đi #${d.id}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Ký
  r.post('/outgoing/:id/sign', ah(async (req, res) => {
    const d = loadOut(req);
    if (d.status !== 'signing') throw badRequest('Văn bản không ở bước trình ký');
    if (d.signer_id !== req.user.id) throw forbidden('Bạn không phải người ký văn bản này');
    const { note } = validate(req.body, { note: { type: 'string', max: 2000 } });
    db.tx(() => {
      if (req.body.file_ids) { files.attach(req.user, req.body.file_ids, 'doc_outgoing_signed', d.id); svc.syncSecureFiles('out', d.id); }
      db.update('doc_outgoing', d.id, { status: 'signed', signed_at: T(), sign_note: note || null, updated_at: T() });
      svc.hist('out', d.id, req.user.id, 'sign', `ký duyệt${d.sign_mode === 'tl' ? ' (TL. Giám đốc)' : d.sign_mode === 'kt' ? ' (KT. Giám đốc)' : ''}${note ? `: ${note}` : ''}`);
    });
    const fresh = svc.getOut(d.id);
    notifyOut(fresh, svc.issuers(), 'Văn bản đã ký — chờ cấp số, phát hành', null, req.user.id);
    notifyOut(fresh, [d.drafter_id, d.reviewer_id], `${req.user.full_name} đã ký`, note || null, req.user.id);
    audit.log(req, 'doc_outgoing.sign', 'doc_outgoing', d.id, `Ký văn bản đi #${d.id}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Trả lại (mọi bước)
  r.post('/outgoing/:id/return', ah(async (req, res) => {
    const d = loadOut(req);
    const me = req.user;
    const ok = (d.status === 'reviewing' && d.reviewer_id === me.id) || (d.status === 'signing' && d.signer_id === me.id) || (d.status === 'signed' && canIssue(me));
    if (!ok) throw forbidden('Bạn không thể trả lại văn bản ở bước này');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 3000, label: 'Lý do trả lại' } });
    const stepName = { reviewing: 'ký nháy', signing: 'ký', signed: 'cấp số, phát hành' }[d.status];
    db.tx(() => {
      db.update('doc_outgoing', d.id, { status: 'returned', returned_at: T(), returned_by: me.id, returned_step: d.status, return_reason: reason, updated_at: T() });
      svc.hist('out', d.id, me.id, 'return', `trả lại ở bước ${stepName}: ${reason}`);
    });
    notifyOut(d, [d.drafter_id, d.created_by], `${me.full_name} trả lại (bước ${stepName})`, reason, me.id);
    audit.log(req, 'doc_outgoing.return', 'doc_outgoing', d.id, `Trả lại văn bản đi #${d.id} ở bước ${stepName}`, { reason });
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Cấp số
  function doNumber(req, d, issuedDate) {
    const year = Number(issuedDate.slice(0, 4));
    const fresh = svc.getOut(d.id);
    if (fresh.number) {
      // Số giữ trước (duyệt cấp số): ghi ngày ban hành khi phát hành
      if (!fresh.issued_date) {
        if (Number(issuedDate.slice(0, 4)) !== fresh.year) throw badRequest(`Số ${fresh.symbol} được giữ cho năm ${fresh.year} — ngày ban hành phải thuộc năm ${fresh.year}`);
        db.update('doc_outgoing', d.id, { issued_date: issuedDate, updated_at: T() });
        svc.hist('out', d.id, req.user.id, 'number', `dùng số đã giữ ${fresh.symbol}, ngày ban hành ${fmtD(issuedDate)}`);
      }
      return svc.getOut(d.id);
    }
    const a = svc.allocateOutNumber(fresh, year);
    db.update('doc_outgoing', d.id, { year, series: a.series, number: a.number, symbol: a.symbol, issued_date: issuedDate, numbered_by: req.user.id, numbered_at: T(), updated_at: T() });
    svc.refreshSearchOut(d.id);
    svc.hist('out', d.id, req.user.id, 'number', `cấp số ${a.symbol} ngày ${fmtD(issuedDate)}${a.series !== 'CHUNG' ? ` (dãy số ${a.series === 'MAT' ? 'văn bản mật' : a.series})` : ''}`);
    return svc.getOut(d.id);
  }
  const issuedDateOf = (req) => {
    const v = validate(req.body, { issued_date: { type: 'date', label: 'Ngày ban hành' } });
    const dt = v.issued_date || today();
    if (dt > today()) throw badRequest('Ngày ban hành không được sau ngày hôm nay');
    return dt;
  };
  r.post('/outgoing/:id/number', ah(async (req, res) => {
    const d = loadOut(req);
    if (!canIssue(req.user)) throw forbidden('Chỉ văn thư được cấp số');
    if (d.status !== 'signed') throw badRequest('Chỉ cấp số văn bản đã được ký');
    if (d.number && d.issued_date) throw badRequest(`Văn bản đã được cấp số ${d.symbol}`);
    const issuedDate = issuedDateOf(req);
    const fresh = db.tx(() => doNumber(req, d, issuedDate));
    audit.log(req, 'doc_outgoing.number', 'doc_outgoing', d.id, `Cấp số ${fresh.symbol}`);
    res.json({ ok: true, number: fresh.number, symbol: fresh.symbol, year: fresh.year });
  }));

  // ------------------------------------------------------------ Phát hành
  r.post('/outgoing/:id/issue', ah(async (req, res) => {
    const d = loadOut(req);
    if (!canIssue(req.user)) throw forbidden('Chỉ văn thư được phát hành văn bản');
    if (d.status !== 'signed') throw badRequest('Chỉ phát hành văn bản đã được ký');
    const extra = validate(req.body, { copies: outSchema.copies, recipients: outSchema.recipients }, { partial: true });
    const issuedDate = d.issued_date || issuedDateOf(req);
    const fresh = db.tx(() => {
      if (req.body.file_ids) { files.attach(req.user, req.body.file_ids, 'doc_outgoing_signed', d.id); svc.syncSecureFiles('out', d.id); }
      if (!signedCount(d.id)) throw badRequest('Bắt buộc tải lên bản văn bản đã ký (bản scan/bản ký số) trước khi phát hành');
      const numbered = doNumber(req, d, issuedDate);
      db.update('doc_outgoing', d.id, { ...extra, status: 'issued', issued_at: T(), issued_by: req.user.id, updated_at: T() });
      svc.refreshSearchOut(d.id);
      svc.hist('out', d.id, req.user.id, 'issue', `phát hành văn bản ${numbered.symbol}`);
      svc.applyPendingRelations('out', d.id, req.user.id);
      if (d.reply_to_incoming_id) {
        const i = svc.getIn(d.reply_to_incoming_id);
        if (i) {
          if (!i.reply_outgoing_id) db.update('doc_incoming', i.id, { reply_outgoing_id: d.id, updated_at: T() });
          svc.hist('in', i.id, req.user.id, 'reply', `phát hành văn bản trả lời số ${numbered.symbol}`);
        }
      }
      return svc.getOut(d.id);
    });
    const rec = db.all('SELECT user_id, dept_id FROM doc_outgoing_recipients WHERE doc_id = ?', d.id);
    const recUsers = [...rec.filter((x) => x.user_id).map((x) => x.user_id), ...rec.filter((x) => x.dept_id).flatMap((x) => svc.deptMembers(x.dept_id))];
    notifyOut(fresh, [d.drafter_id, d.signer_id, d.reviewer_id], 'Đã phát hành', `Số ${fresh.symbol} ngày ${fmtD(fresh.issued_date)}`, req.user.id);
    notifyOut(fresh, recUsers, 'Văn bản gửi đến bạn/phòng bạn', svc.isSecret(fresh) ? null : fresh.summary.slice(0, 200), req.user.id);
    if (d.reply_to_incoming_id) {
      const i = svc.getIn(d.reply_to_incoming_id);
      if (i) notify.send([i.main_user_id, i.directed_by], {
        type: 'doc.incoming', title: `Đã phát hành văn bản trả lời ${svc.inLabel(i).toLowerCase()}: ${fresh.symbol}`,
        link: `/docs/incoming/${i.id}`, entity: 'doc_incoming', entityId: i.id, actorId: req.user.id,
      });
    }
    audit.log(req, 'doc_outgoing.issue', 'doc_outgoing', d.id, `Phát hành văn bản đi ${fresh.symbol}`);
    if (ctx.events) {
      ctx.events.emit('docs.outgoing.issued', {
        id: d.id, type: 'doc_outgoing', title: svc.isSecret(fresh) ? `${svc.outLabel(fresh)} (văn bản mật)` : `${fresh.symbol}: ${fresh.summary}`.slice(0, 300),
        actor_id: req.user.id, symbol: fresh.symbol, number: fresh.number, year: fresh.year, issued_date: fresh.issued_date, type_code: fresh.type_code,
        secret: svc.isSecret(fresh), reply_to_incoming_id: fresh.reply_to_incoming_id || null, link: `/docs/outgoing/${d.id}`,
      });
    }
    res.json({ ok: true, number: fresh.number, symbol: fresh.symbol, year: fresh.year });
  }));

  // ------------------------------------------------------------ Sửa sau phát hành (bắt buộc lý do, lưu phiên bản cũ)
  const AMEND = ['summary', 'recipients', 'copies', 'urgency', 'note', 'issued_date'];
  const AMEND_LABEL = {
    summary: 'Trích yếu', recipients: 'Nơi nhận', copies: 'Số bản', urgency: 'Độ khẩn', note: 'Ghi chú', issued_date: 'Ngày ban hành',
    internal: 'Nơi nhận nội bộ', files: 'Bản đã ký bổ sung',
  };
  r.get('/outgoing/:id/versions', (req, res) => {
    const d = loadOut(req);
    res.json(svc.versions('out', d.id));
  });
  r.post('/outgoing/:id/amend', ah(async (req, res) => {
    const d = loadOut(req);
    const me = req.user;
    if (d.status !== 'issued') throw badRequest('Chỉ áp dụng cho văn bản đã phát hành');
    if (!canIssue(me)) throw forbidden('Chỉ văn thư được sửa văn bản sau phát hành');
    const data = validate(req.body, {
      summary: outSchema.summary, recipients: outSchema.recipients, copies: outSchema.copies, urgency: outSchema.urgency, note: outSchema.note,
      issued_date: { type: 'date', label: 'Ngày ban hành' },
    }, { partial: true });
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 2000, label: 'Lý do sửa đổi' } });
    if (data.issued_date) {
      if (Number(data.issued_date.slice(0, 4)) !== d.year) throw badRequest('Không đổi được năm ban hành (số đã cấp theo năm)');
      if (data.issued_date > today()) throw badRequest('Ngày ban hành không được sau ngày hôm nay');
    }
    const disp = (k, v) => {
      if (v === null || v === undefined || v === '') return '';
      if (k === 'urgency') return C.URGENCY[v] || v;
      if (k === 'issued_date') return fmtD(v);
      return String(v).slice(0, 20000);
    };
    const changes = [];
    for (const k of AMEND) {
      if (data[k] === undefined) continue;
      if (String(d[k] ?? '') === String(data[k] ?? '')) { delete data[k]; continue; }
      changes.push({ field: k, label: AMEND_LABEL[k], before: disp(k, d[k]), after: disp(k, data[k]) });
    }
    const rec = db.all('SELECT user_id, dept_id FROM doc_outgoing_recipients WHERE doc_id = ?', d.id);
    const curU = rec.filter((x) => x.user_id).map((x) => x.user_id).sort((a, b) => a - b);
    const curD = rec.filter((x) => x.dept_id).map((x) => x.dept_id).sort((a, b) => a - b);
    const newU = req.body.internal_user_ids !== undefined ? svc.uniq(req.body.internal_user_ids).sort((a, b) => a - b) : curU;
    const newD = req.body.internal_dept_ids !== undefined ? svc.uniq(req.body.internal_dept_ids).sort((a, b) => a - b) : curD;
    const recText = (us, ds) => [...ds.map((x) => (svc.dept(x) || {}).name), ...us.map((x) => svc.nameOf(x))].filter(Boolean).join('; ');
    const recChanged = newU.join(',') !== curU.join(',') || newD.join(',') !== curD.join(',');
    if (recChanged) changes.push({ field: 'internal', label: AMEND_LABEL.internal, before: recText(curU, curD), after: recText(newU, newD) });
    const fileIds = svc.uniq(req.body.file_ids);
    if (fileIds.length) {
      const names = db.all(`SELECT original_name FROM files WHERE id IN (${fileIds.map(() => '?').join(',')})`, ...fileIds).map((x) => x.original_name);
      changes.push({ field: 'files', label: AMEND_LABEL.files, before: '', after: names.join('; ') });
    }
    if (!changes.length) throw badRequest('Không có nội dung nào thay đổi');
    const version = svc.nextVersion('out', d.id);
    const snapshot = {
      ...Object.fromEntries(AMEND.map((k) => [k, d[k] ?? null])), symbol: d.symbol, internal_user_ids: curU, internal_dept_ids: curD,
      signed_file_ids: db.all(`SELECT id FROM files WHERE entity = 'doc_outgoing_signed' AND entity_id = ? AND deleted_at IS NULL`, d.id).map((x) => x.id),
    };
    const newRecipients = recChanged ? [...newU.filter((u) => !curU.includes(u)), ...newD.filter((x) => !curD.includes(x)).flatMap((x) => svc.deptMembers(x))] : [];
    db.tx(() => {
      svc.saveVersion('out', d.id, version, snapshot, changes, reason, me.id);
      if (Object.keys(data).length) db.update('doc_outgoing', d.id, { ...data, updated_at: T() });
      if (recChanged) setRecipients(d.id, newU, newD);
      if (fileIds.length) { files.attach(me, fileIds, 'doc_outgoing_signed', d.id); svc.syncSecureFiles('out', d.id); }
      svc.refreshSearchOut(d.id);
      svc.hist('out', d.id, me.id, 'amend', `sửa đổi sau phát hành (lần ${version}): ${changes.map((c) => c.label.toLowerCase()).join(', ')}. Lý do: ${reason}`);
    });
    const fresh = svc.getOut(d.id);
    notifyOut(fresh, [d.drafter_id, d.signer_id], 'Văn bản đã phát hành được sửa đổi', `Lý do: ${reason}`.slice(0, 300), me.id);
    if (newRecipients.length) notifyOut(fresh, newRecipients, 'Văn bản gửi đến bạn/phòng bạn', svc.isSecret(fresh) ? null : fresh.summary.slice(0, 200), me.id);
    audit.log(req, 'doc_outgoing.amend', 'doc_outgoing', d.id, `Sửa văn bản đi ${d.symbol} sau phát hành: ${reason}`.slice(0, 500), { changes: changes.map((c) => c.field), version });
    res.json({ ok: true, version });
  }));
}

module.exports = { buildOutgoingRoutes };
