'use strict';
/**
 * API VĂN BẢN ĐẾN: vào sổ (số đến tự tăng theo năm) → trình lãnh đạo → chỉ đạo, phân công (tự tạo công việc)
 * → theo dõi tiến độ → hoàn thành xử lý; chuyển để biết; lưu; văn bản mật chỉ người được chỉ định xem.
 */
const C = require('./constants');
const { ah, validate, badRequest, forbidden, notFound, toInt, sendCsv, now, today, unaccent } = require('../../core/http');

const P = C.PERM;
const fmtD = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');

const inSchema = {
  received_date: { type: 'date', required: true, label: 'Ngày đến' },
  symbol: { type: 'string', max: 120, label: 'Số, ký hiệu' },
  doc_date: { type: 'date', label: 'Ngày văn bản' },
  issuer: { type: 'string', required: true, max: 300, label: 'Cơ quan ban hành' },
  type_code: { type: 'enum', values: C.IN_TYPE_CODES, label: 'Loại văn bản' },
  summary: { type: 'string', required: true, max: 3000, label: 'Trích yếu' },
  urgency: { type: 'enum', values: Object.keys(C.URGENCY), label: 'Độ khẩn' },
  secrecy: { type: 'enum', values: Object.keys(C.SECRECY), label: 'Độ mật' },
  pages: { type: 'int', min: 0, max: 100000, label: 'Số trang' },
  channel: { type: 'enum', values: Object.keys(C.CHANNEL), label: 'Phương thức nhận' },
  due_date: { type: 'date', label: 'Hạn xử lý' },
  note: { type: 'string', max: 3000 },
  effective_date: { type: 'date', label: 'Ngày có hiệu lực' },
  expiry_date: { type: 'date', label: 'Ngày hết hiệu lực' },
  secret_until: { type: 'date', label: 'Thời hạn bảo vệ bí mật nhà nước' },
};

