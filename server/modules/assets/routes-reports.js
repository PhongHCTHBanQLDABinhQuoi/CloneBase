'use strict';
/**
 * Báo cáo tài sản: tổng hợp theo loại/nguồn/tình trạng/phòng, sổ tài sản cố định, sổ theo dõi công cụ dụng cụ theo phòng,
 * báo cáo tăng/giảm trong kỳ, bảng hao mòn năm và chốt hao mòn cuối năm (lưu lịch sử). Xuất CSV.
 */
const { ah, validate, badRequest, forbidden, conflict, toInt, today, sendCsv } = require('../../core/http');
const { STATUS, ON_BOOK, KIND, MOVE_TYPE, ASSET_SELECT, FIRST_YEAR_RULES, fmtMoney } = require('./service');

module.exports = function reportRoutes(r, ctx) {
  const { db, audit } = ctx;
  const svc = ctx.assetsService;
  const INC_DATE = `COALESCE(a.in_use_date, a.purchase_date, substr(a.created_at, 1, 10))`;

  /** Điều kiện phạm vi báo cáo theo người xem. */
  function scopeWhere(req) {
    if (!svc.canReport(req.user)) throw forbidden('Bạn không có quyền xem báo cáo tài sản');
    const s = svc.scopeOf(req.user);
    const where = ['a.deleted_at IS NULL']; const params = [];
    if (!s.all) { where.push(`a.department_id IN (${s.deptIds.map(() => '?').join(',')})`); params.push(...s.deptIds); }
    const dep = toInt(req.query.department_id);
    if (dep) { where.push('a.department_id = ?'); params.push(dep); }
    const cat = toInt(req.query.category_id);
    if (cat) { where.push('a.category_id = ?'); params.push(cat); }
    const src = toInt(req.query.source_id);
    if (src) { where.push('a.source_id = ?'); params.push(src); }
    return { where, params };
  }
  const yearOf = (req) => { const y = toInt(req.query.year) || svc.curYear(); if (y < 1950 || y > 2200) throw badRequest('Năm không hợp lệ'); return y; };

  // ------------------------------------------------------------------ Tổng hợp
  r.get('/reports/summary', (req, res) => {
    const { where, params } = scopeWhere(req);
    const year = yearOf(req);
    const rows = svc.decorateValues(db.all(`${ASSET_SELECT} WHERE ${where.join(' AND ')}`, ...params), year);
    const group = (keyFn, labelFn, onlyBook = true) => {
      const m = new Map();
      for (const a of rows) {
        if (onlyBook && !ON_BOOK.includes(a.status)) continue;
        const k = keyFn(a) ?? '';
        if (!m.has(k)) m.set(k, { key: k, label: labelFn(a) || '(Chưa xác định)', count: 0, quantity: 0, original_cost: 0, accumulated: 0, remaining: 0 });
        const g = m.get(k);
        g.count++; g.quantity += a.quantity || 0; g.original_cost += a.original_cost || 0;
        if (ON_BOOK.includes(a.status)) { g.accumulated += a.accumulated; g.remaining += a.remaining; }
      }
      return [...m.values()].sort((x, y) => y.original_cost - x.original_cost);
    };
    const book = rows.filter((a) => ON_BOOK.includes(a.status));
    const totals = book.reduce((t, a) => ({ count: t.count + 1, quantity: t.quantity + (a.quantity || 0), original_cost: t.original_cost + (a.original_cost || 0), accumulated: t.accumulated + a.accumulated, remaining: t.remaining + a.remaining }), { count: 0, quantity: 0, original_cost: 0, accumulated: 0, remaining: 0 });
    const out = {
      year, totals,
      by_category: group((a) => a.category_id, (a) => a.category_name),
      by_kind: group((a) => a.kind, (a) => KIND[a.kind]),
      by_source: group((a) => a.source_id, (a) => a.source_name),
      by_status: group((a) => a.status, (a) => STATUS[a.status], false),
      by_department: group((a) => a.department_id, (a) => a.department_name || 'Kho / chưa giao phòng'),
      by_location: group((a) => a.location_id, (a) => a.location_name),
      pending_reports: db.value(`SELECT COUNT(*) FROM ast_moves WHERE type = 'report' AND status = 'pending' AND deleted_at IS NULL`),
      maintenance_due: book.filter((a) => a.next_maintenance_date && a.next_maintenance_date <= svc.maintenanceLimit() && a.status !== 'pending_disposal').length,
    };
    if (req.query.format === 'csv') {
      const part = ['by_category', 'by_kind', 'by_source', 'by_status', 'by_department', 'by_location'].includes(req.query.part) ? req.query.part : 'by_category';
      return sendCsv(res, `tong-hop-tai-san-${part}-${year}.csv`, [
        { label: 'Nhóm', key: 'label' }, { label: 'Số tài sản', key: 'count' }, { label: 'Số lượng', key: 'quantity' },
        { label: 'Nguyên giá (đồng)', key: 'original_cost' }, { label: `Hao mòn lũy kế 31/12/${year} (đồng)`, key: 'accumulated' },
        { label: `Giá trị còn lại 31/12/${year} (đồng)`, key: 'remaining' },
      ], [...out[part], { label: 'TỔNG CỘNG (tài sản còn trên sổ)', ...totals }]);
    }
    res.json(out);
  });

  // ------------------------------------------------------------------ Sổ tài sản cố định (theo năm)
  r.get('/reports/fixed-register', (req, res) => {
    const { where, params } = scopeWhere(req);
    const year = yearOf(req);
    where.push(`a.kind = 'fixed'`, `${INC_DATE} <= ?`, '(a.decrease_date IS NULL OR a.decrease_date >= ?)');
    params.push(`${year}-12-31`, `${year}-01-01`);
    const rows = svc.decorateValues(db.all(`${ASSET_SELECT} WHERE ${where.join(' AND ')} ORDER BY c.sort_order, a.code`, ...params), year);
    rows.forEach((a, i) => { a.stt = i + 1; a.status_label = STATUS[a.status]; a.decreased_in_year = !!(a.decrease_date && a.decrease_date.slice(0, 4) === String(year)); });
    const totals = rows.reduce((t, a) => ({ original_cost: t.original_cost + (a.original_cost || 0), accumulated_begin: t.accumulated_begin + a.accumulated_begin, amount_year: t.amount_year + a.amount_year, accumulated: t.accumulated + a.accumulated, remaining: t.remaining + a.remaining }), { original_cost: 0, accumulated_begin: 0, amount_year: 0, accumulated: 0, remaining: 0 });
    if (req.query.format === 'csv') {
      return sendCsv(res, `so-tai-san-co-dinh-${year}.csv`, [
        { label: 'STT', key: 'stt' }, { label: 'Mã tài sản', key: 'code' }, { label: 'Tên tài sản', key: 'name' }, { label: 'Loại', key: 'category_name' },
        { label: 'Nước sản xuất', key: 'origin_country' }, { label: 'Năm sản xuất', key: 'manufacture_year' }, { label: 'Ngày đưa vào sử dụng', key: 'in_use_date' },
        { label: 'Số chứng từ', key: 'voucher_no' }, { label: 'Nguyên giá (đồng)', key: 'original_cost' }, { label: 'Tỷ lệ hao mòn (%/năm)', key: 'rate' },
        { label: `Hao mòn lũy kế đầu năm ${year} (đồng)`, key: 'accumulated_begin' }, { label: `Hao mòn năm ${year} (đồng)`, key: 'amount_year' },
        { label: `Hao mòn lũy kế cuối năm (đồng)`, key: 'accumulated' }, { label: 'Giá trị còn lại (đồng)', key: 'remaining' },
        { label: 'Nguồn hình thành', key: 'source_name' }, { label: 'Phòng sử dụng', key: 'department_name' }, { label: 'Tình trạng', key: 'status_label' },
        { label: 'Ngày ghi giảm', key: 'decrease_date' }, { label: 'Lý do ghi giảm', key: 'decrease_reason' },
      ], [...rows, { name: 'TỔNG CỘNG', ...totals }]);
    }
    res.json({ year, items: rows, totals, rule: svc.cfg('first_year_rule'), closed: !!db.get('SELECT 1 FROM ast_depreciation_runs WHERE year = ?', year) });
  });

  // ------------------------------------------------------------------ Sổ theo dõi công cụ, dụng cụ theo phòng
  r.get('/reports/tools', (req, res) => {
    const { where, params } = scopeWhere(req);
    where.push(`a.kind = 'tool'`, `a.status IN (${ON_BOOK.map(() => '?').join(',')})`); params.push(...ON_BOOK);
    const rows = db.all(`${ASSET_SELECT} WHERE ${where.join(' AND ')} ORDER BY d.sort_order, d.name, a.code`, ...params);
    const groups = new Map();
    for (const a of rows) {
      a.status_label = STATUS[a.status];
      a.unit_price = a.quantity ? Math.round((a.original_cost || 0) / a.quantity) : a.original_cost;
      const k = a.department_id || 0;
      if (!groups.has(k)) groups.set(k, { department_id: a.department_id, department_name: a.department_name || 'Kho / chưa giao phòng', items: [], quantity: 0, value: 0 });
      const g = groups.get(k); g.items.push(a); g.quantity += a.quantity || 0; g.value += a.original_cost || 0;
    }
    const list = [...groups.values()];
    const totals = { quantity: list.reduce((t, g) => t + g.quantity, 0), value: list.reduce((t, g) => t + g.value, 0), count: rows.length };
    if (req.query.format === 'csv') {
      return sendCsv(res, `so-cong-cu-dung-cu-${today()}.csv`, [
        { label: 'Phòng sử dụng', value: (a) => a.department_name || 'Kho / chưa giao phòng' }, { label: 'Mã', key: 'code' }, { label: 'Tên công cụ, dụng cụ', key: 'name' },
        { label: 'Quy cách', key: 'spec' }, { label: 'Đơn vị tính', key: 'unit' }, { label: 'Số lượng', key: 'quantity' }, { label: 'Đơn giá (đồng)', key: 'unit_price' },
        { label: 'Thành tiền (đồng)', key: 'original_cost' }, { label: 'Ngày đưa vào sử dụng', key: 'in_use_date' }, { label: 'Người sử dụng', key: 'holder_name' },
        { label: 'Địa điểm', key: 'location_name' }, { label: 'Tình trạng', key: 'status_label' }, { label: 'Ghi chú', key: 'note' },
      ], [...rows, { name: 'TỔNG CỘNG', quantity: totals.quantity, original_cost: totals.value, department_name: ' ' }]);
    }
    res.json({ groups: list, totals });
  });

  // ------------------------------------------------------------------ Tăng / giảm trong kỳ
  r.get('/reports/movements', (req, res) => {
    const { where, params } = scopeWhere(req);
    const y = svc.curYear();
    const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : `${y}-01-01`;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : today();
    if (from > to) throw badRequest('Từ ngày phải trước đến ngày');
    const inc = db.all(`${ASSET_SELECT} WHERE ${[...where, `${INC_DATE} BETWEEN ? AND ?`].join(' AND ')} ORDER BY ${INC_DATE}, a.code`, ...params, from, to);
    const dec = db.all(`${ASSET_SELECT} WHERE ${[...where, 'a.decrease_date BETWEEN ? AND ?'].join(' AND ')} ORDER BY a.decrease_date, a.code`, ...params, from, to);
    const closed = svc.loadClosed(null);
    for (const a of dec) {
      const v = svc.schedule(a, Number(a.decrease_date.slice(0, 4)), closed);
      a.accumulated = v.accumulated; a.remaining = v.remaining;
      a.recovery_value = db.value(`SELECT m.recovery_value FROM ast_move_items i JOIN ast_moves m ON m.id = i.move_id WHERE i.asset_id = ? AND m.type = 'dispose' AND m.deleted_at IS NULL ORDER BY m.id DESC LIMIT 1`, a.id) ?? null;
    }
    for (const a of inc) { a.increase_date = a.in_use_date || a.purchase_date || a.created_at.slice(0, 10); a.kind_label = KIND[a.kind]; }
    const s = svc.scopeOf(req.user);
    const mvWhere = ['m.deleted_at IS NULL', 'm.move_date BETWEEN ? AND ?', `m.status NOT IN ('cancelled','rejected')`]; const mvParams = [from, to];
    if (!s.all) {
      const ids = s.deptIds.map(() => '?').join(',');
      mvWhere.push(`EXISTS (SELECT 1 FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = m.id AND (a.department_id IN (${ids}) OR i.from_dept_id IN (${ids})))`);
      mvParams.push(...s.deptIds, ...s.deptIds);
    }
    const moves = db.all(`SELECT m.type, COUNT(*) AS count, SUM((SELECT COUNT(*) FROM ast_move_items i WHERE i.move_id = m.id)) AS assets, SUM(COALESCE(m.cost, 0)) AS cost
                          FROM ast_moves m WHERE ${mvWhere.join(' AND ')} GROUP BY m.type`, ...mvParams).map((x) => ({ ...x, label: MOVE_TYPE[x.type] }));
    const sum = (list, k) => list.reduce((t, a) => t + (a[k] || 0), 0);
    const out = {
      from, to, increases: inc, decreases: dec, moves,
      totals: { inc_count: inc.length, inc_cost: sum(inc, 'original_cost'), dec_count: dec.length, dec_cost: sum(dec, 'original_cost'), dec_remaining: sum(dec, 'remaining'), dec_recovery: sum(dec, 'recovery_value') },
    };
    if (req.query.format === 'csv') {
      const rows = [
        ...inc.map((a) => ({ ...a, mv: 'Tăng', date: a.increase_date, reason: `Ghi tăng (${a.source_name || 'chưa rõ nguồn'})` })),
        ...dec.map((a) => ({ ...a, mv: 'Giảm', date: a.decrease_date, reason: a.decrease_reason })),
      ];
      return sendCsv(res, `tang-giam-tai-san-${from}-${to}.csv`, [
        { label: 'Tăng/Giảm', key: 'mv' }, { label: 'Ngày', key: 'date' }, { label: 'Mã tài sản', key: 'code' }, { label: 'Tên tài sản', key: 'name' },
        { label: 'Loại', key: 'category_name' }, { label: 'Phân loại', value: (a) => KIND[a.kind] }, { label: 'Số lượng', key: 'quantity' },
        { label: 'Nguyên giá (đồng)', key: 'original_cost' }, { label: 'Hao mòn lũy kế khi giảm (đồng)', value: (a) => (a.mv === 'Giảm' ? a.accumulated : '') },
        { label: 'Giá trị còn lại khi giảm (đồng)', value: (a) => (a.mv === 'Giảm' ? a.remaining : '') }, { label: 'Giá trị thu hồi (đồng)', value: (a) => (a.mv === 'Giảm' ? a.recovery_value ?? '' : '') },
        { label: 'Phòng sử dụng', key: 'department_name' }, { label: 'Lý do', key: 'reason' },
      ], rows);
    }
    res.json(out);
  });

  // ------------------------------------------------------------------ Hao mòn năm & chốt hao mòn
  r.get('/depreciation', (req, res) => {
    const { where, params } = scopeWhere(req);
    const year = yearOf(req);
    where.push(`${INC_DATE} <= ?`, '(a.decrease_date IS NULL OR a.decrease_date >= ?)');
    params.push(`${year}-12-31`, `${year}-01-01`);
    const all = db.all(`${ASSET_SELECT} WHERE ${where.join(' AND ')} ORDER BY c.sort_order, a.code`, ...params);
    const closed = svc.loadClosed(all.length > 300 ? null : all.map((a) => a.id));
    const rows = [];
    for (const a of all) {
      const s = svc.schedule(a, year, closed);
      const row = s.rows.find((x) => x.year === year);
      if (!row && !(s.rate > 0)) continue;
      rows.push({
        id: a.id, code: a.code, name: a.name, category_name: a.category_name, department_name: a.department_name, kind: a.kind,
        in_use_date: a.in_use_date || a.purchase_date, original_cost: a.original_cost, rate: s.rate,
        accumulated_begin: s.accumulated_begin, amount: row ? row.amount : 0, accumulated: s.accumulated, remaining: s.remaining,
        closed: !!(row && row.closed), decrease_date: a.decrease_date,
      });
    }
    const totals = rows.reduce((t, x) => ({ original_cost: t.original_cost + (x.original_cost || 0), accumulated_begin: t.accumulated_begin + x.accumulated_begin, amount: t.amount + x.amount, accumulated: t.accumulated + x.accumulated, remaining: t.remaining + x.remaining }), { original_cost: 0, accumulated_begin: 0, amount: 0, accumulated: 0, remaining: 0 });
    const run = db.get('SELECT r.*, u.full_name AS run_by_name FROM ast_depreciation_runs r LEFT JOIN users u ON u.id = r.run_by WHERE r.year = ?', year) || null;
    if (req.query.format === 'csv') {
      return sendCsv(res, `bang-hao-mon-${year}.csv`, [
        { label: 'Mã tài sản', key: 'code' }, { label: 'Tên tài sản', key: 'name' }, { label: 'Loại', key: 'category_name' },
        { label: 'Ngày đưa vào sử dụng', key: 'in_use_date' }, { label: 'Nguyên giá (đồng)', key: 'original_cost' }, { label: 'Tỷ lệ (%/năm)', key: 'rate' },
        { label: 'Lũy kế đầu năm (đồng)', key: 'accumulated_begin' }, { label: `Hao mòn năm ${year} (đồng)`, key: 'amount' },
        { label: 'Lũy kế cuối năm (đồng)', key: 'accumulated' }, { label: 'Giá trị còn lại (đồng)', key: 'remaining' },
        { label: 'Đã chốt', value: (x) => (x.closed ? 'Có' : '') }, { label: 'Phòng sử dụng', key: 'department_name' },
      ], [...rows, { name: 'TỔNG CỘNG', ...totals }]);
    }
    res.json({ year, items: rows, totals, run, rule: svc.cfg('first_year_rule'), rule_label: FIRST_YEAR_RULES[svc.cfg('first_year_rule')], scope_all: svc.scopeOf(req.user).all });
  });

  r.get('/depreciation/runs', (req, res) => {
    if (!svc.canReport(req.user)) throw forbidden();
    res.json(db.all('SELECT r.*, u.full_name AS run_by_name FROM ast_depreciation_runs r LEFT JOIN users u ON u.id = r.run_by ORDER BY r.year DESC'));
  });

  r.post('/depreciation/close', ah(async (req, res) => {
    if (!svc.canManage(req.user)) throw forbidden('Chỉ người quản lý tài sản được chốt hao mòn');
    const { year, note, rerun } = validate(req.body, { year: { type: 'int', required: true, min: 1950, max: 2200, label: 'Năm' }, note: { type: 'string', max: 1000 }, rerun: { type: 'bool' } });
    if (year > svc.curYear()) throw badRequest('Không chốt hao mòn cho năm chưa đến');
    const existing = db.get('SELECT * FROM ast_depreciation_runs WHERE year = ?', year);
    if (existing && !rerun) throw conflict(`Năm ${year} đã chốt hao mòn — chọn "Chạy lại" để tính lại`);
    const later = db.get('SELECT year FROM ast_depreciation_runs WHERE year > ? ORDER BY year LIMIT 1', year);
    if (later) throw badRequest(`Đã chốt hao mòn năm ${later.year} — mở lại năm ${later.year} trước khi chốt lại năm ${year}`);
    const out = db.tx(() => svc.closeYear(req.user, year, note));
    audit.log(req, existing ? 'asset_depreciation.rerun' : 'asset_depreciation.close', 'asset_depreciation', out.id,
      `${existing ? 'Chạy lại' : 'Chốt'} hao mòn năm ${year}: ${out.asset_count} tài sản, hao mòn năm ${fmtMoney(out.total_amount)}`, out);
    const ids = svc.managerIds();
    ctx.notify.send(ids, { type: 'asset', title: `Đã chốt hao mòn tài sản cố định năm ${year}`, body: `${out.asset_count} tài sản — hao mòn năm ${fmtMoney(out.total_amount)}, giá trị còn lại ${fmtMoney(out.total_remaining)}`, link: `/assets/reports?tab=depreciation&year=${year}`, actorId: req.user.id });
    res.json(out);
  }));

  r.delete('/depreciation/runs/:year', ah(async (req, res) => {
    if (!svc.canManage(req.user)) throw forbidden();
    const year = toInt(req.params.year);
    const run = db.get('SELECT * FROM ast_depreciation_runs WHERE year = ?', year);
    if (!run) throw badRequest('Năm này chưa chốt hao mòn');
    if (db.get('SELECT 1 FROM ast_depreciation_runs WHERE year > ?', year)) throw badRequest('Chỉ mở lại được năm chốt gần nhất');
    db.tx(() => { db.run('DELETE FROM ast_depreciation WHERE year = ?', year); db.run('DELETE FROM ast_depreciation_runs WHERE year = ?', year); });
    audit.log(req, 'asset_depreciation.reopen', 'asset_depreciation', run.id, `Mở lại (hủy chốt) hao mòn năm ${year}`);
    res.json({ ok: true });
  }));
};
