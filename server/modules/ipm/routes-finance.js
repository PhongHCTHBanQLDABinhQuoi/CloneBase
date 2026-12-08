'use strict';
/**
 * API tài chính dự án (chỉ người được cấp trực tiếp quyền ipm.finance — Phòng KH-TC, Ban Giám đốc):
 * kế hoạch vốn năm theo dự án và nguồn (giao đầu năm, điều chỉnh, bổ sung), giải ngân từng lần (tạm ứng, thanh toán,
 * thu hồi tạm ứng, chi khác), tỷ lệ giải ngân theo tháng so với kế hoạch, cảnh báo chậm giải ngân.
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, now, today } = require('../../core/http');
const C = require('./catalogs');

function financeRoutes(r, ctx, svc) {
  const { db, audit } = ctx;
  const need = (ok, msg) => { if (!ok) throw forbidden(msg); };
  const fin = (req) => need(svc.canFinance(req.user), 'Chỉ người có quyền tài chính dự án (ipm.finance) được xem, cập nhật vốn và giải ngân');
  const idOf = (v, label) => { const n = toInt(v); if (!n || n < 1) throw notFound(`Không tìm thấy ${label}`); return n; };
  const yearQ = (v) => { const y = toInt(v); return y && y >= 2000 && y <= 2100 ? y : Number(today().slice(0, 4)); };

  // ================================================================== KẾ HOẠCH VỐN
  const planSchema = {
    project_id: { type: 'int', required: true, label: 'Dự án' },
    year: { type: 'int', required: true, min: 2000, max: 2100, label: 'Năm kế hoạch' },
    funding_source: { type: 'string', required: true, max: 30, label: 'Nguồn vốn' },
    kind: { type: 'enum', values: Object.keys(C.PLAN_KINDS), required: true, label: 'Loại kế hoạch' },
    amount: { type: 'int', required: true, min: -1e15, max: 1e15, label: 'Số vốn' },
    decision_no: { type: 'string', max: 100, label: 'Số quyết định giao vốn' },
    decision_date: { type: 'date', label: 'Ngày quyết định' },
    note: { type: 'string', max: 2000, label: 'Ghi chú' },
  };
  function checkPlan(data) {
    if (data.project_id && !svc.getProject(data.project_id)) throw badRequest('Dự án không tồn tại');
    if (data.kind && data.kind !== 'adjust' && data.amount !== undefined && data.amount < 0) throw badRequest('Số vốn giao đầu năm, bổ sung phải lớn hơn hoặc bằng 0 (dùng “Điều chỉnh” để giảm vốn)');
  }
  r.get('/capital/plans', (req, res) => {
    fin(req);
    const where = ['c.deleted_at IS NULL', 'p.deleted_at IS NULL']; const params = [];
    if (toInt(req.query.project_id)) { where.push('c.project_id = ?'); params.push(toInt(req.query.project_id)); }
    if (req.query.year) { where.push('c.year = ?'); params.push(yearQ(req.query.year)); }
    if (req.query.source) { where.push('c.funding_source = ?'); params.push(String(req.query.source)); }
    const rows = db.all(`SELECT c.*, p.code AS project_code, p.name AS project_name FROM ipm_capital_plans c JOIN ipm_projects p ON p.id = c.project_id
                         WHERE ${where.join(' AND ')} ORDER BY c.year DESC, p.code, c.funding_source, COALESCE(c.decision_date, '0000'), c.id`, ...params);
    res.json(rows.map((x) => ({ ...x, kind_name: C.PLAN_KINDS[x.kind], source_name: svc.cat.nameOf('funding_sources', x.funding_source) })));
  });
  r.post('/capital/plans', ah(async (req, res) => {
    fin(req);
    const data = validate(req.body, planSchema);
    checkPlan(data);
    const t = now();
    const id = db.insert('ipm_capital_plans', { ...data, created_by: req.user.id, created_at: t, updated_at: t });
    const p = svc.getProject(data.project_id);
    audit.log(req, 'ipm.capital.create', 'ipm_project', p.id, `Kế hoạch vốn năm ${data.year} (${C.PLAN_KINDS[data.kind].toLowerCase()}) dự án ${p.code}`);
    res.json({ id });
  }));
  const planOr404 = (id) => { const x = db.get('SELECT * FROM ipm_capital_plans WHERE id = ? AND deleted_at IS NULL', id); if (!x) throw notFound('Không tìm thấy kế hoạch vốn'); return x; };
  r.put('/capital/plans/:kid', ah(async (req, res) => {
    fin(req);
    const x = planOr404(idOf(req.params.kid, 'kế hoạch vốn'));
    const data = validate(req.body, planSchema, { partial: true });
    checkPlan({ ...x, ...data });
    db.update('ipm_capital_plans', x.id, { ...data, updated_at: now() });
    audit.log(req, 'ipm.capital.update', 'ipm_project', x.project_id, `Sửa kế hoạch vốn năm ${data.year || x.year}`, { fields: Object.keys(data) });
    res.json({ ok: true });
  }));
  r.delete('/capital/plans/:kid', ah(async (req, res) => {
    fin(req);
    const x = planOr404(idOf(req.params.kid, 'kế hoạch vốn'));
    db.update('ipm_capital_plans', x.id, { deleted_at: now() });
    audit.log(req, 'ipm.capital.delete', 'ipm_project', x.project_id, `Xóa kế hoạch vốn năm ${x.year}`);
    res.json({ ok: true });
  }));

  /** Tổng hợp kế hoạch vốn và giải ngân năm theo dự án × nguồn + biểu đồ theo tháng. */
  r.get('/capital/summary', (req, res) => {
    fin(req);
    const year = yearQ(req.query.year);
    const projectId = toInt(req.query.project_id) || null;
    const source = req.query.source ? String(req.query.source) : null;
    const rows = svc.capitalSummary(year, { projectId, source });
    const bySource = new Map();
    for (const r0 of rows) {
      const k = r0.funding_source || '';
      if (!bySource.has(k)) bySource.set(k, { funding_source: r0.funding_source, source_name: r0.source_name, initial: 0, adjust: 0, supplement: 0, plan: 0, disbursed: 0 });
      const o = bySource.get(k);
      ['initial', 'adjust', 'supplement', 'plan', 'disbursed'].forEach((f) => { o[f] += r0[f] || 0; });
    }
    const sources = [...bySource.values()].map((o) => ({ ...o, ...svc.lateFlag(year, o.plan, o.disbursed) }));
    const total = { plan: svc.sum(rows, 'plan'), disbursed: svc.sum(rows, 'disbursed') };
    Object.assign(total, svc.lateFlag(year, total.plan, total.disbursed));
    res.json({ year, rows, sources, total, chart: svc.monthly(year, { projectId, source }), targets: svc.cat.options().disburse_targets });
  });

  // ================================================================== GIẢI NGÂN
  const dSchema = {
    project_id: { type: 'int', required: true, label: 'Dự án' },
    contract_id: { type: 'int', label: 'Hợp đồng' },
    kind: { type: 'enum', values: Object.keys(C.DISB_KINDS), required: true, label: 'Loại giải ngân' },
    pay_date: { type: 'date', required: true, label: 'Ngày giải ngân' },
    plan_year: { type: 'int', min: 2000, max: 2100, label: 'Thuộc kế hoạch vốn năm' },
    amount: { type: 'int', required: true, min: 1, max: 1e15, label: 'Số tiền giải ngân' },
    advance_recovered: { type: 'int', min: 0, max: 1e15, label: 'Thu hồi tạm ứng' },
    funding_source: { type: 'string', max: 30, label: 'Nguồn vốn' },
    voucher_no: { type: 'string', max: 100, label: 'Số chứng từ' },
    content: { type: 'string', max: 1000, label: 'Nội dung' },
  };
  function checkDisb(data, cur = null) {
    const p = svc.getProject(data.project_id);
    if (!p) throw badRequest('Dự án không tồn tại');
    if (['advance', 'payment'].includes(data.kind) && !data.contract_id) throw badRequest('Tạm ứng, thanh toán phải gắn với một hợp đồng');
    if (data.kind === 'advance' && data.advance_recovered) throw badRequest('Lần tạm ứng không có thu hồi tạm ứng');
    if (data.contract_id) {
      const c = svc.getContract(data.contract_id);
      if (!c) throw badRequest('Hợp đồng không tồn tại');
      if (c.project_id !== p.id) throw badRequest('Hợp đồng không thuộc dự án đã chọn');
      const fig = svc.contractFigures([c.id]).get(c.id);
      const curAmt = cur && cur.contract_id === c.id ? cur.amount : 0;
      const curRec = cur && cur.contract_id === c.id ? (cur.advance_recovered || 0) : 0;
      const curAdv = cur && cur.contract_id === c.id && cur.kind === 'advance' ? cur.amount : 0;
      if (fig.current_value > 0 && fig.disbursed - curAmt + data.amount > fig.current_value) {
        throw badRequest(`Tổng giải ngân vượt giá trị hợp đồng (còn lại ${(fig.current_value - fig.disbursed + curAmt).toLocaleString('vi-VN')} đồng)`);
      }
      const outstanding = (fig.advance - curAdv) - (fig.recovered - curRec);
      if ((data.advance_recovered || 0) > outstanding) throw badRequest(`Thu hồi tạm ứng vượt số dư tạm ứng chưa thu hồi (${outstanding.toLocaleString('vi-VN')} đồng)`);
    }
    if (!data.plan_year) data.plan_year = Number(String(data.pay_date).slice(0, 4));
    if (!data.funding_source) {
      const srcs = svc.parseList(p.funding_sources);
      if (srcs.length === 1) data.funding_source = srcs[0];
    }
    return data;
  }
  r.get('/disbursements', (req, res) => {
    fin(req);
    const where = ['d.deleted_at IS NULL', 'p.deleted_at IS NULL']; const params = [];
    if (toInt(req.query.project_id)) { where.push('d.project_id = ?'); params.push(toInt(req.query.project_id)); }
    if (toInt(req.query.contract_id)) { where.push('d.contract_id = ?'); params.push(toInt(req.query.contract_id)); }
    if (req.query.year) { where.push('d.plan_year = ?'); params.push(yearQ(req.query.year)); }
    if (req.query.source) { where.push('d.funding_source = ?'); params.push(String(req.query.source)); }
    if (C.DISB_KINDS[req.query.kind]) { where.push('d.kind = ?'); params.push(req.query.kind); }
    const rows = db.all(`SELECT d.*, p.code AS project_code, p.name AS project_name, c.number AS contract_number
                         FROM ipm_disbursements d JOIN ipm_projects p ON p.id = d.project_id LEFT JOIN ipm_contracts c ON c.id = d.contract_id
                         WHERE ${where.join(' AND ')} ORDER BY d.pay_date DESC, d.id DESC LIMIT 2000`, ...params);
    res.json(rows.map((d) => ({ ...d, kind_name: C.DISB_KINDS[d.kind], source_name: svc.cat.nameOf('funding_sources', d.funding_source) })));
  });
  r.post('/disbursements', ah(async (req, res) => {
    fin(req);
    const data = checkDisb(validate(req.body, dSchema));
    const t = now();
    const id = db.insert('ipm_disbursements', { advance_recovered: 0, ...data, created_by: req.user.id, created_at: t, updated_at: t });
    const p = svc.getProject(data.project_id);
    audit.log(req, 'ipm.disbursement.create', 'ipm_project', p.id, `${C.DISB_KINDS[data.kind]} ngày ${data.pay_date} (dự án ${p.code}${data.voucher_no ? `, chứng từ ${data.voucher_no}` : ''})`);
    res.json({ id });
  }));
  const dOr404 = (id) => { const d = db.get('SELECT * FROM ipm_disbursements WHERE id = ? AND deleted_at IS NULL', id); if (!d) throw notFound('Không tìm thấy lần giải ngân'); return d; };
  r.put('/disbursements/:did', ah(async (req, res) => {
    fin(req);
    const d = dOr404(idOf(req.params.did, 'lần giải ngân'));
    const data = validate(req.body, dSchema, { partial: true });
    const merged = checkDisb({ ...d, ...data }, d);
    const patch = { ...data, updated_at: now() };
    if (data.plan_year === undefined && data.pay_date) patch.plan_year = merged.plan_year;
    db.update('ipm_disbursements', d.id, patch);
    audit.log(req, 'ipm.disbursement.update', 'ipm_project', d.project_id, `Sửa lần giải ngân ngày ${merged.pay_date}`, { fields: Object.keys(data) });
    res.json({ ok: true });
  }));
  r.delete('/disbursements/:did', ah(async (req, res) => {
    fin(req);
    const d = dOr404(idOf(req.params.did, 'lần giải ngân'));
    if (d.kind === 'advance' && d.contract_id) {
      const fig = svc.contractFigures([d.contract_id]).get(d.contract_id);
      if (fig && fig.recovered > fig.advance - d.amount) throw badRequest('Đã thu hồi một phần tạm ứng này — xóa các lần thu hồi trước');
    }
    db.update('ipm_disbursements', d.id, { deleted_at: now() });
    audit.log(req, 'ipm.disbursement.delete', 'ipm_project', d.project_id, `Xóa lần giải ngân ngày ${d.pay_date}`);
    res.json({ ok: true });
  }));
}

module.exports = { financeRoutes };