function buildIncomingRoutes(r, ctx, svc) {
  const { db, rbac, audit, notify, files, auth } = ctx;
  const T = () => now();

  const loadIn = (req) => {
    const d = svc.getIn(toInt(req.params.id));
    if (!d) throw notFound('Không tìm thấy văn bản đến');
    if (!svc.canViewIn(req.user, d)) throw forbidden('Bạn không có quyền xem văn bản này');
    return d;
  };
  const urgentTag = (d) => (d.urgency && d.urgency !== 'normal' ? `[${C.URGENCY[d.urgency].toUpperCase()}] ` : '');
  const notifyIn = (d, ids, title, body, actorId) => notify.send(ids, {
    type: 'doc.incoming', title: `${urgentTag(d)}${title}: ${svc.inTitle(d)}`.slice(0, 300), body,
    link: `/docs/incoming/${d.id}`, entity: 'doc_incoming', entityId: d.id, actorId,
  });
  const usersOfDepts = (deptIds) => deptIds.flatMap((id) => svc.deptMembers(id));

  // ------------------------------------------------------------ Danh sách
  function listQuery(user, q) {
    const where = ['i.deleted_at IS NULL']; const params = [];
    const vis = svc.inVisibleWhere(user, 'i');
    where.push(vis.where); params.push(...vis.params);
    const uid = user.id;
    switch (q.scope) {
      case 'direct': where.push(`i.status = 'pending_direction' AND i.leader_id = ?`); params.push(uid); break;
      case 'todo':
        where.push(`((i.status = 'pending_direction' AND i.leader_id = ?) OR (i.status = 'processing' AND EXISTS (SELECT 1 FROM doc_incoming_assignees x
                     WHERE x.doc_id = i.id AND x.user_id = ? AND x.role IN ('main','collab','handler'))))`);
        params.push(uid, uid); break;
      case 'mine': where.push(`EXISTS (SELECT 1 FROM doc_incoming_assignees x WHERE x.doc_id = i.id AND x.user_id = ? AND x.role IN ('main','collab','handler'))`); params.push(uid); break;
      case 'info':
        where.push(`EXISTS (SELECT 1 FROM doc_incoming_assignees x WHERE x.doc_id = i.id AND x.role = 'info' AND (x.user_id = ? OR (x.user_id IS NULL AND x.dept_id = ?)))`);
        params.push(uid, user.department_id || 0); break;
      default: break;
    }
    if (q.year) { where.push('i.year = ?'); params.push(toInt(q.year)); }
    if (q.status === 'open') where.push(`i.status IN ('registered','pending_direction','processing')`);
    else if (q.status) { where.push('i.status = ?'); params.push(String(q.status)); }
    if (q.urgency) { where.push('i.urgency = ?'); params.push(String(q.urgency)); }
    if (q.type_code) { where.push('i.type_code = ?'); params.push(String(q.type_code)); }
    if (q.from) { where.push('i.received_date >= ?'); params.push(String(q.from).slice(0, 10)); }
    if (q.to) { where.push('i.received_date <= ?'); params.push(String(q.to).slice(0, 10)); }
    if (q.overdue === '1') { where.push(`i.status IN ('registered','pending_direction','processing') AND i.due_date < ?`); params.push(today()); }
    if (q.q) {
      const words = unaccent(q.q).split(/\s+/).filter(Boolean).slice(0, 8);
      for (const w of words) { where.push('i.search_text LIKE ?'); params.push(`%${w}%`); }
    }
    // Tìm kiếm nâng cao: cơ quan ban hành, khoảng ngày văn bản, hiệu lực, nhãn, trường tùy chỉnh
    if (q.issuer) { where.push('i.issuer LIKE ?'); params.push(`%${String(q.issuer).trim()}%`); }
    if (q.doc_from) { where.push('i.doc_date >= ?'); params.push(String(q.doc_from).slice(0, 10)); }
    if (q.doc_to) { where.push('i.doc_date <= ?'); params.push(String(q.doc_to).slice(0, 10)); }
    if (q.secrecy === 'secret') where.push(`i.secrecy <> 'normal'`);
    else if (q.secrecy && C.SECRECY[q.secrecy]) { where.push('i.secrecy = ?'); params.push(q.secrecy); }
    svc.advFilters('in', 'i', q, where, params);
    return { where: where.join(' AND '), params };
  }
  const LIST_SQL = (where) => `SELECT i.*, mu.full_name AS main_user_name, md.name AS main_dept_name, lu.full_name AS leader_name, ${svc.tagNamesSql('in', 'i')},
      (SELECT COUNT(*) FROM files f WHERE f.entity IN ('doc_incoming','doc_incoming_mat') AND f.entity_id = i.id AND f.deleted_at IS NULL) AS file_count
    FROM doc_incoming i LEFT JOIN users mu ON mu.id = i.main_user_id LEFT JOIN departments md ON md.id = i.main_dept_id
    LEFT JOIN users lu ON lu.id = i.leader_id WHERE ${where}`;
  const decorate = (d, td = today()) => {
    d.overdue = !!(d.due_date && ['registered', 'pending_direction', 'processing'].includes(d.status) && d.due_date < td);
    d.type_name = (C.TYPE[d.type_code] || {}).name || '';
    delete d.search_text;
    svc.decorateExt('in', d, td);
    return d;
  };

  r.get('/incoming', (req, res) => {
    const { where, params } = listQuery(req.user, req.query);
    const limit = Math.min(5000, toInt(req.query.limit) || 1000);
    const rows = db.all(`${LIST_SQL(where)} ORDER BY i.year DESC, i.number DESC LIMIT ${limit}`, ...params).map((d) => decorate(d));
    if (['csv', 'xlsx'].includes(req.query.format)) {
      return sendCsv(res, `van-ban-den-${req.query.year || 'tat-ca'}.csv`, [
        { label: 'Số đến', value: (d) => `${d.number}/${d.year}` }, { label: 'Ngày đến', value: (d) => fmtD(d.received_date) },
        { label: 'Số, ký hiệu', key: 'symbol' }, { label: 'Ngày văn bản', value: (d) => fmtD(d.doc_date) },
        { label: 'Cơ quan ban hành', key: 'issuer' }, { label: 'Loại', key: 'type_name' },
        { label: 'Trích yếu', value: (d) => (svc.isSecret(d) ? '(Văn bản mật)' : d.summary) },
        { label: 'Độ khẩn', value: (d) => C.URGENCY[d.urgency] }, { label: 'Độ mật', value: (d) => C.SECRECY[d.secrecy] },
        { label: 'Số trang', key: 'pages' }, { label: 'Phương thức nhận', value: (d) => C.CHANNEL[d.channel] || '' },
        { label: 'Lãnh đạo được trình', key: 'leader_name' }, { label: 'Chủ trì xử lý', value: (d) => d.main_dept_name || d.main_user_name || '' },
        { label: 'Hạn xử lý', value: (d) => fmtD(d.due_date) }, { label: 'Trạng thái', value: (d) => (d.overdue ? 'Quá hạn' : C.IN_STATUS[d.status]) },
        { label: 'Hiệu lực', value: (d) => (d.validity ? C.VALIDITY[d.validity] : '') }, { label: 'Nhãn', value: (d) => d.tags.join(', ') },
        ...svc.customFields('in').map((f) => ({ label: f.label, value: (d) => (svc.isSecret(d) ? '' : d.custom[f.code] ?? '') })),
      ], rows);
    }
    res.json(rows);
  });

  r.get('/incoming/counts', (req, res) => {
    const out = {};
    for (const scope of ['todo', 'direct', 'mine', 'info']) {
      const { where, params } = listQuery(req.user, { scope, status: scope === 'info' ? '' : 'open' });
      out[scope] = db.value(`SELECT COUNT(*) FROM doc_incoming i WHERE ${where}`, ...params);
    }
    res.json(out);
  });

  /** Gợi ý cơ quan ban hành — CHỈ từ văn bản đến người dùng được xem (không lộ cơ quan của văn bản mật/không liên quan). */
  r.get('/incoming/issuers', (req, res) => {
    const q = String(req.query.q || '').trim();
    const vis = svc.inVisibleWhere(req.user, 'i');
    const rows = db.all(`SELECT i.issuer AS issuer, COUNT(*) AS n, MAX(i.id) AS last FROM doc_incoming i WHERE i.deleted_at IS NULL AND ${vis.where}
                         GROUP BY i.issuer ORDER BY n DESC, last DESC LIMIT 300`, ...vis.params);
    const nq = unaccent(q);
    res.json(rows.filter((x) => !nq || unaccent(x.issuer).includes(nq)).slice(0, 50).map((x) => x.issuer));
  });

  r.get('/incoming/next-number', auth.requirePerm(P.inManage), (req, res) => {
    const year = toInt(req.query.year) || Number(today().slice(0, 4));
    res.json({ year, number: svc.nextInNumber(year) });
  });

  /** Danh sách rút gọn để chọn "trả lời văn bản đến số …" / liên kết. */
  r.get('/incoming/options', (req, res) => {
    const { where, params } = svc.inVisibleWhere(req.user, 'i');
    const rows = db.all(`SELECT i.id, i.number, i.year, i.symbol, i.issuer, i.summary, i.secrecy, i.status FROM doc_incoming i
                         WHERE i.deleted_at IS NULL AND ${where} ORDER BY i.year DESC, i.number DESC LIMIT 400`, ...params);
    res.json(rows.map((d) => ({ id: d.id, status: d.status, label: `Số đến ${d.number}/${d.year}${d.symbol ? ` – ${d.symbol}` : ''} – ${d.issuer}${svc.isSecret(d) ? '' : ` – ${String(d.summary).slice(0, 80)}`}` })));
  });

  // ------------------------------------------------------------ Vào sổ
  r.post('/incoming', auth.requirePerm(P.inManage), ah(async (req, res) => {
    const data = validate(req.body, inSchema);
    data.urgency = data.urgency || 'normal';
    data.secrecy = data.secrecy || 'normal';
    data.type_code = data.type_code || 'CV';
    if (data.received_date > today()) throw badRequest('Ngày đến không được sau ngày hôm nay');
    if (data.doc_date && data.doc_date > data.received_date) throw badRequest('Ngày văn bản không được sau ngày đến');
    if (!data.due_date) data.due_date = null;
    if (data.effective_date && data.expiry_date && data.expiry_date <= data.effective_date) throw badRequest('Ngày hết hiệu lực phải sau ngày có hiệu lực');
    data.custom_json = svc.normCustom('in', data.type_code, req.body.custom || {}, null);
    if (data.secrecy !== 'normal') {
      data.secret_marks = svc.normMarks(req.body.secret_marks) || null;
      if (!data.secret_until) data.secret_until = svc.defaultSecretUntil(data.secrecy, data.doc_date || data.received_date);
    } else { data.secret_until = null; }
    const year = Number(data.received_date.slice(0, 4));
    const leaderId = toInt(req.body.leader_id);
    if (leaderId && !svc.leaders().includes(leaderId)) throw badRequest('Người được trình không có quyền chỉ đạo văn bản');
    const viewerIds = svc.uniq(req.body.viewer_ids);
    const t = T();
    const { id, number } = db.tx(() => {
      const n = svc.nextInNumber(year);
      const newId = db.insert('doc_incoming', {
        ...data, year, number: n, status: 'registered', created_by: req.user.id, created_at: t, updated_at: t,
      });
      if (data.secrecy !== 'normal') svc.setViewers(newId, viewerIds);
      files.attach(req.user, req.body.file_ids || [], 'doc_incoming', newId);
      svc.syncSecureFiles('in', newId);
      if (req.body.tag_ids) svc.setTags('in', newId, req.body.tag_ids);
      svc.refreshSearchIn(newId);
      svc.hist('in', newId, req.user.id, 'register', `vào sổ văn bản đến số ${n}/${year}`);
      if (leaderId) {
        db.update('doc_incoming', newId, { status: 'pending_direction', leader_id: leaderId, submitted_at: t, submitted_by: req.user.id, submit_note: req.body.submit_note || null });
        svc.hist('in', newId, req.user.id, 'submit', `trình ${svc.nameOf(leaderId)} cho ý kiến chỉ đạo`);
      }
      return { id: newId, number: n };
    });
    const d = svc.getIn(id);
    if (leaderId) notifyIn(d, [leaderId], 'Trình cho ý kiến chỉ đạo', req.body.submit_note || null, req.user.id);
    if (d.secrecy !== 'normal') notifyIn(d, viewerIds, 'Bạn được chỉ định xem văn bản mật', null, req.user.id);
    audit.log(req, 'doc_incoming.create', 'doc_incoming', id, `Vào sổ văn bản đến số ${number}/${year}`, { symbol: data.symbol, issuer: data.issuer });
    if (ctx.events) {
      ctx.events.emit('docs.incoming.created', {
        id, type: 'doc_incoming', title: svc.isSecret(d) ? `${svc.inLabel(d)} (văn bản mật)` : `${svc.inLabel(d)}: ${d.summary}`.slice(0, 300),
        actor_id: req.user.id, number, year, urgency: d.urgency, secret: svc.isSecret(d), leader_id: d.leader_id || null, link: `/docs/incoming/${id}`,
      });
    }
    res.json({ id, number, year });
  }));

  // ------------------------------------------------------------ Chi tiết
  r.get('/incoming/:id', (req, res) => {
    const d = loadIn(req);
    const me = req.user;
    const full = decorate(db.get(LIST_SQL('i.id = ?'), d.id));
    full.assignees = svc.assigneeRows(d.id);
    full.viewers = db.all('SELECT user_id FROM doc_incoming_viewers WHERE doc_id = ?', d.id).map((x) => x.user_id);
    full.tasks = svc.linkedTasks(d.id);
    // Văn bản đi trả lời: người không được xem văn bản đi đó chỉ biết "đã có văn bản trả lời" — không ký hiệu, trích yếu.
    const ro = d.reply_outgoing_id ? db.get('SELECT id, symbol, summary, issued_date, status FROM doc_outgoing WHERE id = ? AND deleted_at IS NULL', d.reply_outgoing_id) : null;
    full.reply_outgoing = ro && !svc.canViewOut(me, ro) ? { id: ro.id, can_view: false } : ro || null;
    full.replies = db.all(`SELECT id, symbol, summary, status, issued_date FROM doc_outgoing WHERE reply_to_incoming_id = ? AND deleted_at IS NULL ORDER BY id`, d.id)
      .filter((o) => svc.canViewOut(me, o));
    full.history = svc.history('in', d.id);
    full.directed_by_name = svc.nameOf(d.directed_by);
    full.dept_note_by_name = svc.nameOf(d.dept_note_by);
    full.handler_note_by_name = svc.nameOf(d.handler_note_by);
    full.completed_by_name = svc.nameOf(d.completed_by);
    full.created_by_name = svc.nameOf(d.created_by);
    full.secret_marks = svc.marksOf(d);
    full.relation_count = db.value('SELECT COUNT(*) FROM doc_relations WHERE deleted_at IS NULL AND ((from_kind = ? AND from_id = ?) OR (to_kind = ? AND to_id = ?))', 'in', d.id, 'in', d.id) || 0;
    if (svc.isSecret(d)) svc.syncSecureFiles('in', d.id);
    const af = svc.fileOfDoc('in', d.id);
    full.archive_file = af ? { ...af, can_view: svc.canViewFile(me, af) } : null;
    const manage = svc.canManageIn(me);
    const direct = svc.canDirect(me, d);
    const assignee = svc.isAssignee(d.id, me.id);
    const mainOrHead = svc.isMainOrHead(me, d);
    full.perm = {
      manage, direct,
      edit: manage && d.status !== 'done',
      remove: manage && d.status === 'registered',
      submit: manage && ['registered', 'pending_direction'].includes(d.status),
      doDirect: direct && ['registered', 'pending_direction'].includes(d.status),
      archive: manage && ['registered', 'pending_direction'].includes(d.status),
      forward: manage || direct || mainOrHead || d.leader_id === me.id,
      deptOpinion: d.status === 'processing' && mainOrHead,
      handlerOpinion: d.status === 'processing' && assignee,
      complete: d.status === 'processing' && (mainOrHead || svc.isAssignee(d.id, me.id, ['main', 'handler']) || manage || direct),
      reopen: ['done', 'archived'].includes(d.status) && (manage || direct),
      viewers: d.secrecy !== 'normal' && (manage || direct),
      upload: manage || d.created_by === me.id,
    };
    // Đánh dấu đã xem phân công
    db.run('UPDATE doc_incoming_assignees SET read_at = ? WHERE doc_id = ? AND user_id = ? AND read_at IS NULL', T(), d.id, me.id);
    res.json(full);
  });

  // ------------------------------------------------------------ Sửa / xóa
  r.put('/incoming/:id', ah(async (req, res) => {
    const d = loadIn(req);
    if (!svc.canManageIn(req.user)) throw forbidden('Chỉ văn thư được sửa thông tin vào sổ');
    if (d.status === 'done') throw badRequest('Văn bản đã xử lý xong, không sửa thông tin vào sổ');
    const data = validate(req.body, inSchema, { partial: true });
    if (data.received_date && Number(data.received_date.slice(0, 4)) !== d.year) throw badRequest('Không đổi được năm của sổ văn bản đến (số đến đã cấp theo năm)');
    const eff = data.effective_date !== undefined ? data.effective_date : d.effective_date;
    const exp = data.expiry_date !== undefined ? data.expiry_date : d.expiry_date;
    if (eff && exp && exp <= eff) throw badRequest('Ngày hết hiệu lực phải sau ngày có hiệu lực');
    if (req.body.custom !== undefined) data.custom_json = svc.normCustom('in', data.type_code || d.type_code, req.body.custom, d.custom_json);
    const secrecy = data.secrecy || d.secrecy;
    if (secrecy !== 'normal') {
      const mk = svc.normMarks(req.body.secret_marks);
      if (mk !== undefined) data.secret_marks = mk;
      if (!data.secret_until && !d.secret_until) data.secret_until = svc.defaultSecretUntil(secrecy, data.doc_date || d.doc_date || d.received_date);
    } else if (d.secrecy !== 'normal') { data.secret_until = null; data.secret_marks = null; }
    const changes = Object.keys(data).filter((k) => data[k] !== d[k]);
    db.tx(() => {
      db.update('doc_incoming', d.id, { ...data, updated_at: T() });
      if (req.body.viewer_ids && (data.secrecy || d.secrecy) !== 'normal') svc.setViewers(d.id, req.body.viewer_ids);
      svc.syncSecureFiles('in', d.id);
      if (req.body.tag_ids !== undefined) svc.setTags('in', d.id, req.body.tag_ids || []);
      svc.refreshSearchIn(d.id);
      if (changes.length) svc.hist('in', d.id, req.user.id, 'update', `sửa thông tin vào sổ (${changes.join(', ')})`);
    });
    audit.log(req, 'doc_incoming.update', 'doc_incoming', d.id, `Sửa văn bản đến số ${d.number}/${d.year}`, data);
    res.json({ ok: true });
  }));

  r.delete('/incoming/:id', ah(async (req, res) => {
    const d = loadIn(req);
    if (!svc.canManageIn(req.user)) throw forbidden();
    if (d.status !== 'registered') throw badRequest('Chỉ xóa được văn bản vừa vào sổ, chưa trình/chuyển');
    if (svc.signingPending('in', d.id)) throw badRequest(C.SIGNING_LOCKED);
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 1000, label: 'Lý do xóa' } });
    db.update('doc_incoming', d.id, { deleted_at: T() });
    svc.hist('in', d.id, req.user.id, 'delete', `xóa khỏi sổ: ${reason}`);
    audit.log(req, 'doc_incoming.delete', 'doc_incoming', d.id, `Xóa văn bản đến số ${d.number}/${d.year}: ${reason}`);
    res.json({ ok: true });
  }));

  r.post('/incoming/:id/viewers', ah(async (req, res) => {
    const d = loadIn(req);
    if (!svc.canManageIn(req.user) && !svc.canDirect(req.user, d)) throw forbidden();
    if (d.secrecy === 'normal') throw badRequest('Chỉ chỉ định người xem đối với văn bản mật');
    const before = new Set(db.all('SELECT user_id FROM doc_incoming_viewers WHERE doc_id = ?', d.id).map((x) => x.user_id));
    const ids = svc.uniq(req.body.user_ids);
    db.tx(() => { svc.setViewers(d.id, ids); svc.hist('in', d.id, req.user.id, 'viewers', `chỉ định người được xem: ${ids.map(svc.nameOf).join(', ') || '(không có)'}`); });
    notifyIn(d, ids.filter((x) => !before.has(x)), 'Bạn được chỉ định xem văn bản mật', null, req.user.id);
    audit.log(req, 'doc_incoming.viewers', 'doc_incoming', d.id, 'Chỉ định người xem văn bản mật', { ids });
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Trình lãnh đạo
  r.post('/incoming/:id/submit', ah(async (req, res) => {
    const d = loadIn(req);
    if (!svc.canManageIn(req.user)) throw forbidden('Chỉ văn thư được trình văn bản đến');
    if (!['registered', 'pending_direction'].includes(d.status)) throw badRequest('Văn bản đã được chỉ đạo xử lý');
    const { leader_id: leaderId, note } = validate(req.body, { leader_id: { type: 'int', required: true, label: 'Lãnh đạo được trình' }, note: { type: 'string', max: 2000 } });
    if (!svc.leaders().includes(leaderId)) throw badRequest('Người được trình không có quyền chỉ đạo văn bản (Giám đốc/Phó Giám đốc)');
    db.tx(() => {
      db.update('doc_incoming', d.id, { status: 'pending_direction', leader_id: leaderId, submitted_at: T(), submitted_by: req.user.id, submit_note: note || null, updated_at: T() });
      svc.hist('in', d.id, req.user.id, 'submit', `trình ${svc.nameOf(leaderId)} cho ý kiến chỉ đạo${note ? `: ${note}` : ''}`);
    });
    notifyIn(d, [leaderId], 'Trình cho ý kiến chỉ đạo', note || null, req.user.id);
    audit.log(req, 'doc_incoming.submit', 'doc_incoming', d.id, `Trình ${svc.nameOf(leaderId)} văn bản đến số ${d.number}/${d.year}`);
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Chỉ đạo, phân công
  r.post('/incoming/:id/direct', ah(async (req, res) => {
    const d = loadIn(req);
    if (!svc.canDirect(req.user, d)) throw forbidden('Bạn không phải lãnh đạo được trình văn bản này');
    if (!['registered', 'pending_direction'].includes(d.status)) throw badRequest('Văn bản đã có ý kiến chỉ đạo');
    const b = validate(req.body, {
      direction: { type: 'string', required: true, max: 5000, label: 'Ý kiến chỉ đạo' },
      mode: { type: 'enum', values: ['assign', 'info'], required: true, label: 'Hình thức' },
      main_user_id: { type: 'int' }, main_dept_id: { type: 'int' },
      collab_user_ids: { type: 'array', of: 'int' }, collab_dept_ids: { type: 'array', of: 'int' },
      info_user_ids: { type: 'array', of: 'int' }, info_dept_ids: { type: 'array', of: 'int' },
      due_date: { type: 'date', label: 'Hạn xử lý' },
    });
    const me = req.user;
    const t = T();
    let mainUser = null; let mainDept = null; let collabs = []; let due = null;
    if (b.mode === 'assign') {
      if (b.main_user_id) { mainUser = b.main_user_id; mainDept = b.main_dept_id || null; }
      else if (b.main_dept_id) {
        mainDept = b.main_dept_id;
        mainUser = svc.deptHead(mainDept);
        if (!mainUser) throw badRequest(`${(svc.dept(mainDept) || {}).name || 'Phòng'} chưa có trưởng phòng/phụ trách — hãy chọn người chủ trì cụ thể`);
      } else throw badRequest('Cần chọn người hoặc phòng chủ trì xử lý');
      if (!db.get(`SELECT 1 FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL`, mainUser)) throw badRequest('Người chủ trì không hợp lệ');
      const collabDeptHeads = [];
      for (const dep of svc.uniq(b.collab_dept_ids)) {
        const h = svc.deptHead(dep);
        if (!h) throw badRequest(`${(svc.dept(dep) || {}).name || 'Phòng phối hợp'} chưa có trưởng phòng/phụ trách`);
        collabDeptHeads.push([h, dep]);
      }
      collabs = [...svc.uniq(b.collab_user_ids).map((u) => [u, null]), ...collabDeptHeads].filter(([u]) => u !== mainUser);
      due = b.due_date || d.due_date || svc.defaultDue(today());
      if (due < d.received_date) throw badRequest('Hạn xử lý không được trước ngày đến');
    }
    const infoUsers = svc.uniq(b.info_user_ids);
    const infoDepts = svc.uniq(b.info_dept_ids);
    let taskId = null;
    db.tx(() => {
      const upd = { direction: b.direction, directed_by: me.id, directed_at: t, updated_at: t, leader_id: d.leader_id || me.id };
      if (b.mode === 'assign') Object.assign(upd, { status: 'processing', main_user_id: mainUser, main_dept_id: mainDept, due_date: due });
      else Object.assign(upd, { status: 'archived', archived_note: 'Lãnh đạo chỉ đạo: để biết, lưu' });
      db.update('doc_incoming', d.id, upd);
      if (b.mode === 'assign') {
        svc.addAssignee(d.id, { userId: mainUser, deptId: mainDept, role: 'main', by: me.id });
        for (const [u, dep] of collabs) svc.addAssignee(d.id, { userId: u, deptId: dep, role: 'collab', by: me.id });
      }
      for (const u of infoUsers) svc.addAssignee(d.id, { userId: u, role: 'info', by: me.id });
      for (const dep of infoDepts) svc.addAssignee(d.id, { userId: null, deptId: dep, role: 'info', by: me.id });
      if (b.mode === 'assign' && ctx.tasksService) {
        const fresh = svc.getIn(d.id);
        const secret = svc.isSecret(fresh);
        // Văn bản mật: công việc hiển thị theo quy tắc của module Công việc (quản trị đọc được) → mô tả CHỈ ghi số đến,
        // không cơ quan ban hành, ký hiệu, trích yếu hay nguyên văn ý kiến chỉ đạo.
        const lines = secret ? [svc.secretNote(fresh), `Xem văn bản: /#/docs/incoming/${fresh.id}`] : [
          `${svc.inLabel(fresh)} (ngày đến ${fmtD(fresh.received_date)})`,
          `Số, ký hiệu: ${fresh.symbol || '—'}${fresh.doc_date ? ` ngày ${fmtD(fresh.doc_date)}` : ''} của ${fresh.issuer}`,
          `Trích yếu: ${fresh.summary}`,
          `Ý kiến chỉ đạo của ${me.full_name}: ${b.direction}`,
          `Xem văn bản: /#/docs/incoming/${fresh.id}`,
        ];
        taskId = ctx.tasksService.create(me, {
          title: (secret ? `Xử lý ${svc.inLabel(fresh).toLowerCase()} (văn bản mật)` : `Xử lý VB đến số ${fresh.number}/${fresh.year}: ${fresh.summary}`).slice(0, 480),
          description: lines.join('\n'),
          expected_output: 'Kết quả xử lý văn bản đến; dự thảo văn bản trả lời (nếu có)',
          assignee_id: mainUser, collaborators: collabs.map(([u]) => u), due_date: due,
          priority: C.URGENCY_PRIORITY[fresh.urgency] || 'normal',
          source_type: 'doc_incoming', source_id: fresh.id,
        });
        db.update('doc_incoming', d.id, { task_id: taskId });
      }
      const who = b.mode === 'assign'
        ? `giao ${mainDept ? `${(svc.dept(mainDept) || {}).name} (${svc.nameOf(mainUser)})` : svc.nameOf(mainUser)} chủ trì${collabs.length ? `, phối hợp: ${collabs.map(([u]) => svc.nameOf(u)).join(', ')}` : ''}; hạn ${fmtD(due)}`
        : 'chỉ để biết, lưu';
      svc.hist('in', d.id, me.id, 'direct', `cho ý kiến chỉ đạo: “${b.direction}” — ${who}${taskId ? ` (tạo công việc #${taskId})` : ''}`);
    });
    const fresh = svc.getIn(d.id);
    // Văn bản mật: thông báo KHÔNG kèm nguyên văn ý kiến chỉ đạo (người nhận mở văn bản trong Văn thư nếu có quyền).
    const body = svc.isSecret(fresh) ? svc.secretNote(fresh) : b.direction;
    if (b.mode === 'assign' && !ctx.tasksService) {
      notifyIn(fresh, [mainUser], 'Bạn được giao chủ trì xử lý', body, me.id);
      notifyIn(fresh, collabs.map(([u]) => u), 'Bạn được giao phối hợp xử lý', body, me.id);
    }
    notifyIn(fresh, [...infoUsers, ...usersOfDepts(infoDepts)], 'Chuyển để biết', body, me.id);
    notifyIn(fresh, [...svc.clerks(), fresh.created_by], 'Đã có ý kiến chỉ đạo', body, me.id);
    audit.log(req, 'doc_incoming.direct', 'doc_incoming', d.id, `Chỉ đạo văn bản đến số ${d.number}/${d.year}`, { mode: b.mode, mainUser, mainDept, taskId });
    res.json({ ok: true, task_id: taskId });
  }));

  // ------------------------------------------------------------ Chuyển để biết
  r.post('/incoming/:id/forward', ah(async (req, res) => {
    const d = loadIn(req);
    const me = req.user;
    if (!(svc.canManageIn(me) || svc.canDirect(me, d) || svc.isMainOrHead(me, d) || d.leader_id === me.id)) throw forbidden();
    const b = validate(req.body, { user_ids: { type: 'array', of: 'int' }, dept_ids: { type: 'array', of: 'int' }, note: { type: 'string', max: 2000 } });
    const users = svc.uniq(b.user_ids); const depts = svc.uniq(b.dept_ids);
    if (!users.length && !depts.length) throw badRequest('Chọn người hoặc phòng nhận');
    if (svc.isSecret(d) && depts.length) throw badRequest('Văn bản mật chỉ chuyển đích danh người nhận, không chuyển cả phòng');
    db.tx(() => {
      for (const u of users) svc.addAssignee(d.id, { userId: u, role: 'info', note: b.note || null, by: me.id });
      for (const dep of depts) svc.addAssignee(d.id, { deptId: dep, role: 'info', note: b.note || null, by: me.id });
      svc.hist('in', d.id, me.id, 'forward', `chuyển để biết: ${[...users.map(svc.nameOf), ...depts.map((x) => (svc.dept(x) || {}).name)].join(', ')}${b.note ? ` — ${b.note}` : ''}`);
    });
    notifyIn(d, [...users, ...usersOfDepts(depts)], `${me.full_name} chuyển để biết`, b.note || null, me.id);
    audit.log(req, 'doc_incoming.forward', 'doc_incoming', d.id, 'Chuyển văn bản đến để biết', { users, depts });
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------ Ý kiến lãnh đạo phòng / người giải quyết (Phiếu giải quyết)
  r.post('/incoming/:id/opinion', ah(async (req, res) => {
    const d = loadIn(req);
    const me = req.user;
    if (d.status !== 'processing') throw badRequest('Văn bản không ở trạng thái đang xử lý');
    const b = validate(req.body, {
      kind: { type: 'enum', values: ['dept', 'handler'], required: true }, text: { type: 'string', required: true, max: 5000, label: 'Ý kiến' },
      assignee_id: { type: 'int' }, due_date: { type: 'date' },
    });
    let subTaskId = null;
    if (b.kind === 'dept') {
      if (!svc.isMainOrHead(me, d)) throw forbidden('Chỉ lãnh đạo phòng chủ trì được ghi ý kiến giao cá nhân');
      if (b.due_date && d.due_date && b.due_date > d.due_date) throw badRequest('Hạn giao cá nhân không được sau hạn xử lý văn bản');
      db.tx(() => {
        db.update('doc_incoming', d.id, { dept_note: b.text, dept_note_by: me.id, dept_note_at: T(), updated_at: T() });
        if (b.assignee_id) {
          svc.addAssignee(d.id, { userId: b.assignee_id, deptId: d.main_dept_id, role: 'handler', note: b.text, by: me.id });
          const parent = d.task_id && ctx.tasksService ? ctx.tasksService.get(d.task_id) : null;
          if (parent && parent.assignee_id === me.id && b.assignee_id !== me.id) {
            subTaskId = ctx.tasksService.create(me, {
              parent_id: parent.id, title: `${svc.isSecret(d) ? `Giải quyết ${svc.inLabel(d).toLowerCase()}` : `Giải quyết VB đến số ${d.number}/${d.year}: ${d.summary}`}`.slice(0, 480),
              description: `${svc.isSecret(d) ? svc.secretNote(d) : `Ý kiến của lãnh đạo phòng: ${b.text}`}\nXem văn bản: /#/docs/incoming/${d.id}`,
              assignee_id: b.assignee_id, due_date: b.due_date || d.due_date, source_type: 'doc_incoming', source_id: d.id,
              priority: C.URGENCY_PRIORITY[d.urgency] || 'normal',
            });
          }
        }
        svc.hist('in', d.id, me.id, 'dept_opinion', `ý kiến lãnh đạo phòng: “${b.text}”${b.assignee_id ? ` — giao ${svc.nameOf(b.assignee_id)} giải quyết${b.due_date ? `, hạn ${fmtD(b.due_date)}` : ''}` : ''}`);
      });
      if (b.assignee_id && !subTaskId) notifyIn(d, [b.assignee_id], `${me.full_name} giao bạn giải quyết`, b.text, me.id);
    } else {
      if (!svc.isAssignee(d.id, me.id)) throw forbidden('Bạn không được phân công xử lý văn bản này');
      db.tx(() => {
        db.update('doc_incoming', d.id, { handler_note: b.text, handler_note_by: me.id, handler_note_at: T(), updated_at: T() });
        svc.hist('in', d.id, me.id, 'handler_opinion', `đề xuất giải quyết: “${b.text}”`);
      });
      notifyIn(d, [d.main_user_id, d.directed_by], `${me.full_name} đề xuất giải quyết`, b.text, me.id);
    }
    audit.log(req, 'doc_incoming.opinion', 'doc_incoming', d.id, `Ý kiến ${b.kind === 'dept' ? 'lãnh đạo phòng' : 'người giải quyết'}`, { text: b.text, assignee: b.assignee_id });
    res.json({ ok: true, task_id: subTaskId });
  }));

  // ------------------------------------------------------------ Hoàn thành xử lý
  r.post('/incoming/:id/complete', ah(async (req, res) => {
    const d = loadIn(req);
    const me = req.user;
    const allowed = svc.isMainOrHead(me, d) || svc.isAssignee(d.id, me.id, ['main', 'handler']) || svc.canManageIn(me) || svc.canDirect(me, d);
    if (!allowed) throw forbidden('Chỉ người chủ trì, văn thư hoặc lãnh đạo được xác nhận hoàn thành xử lý');
    if (d.status !== 'processing') throw badRequest('Văn bản không ở trạng thái đang xử lý');
    const b = validate(req.body, { result: { type: 'string', required: true, max: 10000, label: 'Kết quả xử lý' }, reply_outgoing_id: { type: 'int' } });
    if (b.reply_outgoing_id) {
      const o = svc.getOut(b.reply_outgoing_id);
      if (!o || !svc.canViewOut(me, o)) throw badRequest('Văn bản đi trả lời không hợp lệ');
    }
    db.tx(() => {
      db.update('doc_incoming', d.id, { status: 'done', result: b.result, completed_at: T(), completed_by: me.id, reply_outgoing_id: b.reply_outgoing_id || d.reply_outgoing_id || null, updated_at: T() });
      if (b.reply_outgoing_id) db.run('UPDATE doc_outgoing SET reply_to_incoming_id = COALESCE(reply_to_incoming_id, ?) WHERE id = ?', d.id, b.reply_outgoing_id);
      svc.hist('in', d.id, me.id, 'complete', `hoàn thành xử lý: ${b.result}`);
    });
    notifyIn(d, [d.directed_by, d.leader_id, d.created_by, d.main_user_id], `${me.full_name} báo cáo đã xử lý xong`, b.result.slice(0, 200), me.id);
    audit.log(req, 'doc_incoming.complete', 'doc_incoming', d.id, `Hoàn thành xử lý văn bản đến số ${d.number}/${d.year}`);
    res.json({ ok: true });
  }));

  r.post('/incoming/:id/reopen', ah(async (req, res) => {
    const d = loadIn(req);
    if (!svc.canManageIn(req.user) && !svc.canDirect(req.user, d)) throw forbidden();
    if (!['done', 'archived'].includes(d.status)) throw badRequest('Văn bản đang trong quá trình xử lý');
    const { note } = validate(req.body, { note: { type: 'string', required: true, max: 2000, label: 'Lý do' } });
    const status = d.main_user_id ? 'processing' : 'registered';
    db.tx(() => {
      db.update('doc_incoming', d.id, { status, completed_at: null, updated_at: T() });
      svc.hist('in', d.id, req.user.id, 'reopen', `mở lại để xử lý tiếp: ${note}`);
    });
    notifyIn(d, [d.main_user_id], `${req.user.full_name} mở lại văn bản`, note, req.user.id);
    audit.log(req, 'doc_incoming.reopen', 'doc_incoming', d.id, `Mở lại văn bản đến số ${d.number}/${d.year}`, { note });
    res.json({ ok: true, status });
  }));

  /** Văn thư lưu văn bản chỉ để biết (không trình, không giao xử lý). */
  r.post('/incoming/:id/archive', ah(async (req, res) => {
    const d = loadIn(req);
    if (!svc.canManageIn(req.user)) throw forbidden();
    if (!['registered', 'pending_direction'].includes(d.status)) throw badRequest('Văn bản đã được chỉ đạo xử lý');
    const { note } = validate(req.body, { note: { type: 'string', max: 2000 } });
    db.tx(() => {
      db.update('doc_incoming', d.id, { status: 'archived', archived_note: note || 'Lưu, để biết', updated_at: T() });
      svc.hist('in', d.id, req.user.id, 'archive', `lưu văn bản (chỉ để biết)${note ? `: ${note}` : ''}`);
    });
    audit.log(req, 'doc_incoming.archive', 'doc_incoming', d.id, `Lưu văn bản đến số ${d.number}/${d.year}`);
    res.json({ ok: true });
  }));
  void rbac;
}

module.exports = { buildIncomingRoutes, fmtD };
