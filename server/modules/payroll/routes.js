'use strict';
/**
 * API module Lương (mount tại /api/payroll). Mọi thao tác ghi và mọi thao tác đọc bảng lương toàn Ban đều ghi nhật ký,
 * nhưng KHÔNG ghi số liệu lương vào nhật ký, thông báo hay kết quả tìm kiếm.
 */
const { ah, validate, badRequest, forbidden, notFound, conflict, toInt, sendCsv, now, today } = require('../../core/http');
const S = require('./service');
const F = require('./formula');

const P = require('./presets');

const { PERM, STATUS, canManage, canApprove, canRead, need, monthLabel, parseCell, parseNumber } = S;
const YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function buildRoutes(r, ctx) {
  const { db, audit, notify, rbac } = ctx;
  const svc = ctx.payrollService;
  const T = () => now();

  // Chỉ khớp tham số là số; đường dẫn tĩnh chuyển sang route tiếp theo
  for (const name of ['id', 'rowId', 'userId', 'pid', 'aid', 'iid']) {
    r.param(name, (req, res, next, v) => (/^\d+$/.test(String(v)) ? next() : next('route')));
  }
  const manageOnly = need(PERM.manage);
  const readOnly = need(PERM.manage, PERM.approve, PERM.viewAll);
  const editable = (p) => {
    if (p.status !== 'draft') throw badRequest('Kỳ lương không ở trạng thái nháp nên không sửa được. Hãy rút lại hoặc mở lại kỳ lương trước.');
    return p;
  };
  const usersExact = (perm) => rbac.usersWithPerm(perm, { exact: true });
  const nameOf = (uid) => (uid ? db.value('SELECT full_name FROM users WHERE id = ?', uid) || '' : '');

  // =================================================================================== MẪU BẢNG LƯƠNG
  r.get('/templates', manageOnly, (req, res) => {
    res.json(db.all(`SELECT t.id, t.name, t.description, t.created_at, t.updated_at,
        (SELECT COUNT(*) FROM pr_columns c WHERE c.template_id = t.id AND c.deleted_at IS NULL) AS column_count,
        (SELECT COUNT(*) FROM pr_constants c WHERE c.template_id = t.id AND c.deleted_at IS NULL) AS constant_count,
        (SELECT COUNT(*) FROM pr_periods p WHERE p.template_id = t.id AND p.deleted_at IS NULL) AS period_count
      FROM pr_templates t WHERE t.deleted_at IS NULL ORDER BY t.name`));
  });

  /** Chuẩn hóa định nghĩa cột/hằng số gửi lên. */
  function normDef(body) {
    const cols = Array.isArray(body.columns) ? body.columns : [];
    const consts = Array.isArray(body.constants) ? body.constants : [];
    if (cols.length > 80) throw badRequest('Một mẫu tối đa 80 cột');
    if (consts.length > 40) throw badRequest('Một mẫu tối đa 40 hằng số');
    const str = (v, max) => String(v ?? '').trim().slice(0, max);
    const columns = cols.map((c, i) => {
      const source = str(c && c.source, 60) || null;
      return {
        id: toInt(c && c.id) || null,
        code: str(c && c.code, 40).toUpperCase(),
        name: str(c && c.name, 120),
        kind: str(c && c.kind, 10) || 'money',
        grp: str(c && c.grp, 12) || 'income',
        formula: str(c && c.formula, 600) || null,
        source: source && source.startsWith('sum:') ? `sum:${source.slice(4).toUpperCase()}` : source,
        role: str(c && c.role, 20) || null,
        show_on_slip: c && (c.show_on_slip === false || c.show_on_slip === 0 || c.show_on_slip === '0') ? 0 : 1,
        note: str(c && c.note, 300) || null,
        sort_order: i,
      };
    });
    const constants = consts.map((c, i) => {
      const pv = parseNumber(c && c.value !== undefined && c.value !== null ? String(c.value) : '', 'number');
      return {
        id: toInt(c && c.id) || null,
        code: str(c && c.code, 40).toUpperCase(),
        name: str(c && c.name, 120),
        value: pv.error || pv.value === null ? null : pv.value,
        source: str(c && c.source, 60) || null,
        note: str(c && c.note, 300) || null,
        sort_order: i,
      };
    });
    for (const c of constants) if (!c.name) c.name = c.code;
    return { columns, constants };
  }
  /** Hằng số liên kết cấu hình nhưng để trống giá trị: lấy giá trị cấu hình hiện hành để kiểm tra. */
  function fillLinkedConstants(def) {
    const res = svc.config.resolve(today());
    for (const c of def.constants) {
      if (c.source && c.source.startsWith('cfg.') && (c.value === null || c.value === undefined)) {
        const v = res.values[c.source.slice(4)];
        if (v !== null && v !== undefined) c.value = v;
      }
    }
    return def;
  }
  function allErrors(def) {
    const compiled = F.compile(def.columns, def.constants, { normName: S.normName });
    return { compiled, errors: [...compiled.errors, ...svc.checkExtras(def)] };
  }
  function checkDef(def) {
    const { compiled, errors } = allErrors(def);
    if (errors.length) throw badRequest(errors[0].message, { errors });
    if (!def.columns.length) throw badRequest('Mẫu cần ít nhất một cột');
    return compiled;
  }

  r.post('/templates', manageOnly, ah(async (req, res) => {
    const data = validate(req.body, {
      name: { type: 'string', required: true, max: 200, label: 'Tên mẫu' }, description: { type: 'string', max: 2000 },
      copy_from: { type: 'int' }, preset: { type: 'string', max: 40 },
    });
    if (data.preset && !P.PRESET_BY_KEY[data.preset]) throw badRequest('Mẫu dựng sẵn không hợp lệ');
    const t = T();
    const id = db.tx(() => {
      if (data.preset) {
        const pre = P.PRESET_BY_KEY[data.preset];
        return P.insertPreset(db, pre, { name: data.name, description: data.description || pre.description, userId: req.user.id, t });
      }
      const tid = db.insert('pr_templates', { name: data.name, description: data.description || null, created_by: req.user.id, created_at: t, updated_at: t });
      if (data.copy_from) {
        const src = svc.getTemplate(data.copy_from);
        if (!src) throw notFound('Không tìm thấy mẫu nguồn');
        for (const c of svc.templateColumns(src.id)) {
          db.insert('pr_columns', { template_id: tid, code: c.code, name: c.name, kind: c.kind, grp: c.grp, formula: c.formula, source: c.source || null, role: c.role || null, show_on_slip: c.show_on_slip, note: c.note, sort_order: c.sort_order, created_at: t, updated_at: t });
        }
        for (const c of svc.templateConstants(src.id)) {
          db.insert('pr_constants', { template_id: tid, code: c.code, name: c.name, value: c.value, source: c.source || null, note: c.note, sort_order: c.sort_order, created_at: t, updated_at: t });
        }
      }
      return tid;
    });
    audit.log(req, 'payroll.template.create', 'pr_template', id, `Tạo mẫu bảng lương: ${data.name}`);
    res.json({ id });
  }));

  r.post('/templates/validate', manageOnly, ah(async (req, res) => {
    const def = fillLinkedConstants(normDef(req.body || {}));
    const { compiled, errors } = allErrors(def);
    let sample = null;
    if (!errors.length && req.body && req.body.sample && typeof req.body.sample === 'object') {
      const input = {};
      const errs = [];
      for (const c of def.columns) {
        if (c.formula || c.kind === 'text') continue;
        const raw = req.body.sample[c.code];
        const pv = parseCell(c, raw);
        if (pv.error) errs.push(pv.error); else input[c.code] = pv.value;
      }
      if (errs.length) throw badRequest(errs[0]);
      // Tính thử: hằng số liên kết cấu hình và biểu thuế lấy theo ngày hiện tại
      svc.applyConfigConstants(def, today());
      sample = F.computeRow(F.compile(def.columns, def.constants, { normName: S.normName }), input, { tax: def.tax ? def.tax.brackets : null });
      sample.constants = Object.fromEntries(def.constants.map((c) => [c.code, c.value]));
    }
    res.json({ ok: !errors.length && def.columns.length > 0, errors, order: compiled.order, sample });
  }));

  r.get('/templates/:id', manageOnly, (req, res) => {
    const t = svc.getTemplate(toInt(req.params.id));
    if (!t) throw notFound('Không tìm thấy mẫu bảng lương');
    const columns = svc.templateColumns(t.id);
    const constants = svc.templateConstants(t.id).map((c) => ({ ...c, value: Number(c.value) }));
    const { errors } = allErrors({ columns, constants });
    const cur = svc.config.resolve(today());
    res.json({ ...t, columns, constants, errors, config_values: cur.values });
  });

  r.put('/templates/:id', manageOnly, ah(async (req, res) => {
    const tpl = svc.getTemplate(toInt(req.params.id));
    if (!tpl) throw notFound('Không tìm thấy mẫu bảng lương');
    const head = validate(req.body, { name: { type: 'string', required: true, max: 200, label: 'Tên mẫu' }, description: { type: 'string', max: 2000 } });
    const def = fillLinkedConstants(normDef(req.body));
    checkDef(def);
    const t = T();
    db.tx(() => {
      db.update('pr_templates', tpl.id, { name: head.name, description: head.description || null, updated_at: t });
      const keepCols = new Set();
      for (const c of def.columns) {
        const rec = { code: c.code, name: c.name, kind: c.kind, grp: c.grp, formula: c.formula, source: c.source, role: c.role, show_on_slip: c.show_on_slip, note: c.note, sort_order: c.sort_order, updated_at: t };
        const ex = c.id ? db.get('SELECT id FROM pr_columns WHERE id = ? AND template_id = ? AND deleted_at IS NULL', c.id, tpl.id) : null;
        if (ex) { db.update('pr_columns', ex.id, rec); keepCols.add(ex.id); } else keepCols.add(db.insert('pr_columns', { template_id: tpl.id, ...rec, created_at: t }));
      }
      for (const o of db.all('SELECT id FROM pr_columns WHERE template_id = ? AND deleted_at IS NULL', tpl.id)) if (!keepCols.has(o.id)) db.update('pr_columns', o.id, { deleted_at: t });
      const keepConst = new Set();
      for (const c of def.constants) {
        const rec = { code: c.code, name: c.name, value: c.value, source: c.source, note: c.note, sort_order: c.sort_order, updated_at: t };
        const ex = c.id ? db.get('SELECT id FROM pr_constants WHERE id = ? AND template_id = ? AND deleted_at IS NULL', c.id, tpl.id) : null;
        if (ex) { db.update('pr_constants', ex.id, rec); keepConst.add(ex.id); } else keepConst.add(db.insert('pr_constants', { template_id: tpl.id, ...rec, created_at: t }));
      }
      for (const o of db.all('SELECT id FROM pr_constants WHERE template_id = ? AND deleted_at IS NULL', tpl.id)) if (!keepConst.has(o.id)) db.update('pr_constants', o.id, { deleted_at: t });
    });
    audit.log(req, 'payroll.template.update', 'pr_template', tpl.id, `Cập nhật mẫu bảng lương: ${head.name}`, { columns: def.columns.length, constants: def.constants.length });
    res.json({ ok: true });
  }));

  r.delete('/templates/:id', manageOnly, ah(async (req, res) => {
    const tpl = svc.getTemplate(toInt(req.params.id));
    if (!tpl) throw notFound('Không tìm thấy mẫu bảng lương');
    db.update('pr_templates', tpl.id, { deleted_at: T() });
    audit.log(req, 'payroll.template.delete', 'pr_template', tpl.id, `Xóa mẫu bảng lương: ${tpl.name}`);
    res.json({ ok: true });
  }));

  /** Kỳ nguồn của kỳ tổng hợp: phải tồn tại, đã duyệt hoặc đã gửi phiếu, không phải chính nó. */
  function checkSources(ids, selfId) {
    const list = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter(Boolean))];
    if (!list.length) throw badRequest('Kỳ tổng hợp cần chọn ít nhất một kỳ nguồn đã duyệt');
    if (list.length > 60) throw badRequest('Tối đa 60 kỳ nguồn');
    for (const sid of list) {
      if (sid === selfId) throw badRequest('Không chọn chính kỳ này làm kỳ nguồn');
      const sp = db.get('SELECT id, name, status FROM pr_periods WHERE id = ? AND deleted_at IS NULL', sid);
      if (!sp) throw notFound(`Không tìm thấy kỳ nguồn #${sid}`);
      if (!['approved', 'sent'].includes(sp.status)) throw badRequest(`Kỳ nguồn "${sp.name}" chưa được duyệt`);
    }
    return list;
  }
  const sourcePeople = (ids) => (ids.length ? db.all(`SELECT DISTINCT user_id FROM pr_rows WHERE deleted_at IS NULL AND period_id IN (${ids.map(() => '?').join(',')})`, ...ids).map((x) => x.user_id) : []);

  // =================================================================================== KỲ LƯƠNG
  r.get('/periods', readOnly, (req, res) => {
    const where = ['p.deleted_at IS NULL'];
    const params = [];
    if (toInt(req.query.year)) { where.push('p.year = ?'); params.push(toInt(req.query.year)); }
    if (req.query.status && STATUS[req.query.status]) { where.push('p.status = ?'); params.push(req.query.status); }
    if (req.query.kind && S.PERIOD_KIND[req.query.kind]) { where.push(`COALESCE(p.kind, 'monthly') = ?`); params.push(req.query.kind); }
    res.json(db.all(`SELECT p.id, p.name, p.month, p.year, p.status, p.note, p.template_id, t.name AS template_name, COALESCE(p.kind, 'monthly') AS kind,
        p.created_at, p.submitted_at, p.approved_at, p.sent_at, u.full_name AS created_by_name,
        (SELECT COUNT(*) FROM pr_rows r WHERE r.period_id = p.id AND r.deleted_at IS NULL) AS row_count,
        (SELECT COUNT(*) FROM pr_rows r WHERE r.period_id = p.id AND r.deleted_at IS NULL AND r.errors IS NOT NULL) AS error_count,
        (SELECT COUNT(*) FROM pr_rows r WHERE r.period_id = p.id AND r.deleted_at IS NULL AND r.warnings IS NOT NULL) AS missing_count
      FROM pr_periods p LEFT JOIN pr_templates t ON t.id = p.template_id LEFT JOIN users u ON u.id = p.created_by
      WHERE ${where.join(' AND ')} ORDER BY p.year DESC, p.month DESC, p.id DESC LIMIT 500`, ...params));
  });

  r.post('/periods', manageOnly, ah(async (req, res) => {
    const data = validate(req.body, {
      template_id: { type: 'int', required: true, label: 'Mẫu bảng lương' },
      month: { type: 'int', required: true, min: 1, max: 12, label: 'Tháng' },
      year: { type: 'int', required: true, min: 2000, max: 2100, label: 'Năm' },
      name: { type: 'string', max: 200 }, note: { type: 'string', max: 2000 }, add_all: { type: 'bool' },
      kind: { type: 'enum', values: Object.keys(S.PERIOD_KIND) }, source_ids: { type: 'array', of: 'int' },
    });
    const kind = data.kind || 'monthly';
    const tpl = svc.getTemplate(data.template_id);
    if (!tpl) throw notFound('Không tìm thấy mẫu bảng lương');
    const def = svc.applyConfigConstants(svc.snapshotTemplate(tpl.id), `${data.year}-${String(data.month).padStart(2, '0')}-01`);
    const compiled = checkDef(def);
    const srcIds = kind === 'summary' ? checkSources(data.source_ids, null) : [];
    const name = data.name || (kind === 'summary' ? `Bảng tổng hợp tháng ${String(data.month).padStart(2, '0')}/${data.year}` : `Bảng lương tháng ${String(data.month).padStart(2, '0')}/${data.year}`);
    if (db.get('SELECT 1 FROM pr_periods WHERE deleted_at IS NULL AND month = ? AND year = ? AND name = ?', data.month, data.year, name)) {
      throw conflict('Đã có kỳ lương cùng tên trong tháng này. Hãy đặt tên khác (VD: "Thu nhập tăng thêm tháng …").');
    }
    const t = T();
    let added = 0;
    const id = db.tx(() => {
      const pid = db.insert('pr_periods', {
        template_id: tpl.id, name, month: data.month, year: data.year, status: 'draft', note: data.note || null, kind,
        sources_json: kind === 'summary' ? JSON.stringify(srcIds) : null,
        def_json: JSON.stringify(def), created_by: req.user.id, created_at: t, updated_at: t,
      });
      if (data.add_all) {
        const ids = kind === 'summary' ? sourcePeople(srcIds) : svc.activeStaffIds();
        added = svc.addRows(svc.getPeriod(pid), ids, compiled);
      }
      svc.log(pid, req.user.id, 'create', `lập ${kind === 'summary' ? `kỳ tổng hợp từ ${srcIds.length} kỳ nguồn` : 'kỳ lương'} theo mẫu "${tpl.name}"${added ? `, thêm ${added} người` : ''}`);
      return pid;
    });
    audit.log(req, 'payroll.period.create', 'pr_period', id, `Lập kỳ lương: ${name}`, { template_id: tpl.id, rows: added, kind });
    let sync = null;
    if (added && svc.hasSources(def)) {
      try { sync = await svc.syncPeriod(svc.getPeriod(id), req.user); svc.log(id, req.user.id, 'sync', 'lấy dữ liệu nguồn khi lập kỳ'); } catch (e) { sync = { error: e.message }; }
    }
    res.json({ id, added, sync });
  }));

  r.get('/periods/:id', readOnly, (req, res) => {
    const p = svc.loadPeriod(toInt(req.params.id));
    const def = svc.defOf(p);
    const rows = svc.periodRows(p.id);
    const u = req.user;
    const logs = db.all(`SELECT l.*, u.full_name AS user_name FROM pr_logs l LEFT JOIN users u ON u.id = l.user_id
                         WHERE l.period_id = ? ORDER BY l.id DESC LIMIT 200`, p.id);
    audit.log(req, 'payroll.period.view', 'pr_period', p.id, `Xem bảng lương: ${p.name}`);
    const srcIds = svc.sourceIds(p);
    const sourcesList = srcIds.length ? db.all(`SELECT id, name, month, year, status FROM pr_periods WHERE deleted_at IS NULL AND id IN (${srcIds.map(() => '?').join(',')})`, ...srcIds) : [];
    const acks = p.status === 'sent' ? db.get(`SELECT COUNT(v.viewed_at) AS viewed, COUNT(v.confirmed_at) AS confirmed FROM pr_rows r
      LEFT JOIN pr_slip_views v ON v.period_id = r.period_id AND v.user_id = r.user_id WHERE r.period_id = ? AND r.deleted_at IS NULL`, p.id) : null;
    res.json({
      sources: sourcesList, sync: svc.syncInfo(p), acks, has_sources: svc.hasSources(def),
      source_labels: Object.fromEntries(def.columns.filter((c) => c.source).map((c) => [c.code, svc.sources.labelOf(c.source)])),
      roles: Object.fromEntries(Object.keys(S.ROLES).map((k) => [k, svc.roleCode(def, k)])),
      period: {
        id: p.id, name: p.name, month: p.month, year: p.year, status: p.status, note: p.note, template_id: p.template_id, template_name: p.template_name,
        kind: p.kind || 'monthly',
        created_at: p.created_at, created_by_name: nameOf(p.created_by), submitted_at: p.submitted_at, submitted_by_name: nameOf(p.submitted_by),
        approved_at: p.approved_at, approved_by_name: nameOf(p.approved_by), approve_note: p.approve_note, sent_at: p.sent_at, sent_by_name: nameOf(p.sent_by),
      },
      def, rows, totals: svc.totals(def, rows), logs,
      can: {
        edit: canManage(u) && p.status === 'draft',
        submit: canManage(u) && p.status === 'draft',
        withdraw: canManage(u) && p.status === 'pending',
        approve: canApprove(u) && p.status === 'pending',
        return: canApprove(u) && p.status === 'pending',
        send: (canManage(u) || canApprove(u)) && p.status === 'approved',
        reopen: (canManage(u) || canApprove(u)) && ['approved', 'sent'].includes(p.status),
        remove: canManage(u) && p.status === 'draft',
        sync: canManage(u) && p.status === 'draft',
        bank: canManage(u) && ['approved', 'sent'].includes(p.status),
        acks: p.status === 'sent',
        remind: canManage(u) && p.status === 'sent',
      },
    });
  });

  r.put('/periods/:id', manageOnly, ah(async (req, res) => {
    const p = editable(svc.loadPeriod(toInt(req.params.id)));
    const data = validate(req.body, { name: { type: 'string', required: true, max: 200, label: 'Tên kỳ lương' }, note: { type: 'string', max: 2000 } }, { partial: true });
    db.update('pr_periods', p.id, { ...data, updated_at: T() });
    svc.log(p.id, req.user.id, 'update', 'cập nhật thông tin kỳ lương');
    audit.log(req, 'payroll.period.update', 'pr_period', p.id, `Cập nhật kỳ lương: ${data.name || p.name}`);
    res.json({ ok: true });
  }));

  r.delete('/periods/:id', manageOnly, ah(async (req, res) => {
    const p = editable(svc.loadPeriod(toInt(req.params.id)));
    db.tx(() => {
      db.update('pr_periods', p.id, { deleted_at: T() });
      db.run('UPDATE pr_advances SET deducted_period_id = NULL WHERE deducted_period_id = ?', p.id);
    });
    svc.log(p.id, req.user.id, 'delete', 'xóa kỳ lương');
    audit.log(req, 'payroll.period.delete', 'pr_period', p.id, `Xóa kỳ lương: ${p.name}`);
    res.json({ ok: true });
  }));

  /** Cập nhật cột và hằng số của kỳ theo mẫu hiện tại (chỉ khi nháp). */
  r.post('/periods/:id/refresh', manageOnly, ah(async (req, res) => {
    const p = editable(svc.loadPeriod(toInt(req.params.id)));
    const tpl = svc.getTemplate(p.template_id);
    if (!tpl) throw notFound('Mẫu bảng lương gốc đã bị xóa');
    const def = svc.applyConfigConstants(svc.snapshotTemplate(tpl.id), svc.periodDate(p));
    checkDef(def);
    db.tx(() => {
      db.update('pr_periods', p.id, { def_json: JSON.stringify(def), updated_at: T() });
      svc.recomputeAll(svc.getPeriod(p.id));
    });
    svc.log(p.id, req.user.id, 'refresh', `cập nhật cột và hằng số theo mẫu "${tpl.name}"`);
    audit.log(req, 'payroll.period.refresh', 'pr_period', p.id, `Cập nhật kỳ lương theo mẫu: ${p.name}`);
    let sync = null;
    if (svc.hasSources(def)) { try { sync = await svc.syncPeriod(svc.getPeriod(p.id), req.user); } catch (e) { sync = { error: e.message }; } }
    res.json({ ok: true, sync });
  }));

  r.put('/periods/:id/constants', manageOnly, ah(async (req, res) => {
    const p = editable(svc.loadPeriod(toInt(req.params.id)));
    const def = svc.defOf(p);
    const values = (req.body && req.body.values) || {};
    let changed = 0;
    for (const c of def.constants) {
      if (!(c.code in values)) continue;
      const pv = parseNumber(values[c.code] === null || values[c.code] === undefined ? '' : String(values[c.code]), 'number');
      if (pv.error || pv.value === null) throw badRequest(`Hằng số ${c.name}: cần nhập số`);
      if (pv.value !== c.value) { c.value = pv.value; changed++; }
    }
    if (changed) {
      checkDef(def);
      db.tx(() => {
        db.update('pr_periods', p.id, { def_json: JSON.stringify(def), updated_at: T() });
        svc.recomputeAll(svc.getPeriod(p.id));
      });
      svc.log(p.id, req.user.id, 'constants', `sửa ${changed} hằng số của kỳ lương`);
      audit.log(req, 'payroll.period.constants', 'pr_period', p.id, `Sửa hằng số kỳ lương: ${p.name}`, { changed });
    }
    res.json({ ok: true, changed });
  }));

  // ---- Người trong bảng lương
  r.post('/periods/:id/rows', manageOnly, ah(async (req, res) => {
    const p = editable(svc.loadPeriod(toInt(req.params.id)));
    const ids = req.body && req.body.all ? svc.activeStaffIds() : (Array.isArray(req.body && req.body.user_ids) ? req.body.user_ids : []);
    if (!ids.length) throw badRequest('Chưa chọn người');
    const def = svc.defOf(p);
    const compiled = svc.compileDef(def);
    const added = db.tx(() => svc.addRows(p, ids, compiled, svc.envOf(p, def)));
    let sync = null;
    if (added) {
      svc.log(p.id, req.user.id, 'rows.add', `thêm ${added} người vào bảng lương`);
      audit.log(req, 'payroll.period.rows_add', 'pr_period', p.id, `Thêm ${added} người vào ${p.name}`);
      if (svc.hasSources(def)) { try { sync = await svc.syncPeriod(svc.getPeriod(p.id), req.user); } catch (e) { sync = { error: e.message }; } }
    }
    res.json({ added, sync });
  }));

  const loadRow = (p, rowId) => {
    const row = db.get('SELECT * FROM pr_rows WHERE id = ? AND period_id = ? AND deleted_at IS NULL', rowId, p.id);
    if (!row) throw notFound('Không tìm thấy dòng trong bảng lương');
    return row;
  };

  r.delete('/periods/:id/rows/:rowId', manageOnly, ah(async (req, res) => {
    const p = editable(svc.loadPeriod(toInt(req.params.id)));
    const row = loadRow(p, toInt(req.params.rowId));
    db.tx(() => {
      db.update('pr_rows', row.id, { deleted_at: T() });
      db.run('UPDATE pr_advances SET deducted_period_id = NULL WHERE deducted_period_id = ? AND user_id = ?', p.id, row.user_id);
    });
    svc.log(p.id, req.user.id, 'rows.remove', `bỏ ${row.full_name} khỏi bảng lương`);
    audit.log(req, 'payroll.period.rows_remove', 'pr_period', p.id, `Bỏ ${row.full_name} khỏi ${p.name}`, { row_id: row.id });
    res.json({ ok: true });
  }));

  /** Sửa một ô (cột nhập tay). Nhật ký chỉ ghi "đã sửa ô X của Y", không ghi giá trị. */
  r.put('/periods/:id/rows/:rowId', manageOnly, ah(async (req, res) => {
    const p = editable(svc.loadPeriod(toInt(req.params.id)));
    const row = loadRow(p, toInt(req.params.rowId));
    const def = svc.defOf(p);
    const code = String((req.body && req.body.code) || '').toUpperCase();
    const col = def.columns.find((c) => c.code === code);
    if (!col) throw notFound('Không có cột này trong bảng lương');
    if (col.formula) throw badRequest(`Cột "${col.name}" tính theo công thức, không nhập tay`);
    const pv = parseCell(col, req.body.value);
    if (pv.error) throw badRequest(pv.error);
    const data = svc.parseJson(row.data);
    const before = data[col.code] ?? null;
    if (before !== pv.value) {
      data[col.code] = pv.value;
      svc.recomputeRow(svc.compileDef(def), row.id, data, svc.envOf(p, def));
      if (col.source) {
        // Ô cột hệ thống được nhập tay: bỏ đánh dấu thiếu dữ liệu của ô này (nếu đã có giá trị)
        const w = svc.parseJson(row.warnings);
        if (w[col.code] && pv.value !== null) { delete w[col.code]; db.run('UPDATE pr_rows SET warnings = ? WHERE id = ?', Object.keys(w).length ? JSON.stringify(w) : null, row.id); }
      }
      const text = `sửa ô ${col.name} của ${row.full_name}`;
      const last = db.get('SELECT id, user_id, action, text FROM pr_logs WHERE period_id = ? ORDER BY id DESC LIMIT 1', p.id);
      if (last && last.user_id === req.user.id && last.action === 'cell' && last.text === text) db.run('UPDATE pr_logs SET created_at = ? WHERE id = ?', T(), last.id);
      else svc.log(p.id, req.user.id, 'cell', text);
      audit.log(req, 'payroll.period.cell', 'pr_period', p.id, `Sửa ô ${col.name} của ${row.full_name}, ${p.name}`, { row_id: row.id, code: col.code });
    }
    const rows = svc.periodRows(p.id);
    res.json({ row: rows.find((x) => x.id === row.id), totals: svc.totals(def, rows) });
  }));

  // ---- Nhập dữ liệu dán từ Excel / CSV
  r.post('/periods/:id/import/preview', manageOnly, ah(async (req, res) => {
    const p = editable(svc.loadPeriod(toInt(req.params.id)));
    res.json(svc.analyzeImport(p, req.body && req.body.text));
  }));
  r.post('/periods/:id/import', manageOnly, ah(async (req, res) => {
    const p = editable(svc.loadPeriod(toInt(req.params.id)));
    const a = svc.analyzeImport(p, req.body && req.body.text);
    const valid = a.rows.filter((x) => !x.errors.length);
    if (!valid.length) throw badRequest('Không có dòng hợp lệ để nhập');
    const idef = svc.defOf(p);
    const compiled = svc.compileDef(idef);
    const env = svc.envOf(p, idef);
    let added = 0;
    db.tx(() => {
      added = svc.addRows(p, valid.filter((x) => !x.in_period).map((x) => x.user_id), compiled, env);
      for (const v of valid) {
        const row = db.get('SELECT id, data, warnings FROM pr_rows WHERE period_id = ? AND user_id = ? AND deleted_at IS NULL', p.id, v.user_id);
        if (!row) continue;
        svc.recomputeRow(compiled, row.id, { ...svc.parseJson(row.data), ...v.values }, env);
        const w = svc.parseJson(row.warnings);
        const before = Object.keys(w).length;
        for (const code of Object.keys(v.values)) if (w[code] && v.values[code] !== null) delete w[code];
        if (Object.keys(w).length !== before) db.run('UPDATE pr_rows SET warnings = ? WHERE id = ?', Object.keys(w).length ? JSON.stringify(w) : null, row.id);
      }
    });
    svc.log(p.id, req.user.id, 'import', `nhập dữ liệu ${valid.length} dòng, ${a.columns.length} cột${added ? `, thêm mới ${added} người` : ''}${a.invalid ? `, bỏ qua ${a.invalid} dòng lỗi` : ''}`);
    audit.log(req, 'payroll.period.import', 'pr_period', p.id, `Nhập dữ liệu bảng lương: ${p.name}`, { rows: valid.length, columns: a.columns, added, skipped: a.invalid });
    res.json({ imported: valid.length, added, skipped: a.invalid });
  }));

  // ---- Xuất CSV
  r.get('/periods/:id/export', readOnly, (req, res) => {
    const p = svc.loadPeriod(toInt(req.params.id));
    const def = svc.defOf(p);
    const rows = svc.periodRows(p.id);
    const inputOnly = req.query.kind === 'input';
    const cols = def.columns.filter((c) => !inputOnly || !c.formula);
    let i = 0;
    const out = rows.map((r) => ({ stt: ++i, username: r.username, full_name: r.full_name, dept: r.department_name || '', v: Object.fromEntries(cols.map((c) => [c.code, svc.valueOf(def, r, c.code)])) }));
    if (!inputOnly) {
      const tot = svc.totals(def, rows);
      for (const d of tot.departments) out.push({ stt: '', username: '', full_name: `Cộng ${d.department_name} (${d.count} người)`, dept: '', v: d.sums });
      out.push({ stt: '', username: '', full_name: `Tổng cộng toàn Ban (${tot.all.count} người)`, dept: '', v: tot.all.sums });
    }
    audit.log(req, 'payroll.period.export', 'pr_period', p.id, `Xuất ${inputOnly ? 'tệp mẫu nhập' : 'bảng lương'} CSV: ${p.name}`);
    const fname = `${inputOnly ? 'mau-nhap-' : ''}bang-luong-${p.year}-${String(p.month).padStart(2, '0')}-ky-${p.id}.csv`;
    sendCsv(res, fname, [
      ...(inputOnly ? [] : [{ label: 'STT', key: 'stt' }]),
      { label: 'Tên đăng nhập', key: 'username' }, { label: 'Họ và tên', key: 'full_name' }, { label: 'Phòng', key: 'dept' },
      ...cols.map((c) => ({ label: c.name, value: (r) => (r.v[c.code] === undefined ? '' : r.v[c.code]) })),
    ], out);
  });

  // ---- Luồng duyệt
  r.post('/periods/:id/submit', manageOnly, ah(async (req, res) => {
    const p = editable(svc.loadPeriod(toInt(req.params.id)));
    const n = db.value('SELECT COUNT(*) FROM pr_rows WHERE period_id = ? AND deleted_at IS NULL', p.id);
    if (!n) throw badRequest('Bảng lương chưa có người nào');
    const bad = db.value('SELECT COUNT(*) FROM pr_rows WHERE period_id = ? AND deleted_at IS NULL AND errors IS NOT NULL', p.id);
    if (bad) throw badRequest(`Còn ${bad} dòng có ô tính lỗi (VD chia cho 0). Hãy sửa trước khi trình duyệt.`);
    db.update('pr_periods', p.id, { status: 'pending', submitted_by: req.user.id, submitted_at: T(), updated_at: T() });
    svc.log(p.id, req.user.id, 'submit', 'trình duyệt bảng lương');
    audit.log(req, 'payroll.period.submit', 'pr_period', p.id, `Trình duyệt bảng lương: ${p.name}`);
    notify.send(usersExact(PERM.approve), {
      type: 'payroll.pending', title: `Bảng lương chờ duyệt: ${p.name}`, body: `${req.user.full_name} trình duyệt bảng lương tháng ${monthLabel(p)}`,
      link: `/payroll/periods/${p.id}`, entity: 'pr_period', entityId: p.id, actorId: req.user.id,
    });
    res.json({ ok: true });
  }));
  r.post('/periods/:id/withdraw', manageOnly, ah(async (req, res) => {
    const p = svc.loadPeriod(toInt(req.params.id));
    if (p.status !== 'pending') throw badRequest('Chỉ rút lại được bảng lương đang chờ duyệt');
    db.update('pr_periods', p.id, { status: 'draft', updated_at: T() });
    svc.log(p.id, req.user.id, 'withdraw', 'rút lại để chỉnh sửa');
    audit.log(req, 'payroll.period.withdraw', 'pr_period', p.id, `Rút lại bảng lương: ${p.name}`);
    res.json({ ok: true });
  }));
  r.post('/periods/:id/approve', need(PERM.approve), ah(async (req, res) => {
    const p = svc.loadPeriod(toInt(req.params.id));
    if (p.status !== 'pending') throw badRequest('Bảng lương không ở trạng thái chờ duyệt');
    const { note } = validate(req.body, { note: { type: 'string', max: 2000 } });
    db.update('pr_periods', p.id, { status: 'approved', approved_by: req.user.id, approved_at: T(), approve_note: note || null, updated_at: T() });
    svc.log(p.id, req.user.id, 'approve', `duyệt bảng lương${note ? `: ${note}` : ''}`);
    audit.log(req, 'payroll.period.approve', 'pr_period', p.id, `Duyệt bảng lương: ${p.name}`);
    notify.send([p.submitted_by, ...usersExact(PERM.manage)], {
      type: 'payroll.approved', title: `Bảng lương đã được duyệt: ${p.name}`, body: 'Có thể gửi phiếu lương cho từng người',
      link: `/payroll/periods/${p.id}`, entity: 'pr_period', entityId: p.id, actorId: req.user.id,
    });
    res.json({ ok: true });
  }));
  r.post('/periods/:id/return', need(PERM.approve), ah(async (req, res) => {
    const p = svc.loadPeriod(toInt(req.params.id));
    if (p.status !== 'pending') throw badRequest('Bảng lương không ở trạng thái chờ duyệt');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 2000, label: 'Lý do trả lại' } });
    db.update('pr_periods', p.id, { status: 'draft', updated_at: T() });
    svc.log(p.id, req.user.id, 'return', `trả lại bảng lương: ${reason}`);
    audit.log(req, 'payroll.period.return', 'pr_period', p.id, `Trả lại bảng lương: ${p.name}`);
    notify.send([p.submitted_by, ...usersExact(PERM.manage)], {
      type: 'payroll.returned', title: `Bảng lương bị trả lại: ${p.name}`, body: `Lý do: ${reason}`,
      link: `/payroll/periods/${p.id}`, entity: 'pr_period', entityId: p.id, actorId: req.user.id,
    });
    res.json({ ok: true });
  }));
  r.post('/periods/:id/send', need(PERM.manage, PERM.approve), ah(async (req, res) => {
    const p = svc.loadPeriod(toInt(req.params.id));
    if (p.status !== 'approved') throw badRequest('Chỉ gửi phiếu lương khi bảng lương đã được duyệt');
    const userIds = db.all('SELECT user_id FROM pr_rows WHERE period_id = ? AND deleted_at IS NULL', p.id).map((x) => x.user_id);
    db.tx(() => {
      db.update('pr_periods', p.id, { status: 'sent', sent_by: req.user.id, sent_at: T(), updated_at: T() });
      db.run('DELETE FROM pr_slip_views WHERE period_id = ?', p.id);
    });
    svc.log(p.id, req.user.id, 'send', `gửi phiếu lương cho ${userIds.length} người`);
    audit.log(req, 'payroll.period.send', 'pr_period', p.id, `Gửi phiếu lương: ${p.name}`, { recipients: userIds.length });
    // Thông báo (và email kèm theo) CHỈ báo có phiếu lương mới kèm liên kết — tuyệt đối không có số tiền
    notify.send(userIds, {
      type: 'payroll.slip', title: 'Bạn có phiếu lương mới', body: `Phiếu lương tháng ${monthLabel(p)} đã được gửi. Mở liên kết để xem và xác nhận đã nhận phiếu.`,
      link: `/payroll/slips/${p.id}`, entity: 'pr_period', entityId: p.id, actorId: req.user.id,
    });
    res.json({ ok: true, recipients: userIds.length });
  }));
  r.post('/periods/:id/reopen', need(PERM.manage, PERM.approve), ah(async (req, res) => {
    const p = svc.loadPeriod(toInt(req.params.id));
    if (!['approved', 'sent'].includes(p.status)) throw badRequest('Chỉ mở lại bảng lương đã duyệt hoặc đã gửi phiếu');
    const { reason } = validate(req.body, { reason: { type: 'string', required: true, max: 2000, label: 'Lý do mở lại' } });
    db.update('pr_periods', p.id, { status: 'draft', updated_at: T() });
    svc.log(p.id, req.user.id, 'reopen', `mở lại bảng lương (${STATUS[p.status].toLowerCase()}). Lý do: ${reason}`);
    audit.log(req, 'payroll.period.reopen', 'pr_period', p.id, `Mở lại bảng lương: ${p.name}`, { from: p.status, reason });
    notify.send([...usersExact(PERM.approve), ...usersExact(PERM.manage)], {
      type: 'payroll.reopened', title: `Bảng lương được mở lại: ${p.name}`, body: `${req.user.full_name} mở lại. Lý do: ${reason}`,
      link: `/payroll/periods/${p.id}`, entity: 'pr_period', entityId: p.id, actorId: req.user.id,
    });
    res.json({ ok: true });
  }));

  /** Phiếu lương của một người bất kỳ (người lập/duyệt/xem toàn bộ) — để in, đối chiếu. */
  r.get('/periods/:id/slips/:userId', readOnly, (req, res) => {
    const p = svc.loadPeriod(toInt(req.params.id));
    const raw = db.get('SELECT * FROM pr_rows WHERE period_id = ? AND user_id = ? AND deleted_at IS NULL', p.id, toInt(req.params.userId));
    if (!raw) throw notFound('Người này không có trong bảng lương');
    const row = svc.rowOut(raw);
    audit.log(req, 'payroll.slip.view_other', 'pr_period', p.id, `Xem phiếu lương của ${row.full_name}, ${p.name}`, { user_id: row.user_id });
    res.json(svc.slipFor(p, row));
  });

  // =================================================================================== PHIẾU LƯƠNG CỦA TÔI
  r.get('/slips', (req, res) => {
    const uid = req.user.id;
    res.json(db.all(`SELECT p.id, p.name, p.month, p.year, p.sent_at, COALESCE(p.kind, 'monthly') AS kind,
        CASE WHEN v.viewed_at IS NOT NULL THEN 1 ELSE 0 END AS viewed, v.viewed_at, v.confirmed_at,
        (SELECT status FROM pr_inquiries i WHERE i.period_id = p.id AND i.user_id = ? AND i.deleted_at IS NULL) AS inquiry_status
      FROM pr_periods p JOIN pr_rows r ON r.period_id = p.id AND r.user_id = ? AND r.deleted_at IS NULL
      LEFT JOIN pr_slip_views v ON v.period_id = p.id AND v.user_id = ?
      WHERE p.deleted_at IS NULL AND p.status = 'sent' ORDER BY p.year DESC, p.month DESC, p.id DESC`, uid, uid, uid));
  });

  /** Mỗi người CHỈ xem phiếu của chính mình, ở kỳ đã gửi phiếu. */
  function mySlipRow(req) {
    const p = svc.getPeriod(toInt(req.params.pid));
    const raw = p && p.status === 'sent'
      ? db.get('SELECT * FROM pr_rows WHERE period_id = ? AND user_id = ? AND deleted_at IS NULL', p.id, req.user.id) : null;
    if (!raw) throw notFound('Không tìm thấy phiếu lương');
    return { p, row: svc.rowOut(raw) };
  }
  function inquiryThread(inq, viewerId) {
    if (!inq) return null;
    const messages = db.all(`SELECT m.id, m.user_id, m.body, m.created_at, u.full_name AS user_name, u.avatar_color FROM pr_inquiry_messages m
                             LEFT JOIN users u ON u.id = m.user_id WHERE m.inquiry_id = ? AND m.deleted_at IS NULL ORDER BY m.id`, inq.id)
      .map((m) => ({ ...m, mine: m.user_id === viewerId }));
    return { id: inq.id, period_id: inq.period_id, user_id: inq.user_id, status: inq.status, closed_at: inq.closed_at, messages };
  }
  const getInquiry = (pid, uid) => db.get('SELECT * FROM pr_inquiries WHERE period_id = ? AND user_id = ? AND deleted_at IS NULL', pid, uid);

  r.get('/slips/:pid', (req, res) => {
    const { p, row } = mySlipRow(req);
    db.run(`INSERT INTO pr_slip_views (period_id, user_id, viewed_at) VALUES (?, ?, ?)
            ON CONFLICT(period_id, user_id) DO UPDATE SET viewed_at = COALESCE(pr_slip_views.viewed_at, excluded.viewed_at)`, p.id, req.user.id, T());
    const ack = db.get('SELECT viewed_at, confirmed_at, confirm_note FROM pr_slip_views WHERE period_id = ? AND user_id = ?', p.id, req.user.id) || {};
    res.json({ ...svc.slipFor(p, row), ack, inquiry: inquiryThread(getInquiry(p.id, req.user.id), req.user.id) });
  });

  /** Người nhận xác nhận đã nhận phiếu lương (không hủy được; thắc mắc vẫn gửi được sau khi xác nhận). */
  r.post('/slips/:pid/confirm', ah(async (req, res) => {
    const { p } = mySlipRow(req);
    const { note } = validate(req.body, { note: { type: 'string', max: 1000 } });
    const t = T();
    const ex = db.get('SELECT confirmed_at FROM pr_slip_views WHERE period_id = ? AND user_id = ?', p.id, req.user.id);
    if (ex && ex.confirmed_at) throw conflict('Bạn đã xác nhận phiếu lương này');
    db.run(`INSERT INTO pr_slip_views (period_id, user_id, viewed_at, confirmed_at, confirm_note) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(period_id, user_id) DO UPDATE SET viewed_at = COALESCE(pr_slip_views.viewed_at, excluded.viewed_at),
              confirmed_at = excluded.confirmed_at, confirm_note = excluded.confirm_note`, p.id, req.user.id, t, t, note || null);
    audit.log(req, 'payroll.slip.confirm', 'pr_period', p.id, `Xác nhận đã nhận phiếu lương: ${p.name}`);
    res.json({ ok: true, confirmed_at: t });
  }));

  /** Gửi thắc mắc về phiếu (trao đổi riêng giữa người nhận phiếu và người quản lý lương). */
  r.post('/slips/:pid/inquiry', ah(async (req, res) => {
    const { p } = mySlipRow(req);
    const { body } = validate(req.body, { body: { type: 'string', required: true, max: 4000, label: 'Nội dung thắc mắc' } });
    const t = T();
    let inq = getInquiry(p.id, req.user.id);
    const iid = db.tx(() => {
      const id = inq ? inq.id : db.insert('pr_inquiries', { period_id: p.id, user_id: req.user.id, status: 'open', created_by: req.user.id, created_at: t, updated_at: t });
      db.insert('pr_inquiry_messages', { inquiry_id: id, user_id: req.user.id, body, created_at: t });
      db.update('pr_inquiries', id, { status: 'open', last_from: 'owner', last_message_at: t, closed_by: null, closed_at: null, updated_at: t });
      return id;
    });
    audit.log(req, inq ? 'payroll.inquiry.message' : 'payroll.inquiry.create', 'pr_inquiry', iid, `Gửi thắc mắc về phiếu lương: ${p.name}`);
    notify.send(usersExact(PERM.manage), {
      type: 'payroll.inquiry', title: `${req.user.full_name} gửi thắc mắc về phiếu lương tháng ${monthLabel(p)}`,
      link: `/payroll?tab=inquiries&open=${iid}`, entity: 'pr_inquiry', entityId: iid, actorId: req.user.id,
    });
    inq = db.get('SELECT * FROM pr_inquiries WHERE id = ?', iid);
    res.json(inquiryThread(inq, req.user.id));
  }));

  // =================================================================================== THẮC MẮC (người quản lý lương)
  r.get('/inquiries', manageOnly, (req, res) => {
    const st = ['open', 'answered', 'closed'].includes(req.query.status) ? req.query.status : null;
    res.json(db.all(`SELECT i.id, i.period_id, i.user_id, i.status, i.last_from, i.last_message_at, i.created_at,
        p.name AS period_name, p.month, p.year, u.full_name AS user_name, d.name AS department_name,
        (SELECT COUNT(*) FROM pr_inquiry_messages m WHERE m.inquiry_id = i.id AND m.deleted_at IS NULL) AS message_count
      FROM pr_inquiries i JOIN pr_periods p ON p.id = i.period_id LEFT JOIN users u ON u.id = i.user_id LEFT JOIN departments d ON d.id = u.department_id
      WHERE i.deleted_at IS NULL ${st ? 'AND i.status = ?' : ''}
      ORDER BY CASE i.status WHEN 'open' THEN 0 WHEN 'answered' THEN 1 ELSE 2 END, i.last_message_at DESC LIMIT 500`, ...(st ? [st] : [])));
  });
  const loadInquiry = (req) => {
    const inq = db.get('SELECT * FROM pr_inquiries WHERE id = ? AND deleted_at IS NULL', toInt(req.params.iid));
    if (!inq) throw notFound('Không tìm thấy thắc mắc');
    const isOwner = inq.user_id === req.user.id;
    if (!isOwner && !canManage(req.user)) throw notFound('Không tìm thấy thắc mắc');
    return { inq, isOwner };
  };
  r.get('/inquiries/:iid', (req, res) => {
    const { inq, isOwner } = loadInquiry(req);
    const p = svc.getPeriod(inq.period_id);
    if (!isOwner) audit.log(req, 'payroll.inquiry.view', 'pr_inquiry', inq.id, `Xem thắc mắc phiếu lương của ${nameOf(inq.user_id)}`);
    res.json({ ...inquiryThread(inq, req.user.id), period_name: p ? p.name : '', period_status: p ? p.status : null, user_name: nameOf(inq.user_id) });
  });
  r.post('/inquiries/:iid/messages', ah(async (req, res) => {
    const { inq, isOwner } = loadInquiry(req);
    const { body } = validate(req.body, { body: { type: 'string', required: true, max: 4000, label: 'Nội dung' } });
    const p = svc.getPeriod(inq.period_id);
    const t = T();
    db.tx(() => {
      db.insert('pr_inquiry_messages', { inquiry_id: inq.id, user_id: req.user.id, body, created_at: t });
      db.update('pr_inquiries', inq.id, { status: isOwner ? 'open' : 'answered', last_from: isOwner ? 'owner' : 'staff', last_message_at: t, closed_by: null, closed_at: null, updated_at: t });
    });
    audit.log(req, 'payroll.inquiry.message', 'pr_inquiry', inq.id, isOwner ? 'Bổ sung thắc mắc phiếu lương' : `Trả lời thắc mắc phiếu lương của ${nameOf(inq.user_id)}`);
    if (isOwner) {
      notify.send(usersExact(PERM.manage), {
        type: 'payroll.inquiry', title: `${req.user.full_name} gửi thắc mắc về phiếu lương tháng ${p ? monthLabel(p) : ''}`,
        link: `/payroll?tab=inquiries&open=${inq.id}`, entity: 'pr_inquiry', entityId: inq.id, actorId: req.user.id,
      });
    } else {
      notify.send([inq.user_id], {
        type: 'payroll.inquiry', title: `Phản hồi thắc mắc về phiếu lương tháng ${p ? monthLabel(p) : ''}`, body: `${req.user.full_name} đã trả lời`,
        link: `/payroll/slips/${inq.period_id}`, entity: 'pr_inquiry', entityId: inq.id, actorId: req.user.id,
      });
    }
    res.json(inquiryThread(db.get('SELECT * FROM pr_inquiries WHERE id = ?', inq.id), req.user.id));
  }));
  r.post('/inquiries/:iid/close', ah(async (req, res) => {
    const { inq } = loadInquiry(req);
    const reopen = !!(req.body && req.body.reopen);
    db.update('pr_inquiries', inq.id, reopen ? { status: 'open', closed_by: null, closed_at: null, updated_at: T() } : { status: 'closed', closed_by: req.user.id, closed_at: T(), updated_at: T() });
    audit.log(req, reopen ? 'payroll.inquiry.reopen' : 'payroll.inquiry.close', 'pr_inquiry', inq.id, `${reopen ? 'Mở lại' : 'Đóng'} thắc mắc phiếu lương của ${nameOf(inq.user_id)}`);
    res.json({ ok: true });
  }));

  // =================================================================================== ỨNG LƯƠNG
  r.get('/advances', (req, res) => {
    const scope = ['mine', 'pending', 'all'].includes(req.query.scope) ? req.query.scope : 'mine';
    if (scope !== 'mine' && !canRead(req.user)) throw forbidden('Bạn không có quyền xem đề xuất ứng lương của người khác');
    const where = ['a.deleted_at IS NULL'];
    const params = [];
    if (scope === 'mine') { where.push('a.user_id = ?'); params.push(req.user.id); }
    if (scope === 'pending') where.push(`a.status = 'pending'`);
    if (req.query.status && S.ADV_STATUS[req.query.status] && scope !== 'pending') { where.push('a.status = ?'); params.push(req.query.status); }
    const rows = db.all(`SELECT a.*, u.full_name AS user_name, d.name AS department_name, du.full_name AS decided_by_name,
        dp.name AS deducted_period_name, dp.status AS deducted_period_status
      FROM pr_advances a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN users du ON du.id = a.decided_by
      LEFT JOIN pr_periods dp ON dp.id = a.deducted_period_id AND dp.deleted_at IS NULL
      WHERE ${where.join(' AND ')} ORDER BY CASE a.status WHEN 'pending' THEN 0 ELSE 1 END, a.id DESC LIMIT 500`, ...params);
    if (scope !== 'mine') audit.log(req, 'payroll.advance.list', 'pr_advance', null, `Xem danh sách đề xuất ứng lương (${scope === 'pending' ? 'chờ duyệt' : 'tất cả'})`);
    const approver = canApprove(req.user);
    const manager = canManage(req.user);
    res.json(rows.map((a) => ({
      ...a,
      can_cancel: a.user_id === req.user.id && a.status === 'pending',
      can_decide: approver && a.status === 'pending' && a.user_id !== req.user.id,
      can_set_deduct: manager && a.status === 'approved' && (!a.deducted_period_name || a.deducted_period_status === 'draft'),
    })));
  });
  r.post('/advances', ah(async (req, res) => {
    const data = validate(req.body, {
      amount: { type: 'number', required: true, min: 1000, max: 10000000000, label: 'Số tiền đề nghị ứng' },
      reason: { type: 'string', required: true, max: 2000, label: 'Lý do' },
      needed_date: { type: 'date', label: 'Ngày cần nhận' },
    });
    const t = T();
    const id = db.insert('pr_advances', {
      user_id: req.user.id, amount: Math.round(data.amount), reason: data.reason, needed_date: data.needed_date || null, status: 'pending',
      created_by: req.user.id, created_at: t, updated_at: t,
    });
    audit.log(req, 'payroll.advance.create', 'pr_advance', id, 'Tạo đề xuất ứng lương');
    notify.send(usersExact(PERM.approve), {
      type: 'payroll.advance', title: `${req.user.full_name} đề xuất ứng lương`, body: 'Đề xuất đang chờ duyệt',
      link: '/payroll?tab=advances&scope=pending', entity: 'pr_advance', entityId: id, actorId: req.user.id,
    });
    res.json({ id });
  }));
  const loadAdvance = (req) => {
    const a = db.get('SELECT * FROM pr_advances WHERE id = ? AND deleted_at IS NULL', toInt(req.params.aid));
    if (!a || (a.user_id !== req.user.id && !canRead(req.user))) throw notFound('Không tìm thấy đề xuất ứng lương');
    return a;
  };
  r.post('/advances/:aid/cancel', ah(async (req, res) => {
    const a = loadAdvance(req);
    if (a.user_id !== req.user.id) throw forbidden('Chỉ người đề xuất mới được hủy');
    if (a.status !== 'pending') throw badRequest('Chỉ hủy được đề xuất đang chờ duyệt');
    db.update('pr_advances', a.id, { status: 'cancelled', updated_at: T() });
    audit.log(req, 'payroll.advance.cancel', 'pr_advance', a.id, 'Hủy đề xuất ứng lương');
    res.json({ ok: true });
  }));
  r.post('/advances/:aid/decide', need(PERM.approve), ah(async (req, res) => {
    const a = loadAdvance(req);
    if (a.status !== 'pending') throw badRequest('Đề xuất đã được xử lý');
    if (a.user_id === req.user.id) throw forbidden('Không tự duyệt đề xuất ứng lương của chính mình');
    const data = validate(req.body, { approve: { type: 'bool', required: true }, note: { type: 'string', max: 2000 }, deduct_ym: { type: 'string', max: 7 } });
    if (!data.approve && !data.note) throw badRequest('Cần nêu lý do khi không duyệt');
    if (data.deduct_ym && !YM_RE.test(data.deduct_ym)) throw badRequest('Tháng khấu trừ không hợp lệ (YYYY-MM)');
    const status = data.approve ? 'approved' : 'rejected';
    // Tháng khấu trừ mặc định: tháng của ngày cần nhận, nếu không có thì tháng duyệt
    const deductYm = data.approve ? (data.deduct_ym || (a.needed_date ? a.needed_date.slice(0, 7) : today().slice(0, 7))) : null;
    db.update('pr_advances', a.id, { status, decided_by: req.user.id, decided_at: T(), decision_note: data.note || null, deduct_ym: deductYm, updated_at: T() });
    const who = nameOf(a.user_id);
    audit.log(req, `payroll.advance.${data.approve ? 'approve' : 'reject'}`, 'pr_advance', a.id, `${data.approve ? 'Duyệt' : 'Không duyệt'} đề xuất ứng lương của ${who}`);
    notify.send([a.user_id], {
      type: 'payroll.advance', title: data.approve ? 'Đề xuất ứng lương của bạn đã được duyệt' : 'Đề xuất ứng lương của bạn không được duyệt',
      body: data.note ? `Ý kiến: ${data.note}` : null, link: '/payroll?tab=advances', entity: 'pr_advance', entityId: a.id, actorId: req.user.id,
    });
    if (data.approve) {
      notify.send(usersExact(PERM.manage), {
        type: 'payroll.advance', title: `Đề xuất ứng lương của ${who} đã được duyệt`, body: 'Theo dõi chi tạm ứng và khấu trừ vào kỳ lương',
        link: '/payroll?tab=advances&scope=all', entity: 'pr_advance', entityId: a.id, actorId: req.user.id,
      });
    }
    res.json({ ok: true });
  }));
  /** Người lập bảng lương đổi tháng khấu trừ của khoản ứng đã duyệt (chưa trừ vào kỳ đã khóa). */
  r.put('/advances/:aid/deduct', manageOnly, ah(async (req, res) => {
    const a = loadAdvance(req);
    if (a.status !== 'approved') throw badRequest('Chỉ đổi tháng khấu trừ của đề xuất đã duyệt');
    const { deduct_ym: ym } = validate(req.body, { deduct_ym: { type: 'string', required: true, max: 7, label: 'Tháng khấu trừ' } });
    if (!YM_RE.test(ym)) throw badRequest('Tháng khấu trừ không hợp lệ (YYYY-MM)');
    const dp = a.deducted_period_id ? db.get('SELECT id, status FROM pr_periods WHERE id = ? AND deleted_at IS NULL', a.deducted_period_id) : null;
    if (dp && dp.status !== 'draft') throw badRequest('Khoản ứng đã được trừ vào kỳ lương đã trình hoặc đã duyệt');
    db.update('pr_advances', a.id, { deduct_ym: ym, deducted_period_id: dp ? null : a.deducted_period_id, updated_at: T() });
    audit.log(req, 'payroll.advance.deduct', 'pr_advance', a.id, `Đổi tháng khấu trừ đề xuất ứng lương của ${nameOf(a.user_id)}`, { deduct_ym: ym });
    res.json({ ok: true });
  }));
}

module.exports = { buildRoutes };
