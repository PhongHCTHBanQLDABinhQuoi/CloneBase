'use strict';
/**
 * Kiểm kê tài sản: tạo đợt (phạm vi phòng/loại/địa điểm, tổ kiểm kê) → danh sách cần kiểm (chụp số sổ sách) →
 * đánh dấu Có / Không có / Hỏng / Thừa (nhập tay hoặc quét mã QR) → chênh lệch sổ sách – thực tế → biên bản → chốt đợt.
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, now, today, sendCsv } = require('../../core/http');
const { STATUS, ON_BOOK, KIND, AUDIT_RESULT, ASSET_SELECT, parseCodeInput } = require('./service');

module.exports = function auditRoutes(r, ctx) {
  const { db, audit, notify, settings } = ctx;
  const svc = ctx.assetsService;
  const T = () => now();
  r.param('aid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));
  r.param('iid', (req, res, next, id) => (/^\d+$/.test(id) ? next() : next('route')));

  const parseIds = (s) => { try { return (JSON.parse(s || '[]') || []).map(Number).filter(Boolean); } catch { return []; } };
  const members = (aid) => db.all('SELECT user_id FROM ast_audit_members WHERE audit_id = ?', aid).map((x) => x.user_id);
  const loadAudit = (req) => {
    const au = svc.getAudit(toInt(req.params.aid));
    if (!au) throw notFound('Không tìm thấy đợt kiểm kê');
    const role = svc.auditRole(req.user, au);
    if (!role) throw forbidden('Bạn không thuộc tổ kiểm kê của đợt này');
    au.role = role;
    return au;
  };
  const canWork = (au) => ['manage', 'team'].includes(au.role);
  // Duoc CHOT dot kiem ke: nguoi quan ly tai san HOAC to truong cua chinh dot do.
  // Dung chung cho tuyen `close` (chan that) va co `perm.close` cua chi tiet dot, de co hien thi
  // khong bao gio lech voi luat dang ap dung. Luat "dot con mo" do `needOpen` giu.
  const mayClose = (au, user) => au.role === 'manage' || au.leader_id === user.id;
  const needOpen = (au) => { if (au.status !== 'open') throw badRequest('Đợt kiểm kê đã chốt'); };
  const sendAudit = (au, ids, title, body, actorId) => notify.send(ids, {
    type: 'asset', title: `${title}: ${au.name}`, body, link: `/assets/audits/${au.id}`, entity: 'asset_audit', entityId: au.id, actorId,
  });

  function stats(aid) {
    const items = db.all('SELECT result, book_qty, counted_qty, book_cost, book_remaining, in_scope, asset_id FROM ast_audit_items WHERE audit_id = ?', aid);
    const s = {
      total: 0, checked: 0, pending: 0, found: 0, missing: 0, broken: 0, surplus: 0,
      book_qty: 0, book_cost: 0, book_remaining: 0, actual_qty: 0, missing_qty: 0, missing_cost: 0, missing_remaining: 0,
      surplus_qty: 0, surplus_cost: 0, broken_cost: 0, diff_qty: 0,
    };
    for (const it of items) {
      if (it.in_scope) { s.total++; s.book_qty += it.book_qty || 0; s.book_cost += it.book_cost || 0; s.book_remaining += it.book_remaining || 0; }
      s[it.result] = (s[it.result] || 0) + 1;
      if (it.result !== 'pending') s.checked++;
      const counted = it.counted_qty ?? (it.result === 'found' || it.result === 'broken' ? it.book_qty : it.result === 'surplus' ? 1 : 0);
      if (['found', 'broken', 'surplus'].includes(it.result)) s.actual_qty += counted || 0;
      if (it.result === 'missing') { s.missing_qty += it.book_qty || 0; s.missing_cost += it.book_cost || 0; s.missing_remaining += it.book_remaining || 0; }
      if (it.result === 'surplus') { s.surplus_qty += counted || 0; s.surplus_cost += it.book_cost || 0; }
      if (it.result === 'broken') s.broken_cost += it.book_cost || 0;
      // Thiếu một phần số lượng (CCDC)
      if (['found', 'broken'].includes(it.result) && it.counted_qty !== null && it.counted_qty !== undefined && it.in_scope) {
        const d = it.counted_qty - (it.book_qty || 0);
        if (d < 0) s.missing_qty += -d; else if (d > 0) s.surplus_qty += d;
      }
    }
    s.diff_qty = s.actual_qty - s.book_qty;
    return s;
  }

  r.get('/audits', (req, res) => {
    const s = svc.scopeOf(req.user);
    const rows = db.all(`SELECT au.*, u.full_name AS leader_name, cu.full_name AS created_by_name,
        (SELECT COUNT(*) FROM ast_audit_items it WHERE it.audit_id = au.id AND it.in_scope = 1) AS item_count,
        (SELECT COUNT(*) FROM ast_audit_items it WHERE it.audit_id = au.id AND it.result <> 'pending') AS checked_count,
        (SELECT COUNT(*) FROM ast_audit_items it WHERE it.audit_id = au.id AND it.result = 'missing') AS missing_count,
        (SELECT COUNT(*) FROM ast_audit_items it WHERE it.audit_id = au.id AND it.result = 'surplus') AS surplus_count,
        (SELECT COUNT(*) FROM ast_audit_items it WHERE it.audit_id = au.id AND it.result = 'broken') AS broken_count
      FROM ast_audits au LEFT JOIN users u ON u.id = au.leader_id LEFT JOIN users cu ON cu.id = au.created_by
      WHERE au.deleted_at IS NULL ORDER BY au.id DESC`);
    res.json(rows.filter((au) => s.all || au.leader_id === req.user.id || au.created_by === req.user.id || members(au.id).includes(req.user.id)));
  });

  const auditSchema = {
    name: { type: 'string', required: true, max: 300, label: 'Tên đợt kiểm kê' },
    audit_date: { type: 'date', label: 'Ngày kiểm kê' },
    dept_ids: { type: 'array', of: 'int' }, category_ids: { type: 'array', of: 'int' }, location_ids: { type: 'array', of: 'int' },
    kind: { type: 'enum', values: ['', ...Object.keys(KIND)] },
    leader_id: { type: 'int' }, team_ids: { type: 'array', of: 'int' }, note: { type: 'string', max: 2000 },
  };
  r.post('/audits', ah(async (req, res) => {
    if (!svc.canManage(req.user)) throw forbidden('Chỉ người quản lý tài sản được tạo đợt kiểm kê');
    const data = validate(req.body, auditSchema);
    const date = data.audit_date || today();
    const where = ['a.deleted_at IS NULL', `a.status IN (${ON_BOOK.map(() => '?').join(',')})`]; const params = [...ON_BOOK];
    const inList = (col, ids) => { if (ids && ids.length) { where.push(`${col} IN (${ids.map(() => '?').join(',')})`); params.push(...ids); } };
    inList('a.department_id', data.dept_ids); inList('a.category_id', data.category_ids); inList('a.location_id', data.location_ids);
    if (data.kind) { where.push('a.kind = ?'); params.push(data.kind); }
    const assets = db.all(`${ASSET_SELECT} WHERE ${where.join(' AND ')} ORDER BY d.name, a.code`, ...params);
    if (!assets.length) throw badRequest('Không có tài sản nào trong phạm vi đã chọn');
    const year = Number(date.slice(0, 4));
    const closed = svc.loadClosed(assets.length > 300 ? null : assets.map((a) => a.id));
    const id = db.tx(() => {
      const aid = db.insert('ast_audits', {
        code: svc.genAuditCode(date), name: data.name, audit_date: date,
        scope_dept_ids: JSON.stringify(data.dept_ids || []), scope_category_ids: JSON.stringify(data.category_ids || []),
        scope_location_ids: JSON.stringify(data.location_ids || []), scope_kind: data.kind || null,
        leader_id: data.leader_id || req.user.id, status: 'open', note: data.note || null,
        created_by: req.user.id, created_at: T(), updated_at: T(),
      });
      for (const uid of new Set([...(data.team_ids || []), data.leader_id || req.user.id])) db.run('INSERT OR IGNORE INTO ast_audit_members (audit_id, user_id) VALUES (?, ?)', aid, uid);
      for (const a of assets) {
        const v = svc.schedule(a, year, closed);
        db.insert('ast_audit_items', {
          audit_id: aid, asset_id: a.id, book_qty: a.quantity || 1, book_cost: a.original_cost || 0, book_remaining: v.remaining,
          book_status: a.status, book_dept_id: a.department_id, book_holder_id: a.holder_id, book_location_id: a.location_id,
          result: 'pending', in_scope: 1,
        });
      }
      return aid;
    });
    const au = svc.getAudit(id);
    sendAudit(au, members(id), 'Bạn được phân công trong tổ kiểm kê tài sản', `${assets.length} tài sản cần kiểm — ngày ${date.split('-').reverse().join('/')}`, req.user.id);
    audit.log(req, 'asset_audit.create', 'asset_audit', id, `Tạo đợt kiểm kê ${au.code} – ${au.name} (${assets.length} tài sản)`, data);
    res.json({ id, code: au.code, count: assets.length });
  }));

  r.get('/audits/:aid', (req, res) => {
    const au = loadAudit(req);
    au.leader_name = svc.nameOf(au.leader_id);
    au.team = members(au.id);
    au.scope = {
      depts: parseIds(au.scope_dept_ids).map((id) => svc.deptName(id)),
      categories: parseIds(au.scope_category_ids).map((id) => (svc.getCategory(id) || {}).name || `#${id}`),
      locations: parseIds(au.scope_location_ids).map((id) => svc.locName(id)), kind: au.scope_kind ? KIND[au.scope_kind] : null,
    };
    au.items = db.all(`SELECT it.*, a.code, a.name, a.spec, a.serial_no, a.unit, a.kind, c.name AS category_name,
                         d.name AS book_dept_name, u.full_name AS book_holder_name, l.name AS book_location_name, cu.full_name AS checked_by_name
                       FROM ast_audit_items it LEFT JOIN ast_assets a ON a.id = it.asset_id LEFT JOIN ast_categories c ON c.id = a.category_id
                       LEFT JOIN departments d ON d.id = it.book_dept_id LEFT JOIN users u ON u.id = it.book_holder_id
                       LEFT JOIN ast_locations l ON l.id = it.book_location_id LEFT JOIN users cu ON cu.id = it.checked_by
                       WHERE it.audit_id = ? ORDER BY it.in_scope DESC, d.name, a.code, it.id`, au.id);
    au.items.forEach((it) => { it.result_label = AUDIT_RESULT[it.result]; it.book_status_label = STATUS[it.book_status] || ''; });
    au.stats = stats(au.id);
    au.org = { name: settings.get('org.name', ''), parent: settings.get('org.parent', ''), place: svc.cfg('place_name') };
    // `close`: bay dung luat cua tuyen chot dot — co hien thi, tuyen chot van kiem lai y het.
    au.perm = { work: canWork(au) && au.status === 'open', manage: au.role === 'manage', close: mayClose(au, req.user) && au.status === 'open' };
    if (req.query.format === 'csv') {
      return sendCsv(res, `kiem-ke-${au.code}.csv`, [
        { label: 'Mã tài sản', value: (x) => x.code || '' }, { label: 'Tên tài sản', value: (x) => x.name || x.surplus_name },
        { label: 'Loại', key: 'category_name' }, { label: 'Phòng (sổ sách)', key: 'book_dept_name' }, { label: 'Người sử dụng (sổ sách)', key: 'book_holder_name' },
        { label: 'Địa điểm (sổ sách)', key: 'book_location_name' }, { label: 'SL sổ sách', key: 'book_qty' }, { label: 'SL thực tế', key: 'counted_qty' },
        { label: 'Nguyên giá (đồng)', key: 'book_cost' }, { label: 'Giá trị còn lại (đồng)', key: 'book_remaining' },
        { label: 'Kết quả', key: 'result_label' }, { label: 'Ghi chú', key: 'note' }, { label: 'Người kiểm', key: 'checked_by_name' }, { label: 'Thời điểm', key: 'checked_at' },
      ], au.items);
    }
    res.json(au);
  });

  r.put('/audits/:aid', ah(async (req, res) => {
    const au = loadAudit(req);
    if (au.role !== 'manage') throw forbidden();
    needOpen(au);
    const data = validate(req.body, { name: { type: 'string', max: 300 }, audit_date: { type: 'date' }, leader_id: { type: 'int' }, team_ids: { type: 'array', of: 'int' }, note: { type: 'string', max: 2000 }, conclusion: { type: 'string', max: 5000 } }, { partial: true });
    const before = members(au.id);
    db.tx(() => {
      const { team_ids: teamIds, ...rest } = data;
      db.update('ast_audits', au.id, { ...rest, updated_at: T() });
      if (teamIds) {
        db.run('DELETE FROM ast_audit_members WHERE audit_id = ?', au.id);
        for (const uid of new Set([...teamIds, data.leader_id || au.leader_id])) db.run('INSERT OR IGNORE INTO ast_audit_members (audit_id, user_id) VALUES (?, ?)', au.id, uid);
      }
    });
    const added = members(au.id).filter((x) => !before.includes(x));
    if (added.length) sendAudit(au, added, 'Bạn được phân công trong tổ kiểm kê tài sản', null, req.user.id);
    audit.log(req, 'asset_audit.update', 'asset_audit', au.id, `Cập nhật đợt kiểm kê ${au.code}`, data);
    res.json({ ok: true });
  }));

  function markItem(req, au, it, result, countedQty, note) {
    if (!AUDIT_RESULT[result]) throw badRequest('Kết quả không hợp lệ');
    if (result === 'surplus' && it.in_scope) throw badRequest('Tài sản trong danh sách cần kiểm không đánh dấu "Thừa" — dùng "Có" và nhập số lượng thực tế');
    if (result !== 'surplus' && !it.in_scope) throw badRequest('Mục thừa chỉ có kết quả "Thừa"');
    db.update('ast_audit_items', it.id, {
      result, counted_qty: result === 'pending' ? null : (countedQty ?? (result === 'missing' ? 0 : it.counted_qty ?? (it.in_scope ? it.book_qty : 1))),
      note: note !== undefined ? note : it.note, checked_by: result === 'pending' ? null : req.user.id, checked_at: result === 'pending' ? null : T(),
    });
  }

  /** Quét mã QR / nhập mã: đánh dấu Có (hoặc kết quả chỉ định); tài sản ngoài phạm vi → thêm vào mục Thừa. */
  r.post('/audits/:aid/scan', ah(async (req, res) => {
    const au = loadAudit(req);
    if (!canWork(au)) throw forbidden();
    needOpen(au);
    const data = validate(req.body, { code: { type: 'string', required: true, max: 500, label: 'Mã tài sản' }, result: { type: 'enum', values: ['found', 'broken'] }, counted_qty: { type: 'int', min: 0 }, note: { type: 'string', max: 1000 } });
    const p = parseCodeInput(data.code);
    const a = p.id ? svc.getAsset(p.id) : db.get('SELECT * FROM ast_assets WHERE upper(code) = upper(?) AND deleted_at IS NULL', p.code || '');
    if (!a) throw notFound(`Không tìm thấy tài sản có mã "${p.code || p.id}" trên sổ — nếu là tài sản thừa chưa có trên sổ, dùng "Thêm tài sản thừa"`);
    let it = db.get('SELECT * FROM ast_audit_items WHERE audit_id = ? AND asset_id = ?', au.id, a.id);
    let state;
    if (it && it.in_scope) {
      state = it.result === 'pending' ? 'checked' : 'already';
      markItem(req, au, it, data.result || 'found', data.counted_qty, data.note);
    } else if (it) {
      state = 'already_surplus';
    } else {
      const year = Number((au.audit_date || today()).slice(0, 4));
      const full = svc.getAssetFull(a.id);
      const v = svc.schedule(full, year, svc.loadClosed([a.id]));
      const iid = db.insert('ast_audit_items', {
        audit_id: au.id, asset_id: a.id, book_qty: 0, counted_qty: data.counted_qty ?? a.quantity ?? 1, book_cost: a.original_cost, book_remaining: v.remaining,
        book_status: a.status, book_dept_id: a.department_id, book_holder_id: a.holder_id, book_location_id: a.location_id,
        result: 'surplus', in_scope: 0, note: data.note || `Ngoài phạm vi đợt kiểm kê (${STATUS[a.status] || a.status}${a.department_id ? `, ${svc.deptName(a.department_id)}` : ''})`,
        checked_by: req.user.id, checked_at: T(),
      });
      it = { id: iid };
      state = 'surplus_added';
    }
    const item = db.get('SELECT * FROM ast_audit_items WHERE id = ?', it.id);
    item.result_label = AUDIT_RESULT[item.result];
    res.json({ state, asset: { id: a.id, code: a.code, name: a.name }, item, stats: stats(au.id) });
  }));

  r.put('/audits/:aid/items/:iid', ah(async (req, res) => {
    const au = loadAudit(req);
    if (!canWork(au)) throw forbidden();
    needOpen(au);
    const it = db.get('SELECT * FROM ast_audit_items WHERE id = ? AND audit_id = ?', toInt(req.params.iid), au.id);
    if (!it) throw notFound('Không tìm thấy mục kiểm kê');
    const data = validate(req.body, { result: { type: 'enum', values: Object.keys(AUDIT_RESULT), required: true, label: 'Kết quả' }, counted_qty: { type: 'int', min: 0 }, note: { type: 'string', max: 1000 }, surplus_name: { type: 'string', max: 300 } });
    markItem(req, au, it, data.result, data.counted_qty, data.note);
    if (data.surplus_name !== undefined && !it.asset_id) db.update('ast_audit_items', it.id, { surplus_name: data.surplus_name });
    res.json({ ok: true, stats: stats(au.id) });
  }));

  r.post('/audits/:aid/surplus', ah(async (req, res) => {
    const au = loadAudit(req);
    if (!canWork(au)) throw forbidden();
    needOpen(au);
    const data = validate(req.body, { name: { type: 'string', required: true, max: 300, label: 'Tên tài sản thừa' }, quantity: { type: 'int', min: 1, max: 100000 }, value: { type: 'int', min: 0 }, note: { type: 'string', max: 1000 } });
    const id = db.insert('ast_audit_items', {
      audit_id: au.id, asset_id: null, book_qty: 0, counted_qty: data.quantity || 1, book_cost: data.value || 0, book_remaining: data.value || 0,
      result: 'surplus', in_scope: 0, surplus_name: data.name, note: data.note || 'Chưa có trên sổ tài sản', checked_by: req.user.id, checked_at: T(),
    });
    audit.log(req, 'asset_audit.surplus', 'asset_audit', au.id, `Kiểm kê ${au.code}: ghi nhận tài sản thừa "${data.name}"`);
    res.json({ id, stats: stats(au.id) });
  }));

  r.delete('/audits/:aid/items/:iid', ah(async (req, res) => {
    const au = loadAudit(req);
    if (!canWork(au)) throw forbidden();
    needOpen(au);
    const it = db.get('SELECT * FROM ast_audit_items WHERE id = ? AND audit_id = ?', toInt(req.params.iid), au.id);
    if (!it) throw notFound();
    if (it.in_scope) throw badRequest('Chỉ xóa được mục thừa ghi nhận thêm');
    db.run('DELETE FROM ast_audit_items WHERE id = ?', it.id);
    res.json({ ok: true, stats: stats(au.id) });
  }));

  r.post('/audits/:aid/close', ah(async (req, res) => {
    const au = loadAudit(req);
    if (!mayClose(au, req.user)) throw forbidden('Chỉ tổ trưởng kiểm kê hoặc người quản lý tài sản được chốt đợt');
    needOpen(au);
    const data = validate(req.body, { conclusion: { type: 'string', max: 5000 }, apply_broken: { type: 'bool' }, force: { type: 'bool' } });
    const st = stats(au.id);
    if (st.pending && !data.force) throw badRequest(`Còn ${st.pending} tài sản chưa kiểm`, { pending: st.pending });
    const applyBroken = data.apply_broken && svc.canManage(req.user);
    db.tx(() => {
      const items = db.all('SELECT * FROM ast_audit_items WHERE audit_id = ? AND asset_id IS NOT NULL', au.id);
      for (const it of items) {
        const a = svc.getAsset(it.asset_id);
        if (!a) continue;
        if (['found', 'broken', 'surplus'].includes(it.result)) db.update('ast_assets', a.id, { last_audit_id: au.id, last_audited_at: au.audit_date || today() });
        if (it.result === 'broken' && applyBroken && ['in_use', 'unused'].includes(a.status)) {
          db.update('ast_assets', a.id, { status: 'broken', updated_at: T() });
          svc.hist(a.id, req.user.id, 'audit.broken', `kiểm kê ${au.code}: ghi nhận HỎNG`, { auditId: au.id });
        } else if (it.result !== 'pending' && it.in_scope) {
          svc.hist(a.id, req.user.id, 'audit', `kiểm kê ${au.code}: ${AUDIT_RESULT[it.result]}${it.note ? ` (${it.note})` : ''}`, { auditId: au.id });
        }
      }
      db.update('ast_audits', au.id, { status: 'closed', conclusion: data.conclusion || au.conclusion || null, closed_by: req.user.id, closed_at: T(), updated_at: T() });
    });
    const body = `Có ${st.found}, Hỏng ${st.broken}, Không có ${st.missing}, Thừa ${st.surplus}${st.pending ? `, chưa kiểm ${st.pending}` : ''}`;
    sendAudit(au, [...members(au.id), ...svc.managerIds()], 'Đã chốt đợt kiểm kê tài sản', body, req.user.id);
    audit.log(req, 'asset_audit.close', 'asset_audit', au.id, `Chốt đợt kiểm kê ${au.code}: ${body}`, { stats: st, apply_broken: applyBroken });
    res.json({ ok: true, stats: st });
  }));

  r.post('/audits/:aid/reopen', ah(async (req, res) => {
    const au = loadAudit(req);
    if (au.role !== 'manage') throw forbidden();
    if (au.status !== 'closed') throw badRequest('Đợt kiểm kê đang mở');
    db.update('ast_audits', au.id, { status: 'open', closed_at: null, closed_by: null, updated_at: T() });
    audit.log(req, 'asset_audit.reopen', 'asset_audit', au.id, `Mở lại đợt kiểm kê ${au.code}`);
    res.json({ ok: true });
  }));

  r.delete('/audits/:aid', ah(async (req, res) => {
    const au = loadAudit(req);
    if (au.role !== 'manage') throw forbidden();
    if (au.status !== 'open') throw badRequest('Không xóa đợt kiểm kê đã chốt');
    db.update('ast_audits', au.id, { deleted_at: T() });
    audit.log(req, 'asset_audit.delete', 'asset_audit', au.id, `Xóa đợt kiểm kê ${au.code}`);
    res.json({ ok: true });
  }));
};
