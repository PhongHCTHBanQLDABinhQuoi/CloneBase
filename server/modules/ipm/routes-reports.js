'use strict';
/**
 * API báo cáo và cấu hình module DỰ ÁN ĐẦU TƯ:
 *  - Tổng hợp danh mục dự án; tình hình giải ngân theo nguồn (ipm.finance); báo cáo giám sát, đánh giá đầu tư theo kỳ
 *    (6 tháng, năm — cột cấu hình được). Mọi báo cáo xuất Excel (?format=xlsx), giao diện có nút In.
 *  - Cấu hình danh mục (nhóm dự án, loại/cấp công trình, nguồn vốn, hình thức/phương thức LCNT, loại hợp đồng,
 *    thủ tục pháp lý mẫu…), tham số (nhắc bảo lãnh, chỉ tiêu giải ngân), cột báo cáo giám sát.
 */
const { ah, validate, badRequest, forbidden, notFound, toInt, now, today, sendCsv } = require('../../core/http');
const { buildXlsx } = require('../../lib/xlsx');
const C = require('./catalogs');

function reportRoutes(r, ctx, svc) {
  const { db, audit, settings } = ctx;
  const need = (ok, msg) => { if (!ok) throw forbidden(msg); };
  const yearQ = (v) => { const y = toInt(v); return y && y >= 2000 && y <= 2100 ? y : Number(today().slice(0, 4)); };
  const unitOf = (q) => (String(q.unit) === '1000000' ? 1000000 : 1);
  const money = (v, unit) => (v === null || v === undefined || v === '' ? null : unit === 1 ? Number(v) : Math.round((Number(v) / unit) * 1000) / 1000);
  const fmtD = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
  const unitLabel = (unit) => (unit === 1 ? 'đồng' : 'triệu đồng');
  function sendXlsx(res, filename, sheets) {
    const buf = buildXlsx(sheets);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
    res.send(buf);
  }

  // ================================================================== 1. TỔNG HỢP DANH MỤC DỰ ÁN
  r.get('/reports/catalog', (req, res) => {
    need(svc.canView(req.user), 'Bạn không có quyền xem báo cáo dự án');
    const q = req.query; const unit = unitOf(q);
    const where = ['deleted_at IS NULL']; const params = [];
    if (C.PHASES[q.phase]) { where.push('phase = ?'); params.push(q.phase); }
    if (q.status === 'open') where.push("status IN ('active','paused')");
    else if (C.STATUSES[q.status]) { where.push('status = ?'); params.push(q.status); }
    if (q.group) { where.push('group_code = ?'); params.push(String(q.group)); }
    const rows = db.all(`SELECT * FROM ipm_projects WHERE ${where.join(' AND ')} ORDER BY code`, ...params);
    const dm = svc.decisionsMap(rows.map((p) => p.id));
    const data = rows.map((p, i) => {
      const x = svc.decorateProject(p, req.user, dm.get(p.id) || []);
      return {
        stt: i + 1, id: x.id, code: x.code, name: x.name, group: x.group_name, work_type: x.work_type_name, work_level: x.work_level_name,
        location: x.location, scale: x.scale, investor: x.investor, decision_level: x.decision_level_name,
        policy: x.policy_no ? `${x.policy_no}, ${fmtD(x.policy_date)}` : '', decision: x.decision_no ? `${x.decision_no}, ${fmtD(x.decision_date)}${x.adjust_count ? ` (điều chỉnh ${x.adjust_count} lần)` : ''}` : '',
        total: money(x.total, unit), sources: x.sources_text, duration: [x.start_year, x.end_year].filter(Boolean).join('–'),
        phase: x.phase_name, status: x.status_name, progress: x.progress_pct, department: x.department_name, officer: x.officer_name,
      };
    });
    const cols = [
      { label: 'STT', key: 'stt', type: 'number', width: 6 }, { label: 'Mã dự án', key: 'code', type: 'text', width: 12 }, { label: 'Tên dự án', key: 'name', width: 50 },
      { label: 'Nhóm', key: 'group', width: 10 }, { label: 'Loại công trình', key: 'work_type', width: 22 }, { label: 'Cấp công trình', key: 'work_level', width: 12 },
      { label: 'Địa điểm', key: 'location', width: 28 }, { label: 'Quy mô', key: 'scale', width: 36 }, { label: 'Chủ đầu tư', key: 'investor', width: 28 },
      { label: 'Cấp quyết định đầu tư', key: 'decision_level', width: 22 }, { label: 'QĐ chủ trương đầu tư', key: 'policy', width: 22 },
      { label: 'QĐ phê duyệt, điều chỉnh dự án', key: 'decision', width: 28 },
      ...(svc.canValues(req.user) ? [{ label: `Tổng mức đầu tư (${unitLabel(unit)})`, key: 'total', type: 'number', width: 18 }] : []),
      { label: 'Nguồn vốn', key: 'sources', width: 24 }, { label: 'Thời gian thực hiện', key: 'duration', width: 14 },
      { label: 'Giai đoạn', key: 'phase', width: 18 }, { label: 'Trạng thái', key: 'status', width: 16 }, { label: 'Khối lượng hoàn thành (%)', key: 'progress', type: 'number', width: 12 },
      { label: 'Phòng phụ trách', key: 'department', width: 24 }, { label: 'Cán bộ phụ trách', key: 'officer', width: 22 },
    ];
    if (q.format === 'xlsx') {
      audit.log(req, 'ipm.report.export', 'ipm', null, `Xuất báo cáo tổng hợp danh mục dự án (${data.length} dự án)`);
      return sendCsv(res, 'tong-hop-danh-muc-du-an.xlsx', cols, data);
    }
    res.json({ columns: cols.map((c) => ({ key: c.key, label: c.label, type: c.type })), rows: data, unit, generated_at: now() });
  });

  // ================================================================== 2. TÌNH HÌNH GIẢI NGÂN THEO NGUỒN
  r.get('/reports/disbursement', (req, res) => {
    need(svc.canFinance(req.user), 'Chỉ người có quyền tài chính dự án được xem báo cáo giải ngân');
    const q = req.query; const unit = unitOf(q); const year = yearQ(q.year);
    const month = Math.max(1, Math.min(12, toInt(q.month) || (year === Number(today().slice(0, 4)) ? Number(today().slice(5, 7)) : 12)));
    const last = new Date(year, month, 0);
    const upTo = month === 12 ? '9999-12-31' : `${year}-${String(month).padStart(2, '0')}-${String(last.getDate()).padStart(2, '0')}`;
    const rows = svc.capitalSummary(year, { upTo });
    const bySrc = new Map();
    for (const x of rows) {
      const k = x.funding_source || '';
      if (!bySrc.has(k)) bySrc.set(k, { source: x.source_name, initial: 0, adjust: 0, supplement: 0, plan: 0, disbursed: 0, projects: 0 });
      const o = bySrc.get(k); ['initial', 'adjust', 'supplement', 'plan', 'disbursed'].forEach((f) => { o[f] += x[f] || 0; }); o.projects++;
    }
    const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
    const target = svc.targetAt(month);
    const sources = [...bySrc.values()].map((o, i) => ({ stt: i + 1, ...o, rate: pct(o.disbursed, o.plan), remain: o.plan - o.disbursed }));
    const tot = sources.reduce((t, o) => { ['initial', 'adjust', 'supplement', 'plan', 'disbursed', 'remain'].forEach((f) => { t[f] += o[f]; }); return t; }, { initial: 0, adjust: 0, supplement: 0, plan: 0, disbursed: 0, remain: 0 });
    tot.rate = pct(tot.disbursed, tot.plan);
    const detail = rows.map((x, i) => ({ stt: i + 1, code: x.project_code, name: x.project_name, source: x.source_name, initial: x.initial, adjust: x.adjust, supplement: x.supplement, plan: x.plan, disbursed: x.disbursed, rate: pct(x.disbursed, x.plan), late: x.late ? 'Chậm giải ngân' : '' }));
    const m = (v) => money(v, unit);
    const sCols = [
      { label: 'STT', key: 'stt', type: 'number', width: 6 }, { label: 'Nguồn vốn', key: 'source', width: 34 }, { label: 'Số dự án', key: 'projects', type: 'number', width: 10 },
      { label: 'KH giao đầu năm', value: (o) => m(o.initial), type: 'number', width: 18 }, { label: 'Điều chỉnh', value: (o) => m(o.adjust), type: 'number', width: 16 },
      { label: 'Bổ sung', value: (o) => m(o.supplement), type: 'number', width: 16 }, { label: 'Tổng kế hoạch', value: (o) => m(o.plan), type: 'number', width: 18 },
      { label: `Giải ngân đến cuối tháng ${month}/${year}`, value: (o) => m(o.disbursed), type: 'number', width: 20 },
      { label: 'Tỷ lệ (%)', key: 'rate', type: 'number', width: 10 }, { label: 'Còn lại chưa giải ngân', value: (o) => m(o.remain), type: 'number', width: 18 },
    ];
    const dCols = [
      { label: 'STT', key: 'stt', type: 'number', width: 6 }, { label: 'Mã dự án', key: 'code', type: 'text', width: 12 }, { label: 'Tên dự án', key: 'name', width: 44 },
      { label: 'Nguồn vốn', key: 'source', width: 26 }, { label: 'KH giao đầu năm', value: (o) => m(o.initial), type: 'number', width: 16 },
      { label: 'Điều chỉnh', value: (o) => m(o.adjust), type: 'number', width: 14 }, { label: 'Bổ sung', value: (o) => m(o.supplement), type: 'number', width: 14 },
      { label: 'Tổng kế hoạch', value: (o) => m(o.plan), type: 'number', width: 16 }, { label: 'Đã giải ngân', value: (o) => m(o.disbursed), type: 'number', width: 16 },
      { label: 'Tỷ lệ (%)', key: 'rate', type: 'number', width: 10 }, { label: 'Cảnh báo', key: 'late', width: 16 },
    ];
    if (q.format === 'xlsx') {
      audit.log(req, 'ipm.report.export', 'ipm', null, `Xuất báo cáo giải ngân năm ${year} đến tháng ${month}`);
      return sendXlsx(res, `giai-ngan-theo-nguon-${year}-t${month}.xlsx`, [
        { name: 'Theo nguồn vốn', columns: sCols, rows: [...sources, { stt: '', source: 'Tổng cộng', projects: '', ...tot }] },
        { name: 'Chi tiết dự án', columns: dCols, rows: detail },
      ]);
    }
    res.json({ year, month, target, unit, sources, total: tot, detail, generated_at: now() });
  });

  // ================================================================== 3. GIÁM SÁT, ĐÁNH GIÁ ĐẦU TƯ THEO KỲ
  const periodRange = (year, period) => (period === 'H1' ? [`${year}-01-01`, `${year}-06-30`] : [`${year}-01-01`, `${year}-12-31`]);
  r.get('/reports/monitoring', (req, res) => {
    need(svc.canView(req.user), 'Bạn không có quyền xem báo cáo giám sát, đánh giá đầu tư');
    const q = req.query; const unit = unitOf(q); const year = yearQ(q.year); const period = q.period === 'H1' ? 'H1' : 'Y';
    const [from, to] = periodRange(year, period);
    const periodKey = `${year}-${period}`;
    const fin = svc.canFinance(req.user); const vals = svc.canValues(req.user);
    const cols = svc.cat.monitorColumns().filter((c) => (!c.finance || fin) && (!c.money || c.finance || vals));
    const where = ['deleted_at IS NULL']; const params = [];
    if (q.status === 'open' || !q.status) where.push("status <> 'cancelled'");
    else if (C.STATUSES[q.status]) { where.push('status = ?'); params.push(q.status); }
    const projects = db.all(`SELECT * FROM ipm_projects WHERE ${where.join(' AND ')} ORDER BY code`, ...params);
    const dm = svc.decisionsMap(projects.map((p) => p.id));
    const notes = new Map(db.all('SELECT * FROM ipm_period_notes WHERE period_key = ?', periodKey).map((n) => [n.project_id, n]));
    const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
    const data = projects.map((p, i) => {
      const x = svc.decorateProject(p, req.user, dm.get(p.id) || []);
      const n = notes.get(p.id) || {};
      const row = {
        stt: i + 1, id: p.id, code: x.code, name: x.name, group: x.group_name, investor: x.investor, location: x.location,
        duration: [x.start_year, x.end_year].filter(Boolean).join('–'), decision: x.decision_no ? `${x.decision_no}, ${fmtD(x.decision_date)}` : '',
        total: money(x.total, unit), sources: x.sources_text, progress: x.progress_pct, phase: x.phase_name, status: x.status_name,
        issues: n.issues || '', proposals: n.proposals || '', officer: x.officer_name,
      };
      if (fin) {
        const plan = svc.sum(svc.plansOf(year, { projectId: p.id }), 'a');
        const disbPeriod = svc.sum(svc.disbOf(year, { projectId: p.id, from, upTo: period === 'Y' ? '9999-12-31' : to }), 'a');
        Object.assign(row, {
          capital_prior: money(svc.capitalPrior(p.id, year), unit), capital_year: money(plan, unit),
          disb_period: money(disbPeriod, unit), disb_year: money(disbPeriod, unit), disb_rate: pct(disbPeriod, plan),
          disb_cum: money(svc.disbCumulative(p.id, period === 'Y' ? `${year}-12-31` : to), unit),
        });
      }
      return row;
    });
    const xcols = [{ label: 'STT', key: 'stt', type: 'number', width: 6 }, ...cols.map((c) => ({
      label: c.money ? `${c.label} (${unitLabel(unit)})` : c.label, key: c.key, type: c.money || c.pct ? 'number' : (c.key === 'code' ? 'text' : undefined),
      width: ['name', 'issues', 'proposals'].includes(c.key) ? 44 : c.money ? 18 : 16,
    }))];
    if (q.format === 'xlsx') {
      audit.log(req, 'ipm.report.export', 'ipm', null, `Xuất báo cáo giám sát, đánh giá đầu tư kỳ ${period === 'H1' ? '6 tháng' : 'năm'} ${year}`);
      return sendCsv(res, `giam-sat-danh-gia-dau-tu-${period === 'H1' ? '6-thang' : 'nam'}-${year}.xlsx`, xcols, data);
    }
    res.json({ year, period, period_key: periodKey, from, to, unit, columns: xcols.map((c) => ({ key: c.key, label: c.label, type: c.type })), rows: data, can_edit_notes: svc.canManage(req.user), generated_at: now() });
  });
  /** Ghi khó khăn, vướng mắc và kiến nghị của dự án trong kỳ báo cáo. */
  r.put('/reports/notes', ah(async (req, res) => {
    need(svc.canManage(req.user), 'Bạn không có quyền cập nhật nội dung báo cáo');
    const data = validate(req.body, {
      project_id: { type: 'int', required: true, label: 'Dự án' },
      period_key: { type: 'string', required: true, max: 10, pattern: /^\d{4}-(H1|Y)$/, label: 'Kỳ báo cáo' },
      issues: { type: 'string', max: 4000, label: 'Khó khăn, vướng mắc' },
      proposals: { type: 'string', max: 4000, label: 'Đề xuất, kiến nghị' },
    });
    const p = svc.getProject(data.project_id);
    if (!p) throw badRequest('Dự án không tồn tại');
    db.run(`INSERT INTO ipm_period_notes (project_id, period_key, issues, proposals, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(project_id, period_key) DO UPDATE SET issues = excluded.issues, proposals = excluded.proposals, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    p.id, data.period_key, data.issues || null, data.proposals || null, req.user.id, now());
    audit.log(req, 'ipm.report.notes', 'ipm_project', p.id, `Cập nhật vướng mắc, kiến nghị kỳ ${data.period_key} (dự án ${p.code})`);
    res.json({ ok: true });
  }));

  // ================================================================== CẤU HÌNH
  r.get('/settings', (req, res) => {
    need(svc.canView(req.user), 'Bạn không có quyền xem cấu hình');
    const cfg = settings.get('ipm.report.monitor_columns', null) || {};
    res.json({
      catalogs: svc.cat.describe(), options: svc.cat.options(), options_basis: C.OPTIONS_BASIS,
      monitor: { all: C.MONITOR_COLUMNS, selected: svc.cat.monitorColumns().map((c) => c.key), labels: cfg.labels || {} },
      can_edit: svc.canSettings(req.user),
    });
  });
  r.put('/settings/catalogs/:key', ah(async (req, res) => {
    need(svc.canSettings(req.user), 'Bạn không có quyền sửa danh mục');
    const key = String(req.params.key);
    const def = C.CATALOGS[key];
    if (!def) throw notFound('Không có danh mục này');
    const items = Array.isArray((req.body || {}).items) ? req.body.items : null;
    if (!items || !items.length) throw badRequest('Danh mục phải có ít nhất một mục');
    if (items.length > 300) throw badRequest('Danh mục tối đa 300 mục');
    const seen = new Set();
    const clean = items.map((it, i) => {
      const code = String((it && it.code) || '').trim().slice(0, 30);
      const name = String((it && it.name) || '').trim().slice(0, 300);
      if (!code || !name) throw badRequest(`Dòng ${i + 1}: cần nhập đủ mã và tên`);
      if (seen.has(code.toLowerCase())) throw badRequest(`Mã “${code}” bị trùng`);
      seen.add(code.toLowerCase());
      const o = { code, name };
      const note = String((it && it.note) || '').trim().slice(0, 500);
      if (note) o.note = note;
      if (def.phased) {
        if (!C.PHASES[it.phase]) throw badRequest(`Dòng ${i + 1}: giai đoạn không hợp lệ`);
        o.phase = it.phase;
      }
      return o;
    });
    settings.set(`ipm.catalog.${key}`, clean, req.user.id);
    audit.log(req, 'ipm.settings.catalog', 'ipm', null, `Cập nhật danh mục “${def.label}” (${clean.length} mục)`);
    res.json({ ok: true, items: clean });
  }));
  r.delete('/settings/catalogs/:key', ah(async (req, res) => {
    need(svc.canSettings(req.user), 'Bạn không có quyền sửa danh mục');
    const def = C.CATALOGS[String(req.params.key)];
    if (!def) throw notFound('Không có danh mục này');
    settings.set(`ipm.catalog.${req.params.key}`, null, req.user.id);
    audit.log(req, 'ipm.settings.catalog_reset', 'ipm', null, `Khôi phục mặc định danh mục “${def.label}”`);
    res.json({ ok: true });
  }));
  r.put('/settings/options', ah(async (req, res) => {
    need(svc.canSettings(req.user), 'Bạn không có quyền sửa tham số');
    const b = req.body || {};
    const cur = svc.cat.options();
    const out = { ...cur };
    if (b.guarantee_remind_days !== undefined) {
      const arr = (Array.isArray(b.guarantee_remind_days) ? b.guarantee_remind_days : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 365);
      if (!arr.length || arr.length > 5) throw badRequest('Số ngày nhắc bảo lãnh: từ 1 đến 5 mốc, mỗi mốc 1–365 ngày');
      out.guarantee_remind_days = [...new Set(arr)].sort((a, b2) => b2 - a);
    }
    if (b.disburse_targets !== undefined) {
      const arr = Array.isArray(b.disburse_targets) ? b.disburse_targets.map(Number) : [];
      if (arr.length !== 12 || arr.some((n) => !Number.isFinite(n) || n < 0 || n > 100)) throw badRequest('Chỉ tiêu giải ngân: đủ 12 tháng, mỗi tháng 0–100%');
      for (let i = 1; i < 12; i++) if (arr[i] < arr[i - 1]) throw badRequest(`Chỉ tiêu lũy kế tháng ${i + 1} không được thấp hơn tháng ${i}`);
      out.disburse_targets = arr;
    }
    if (b.disburse_tolerance !== undefined) {
      const n = Number(b.disburse_tolerance);
      if (!Number.isFinite(n) || n < 0 || n > 50) throw badRequest('Biên độ cảnh báo: 0–50 điểm %');
      out.disburse_tolerance = n;
    }
    if (b.milestone_remind_days !== undefined) {
      const n = Number(b.milestone_remind_days);
      if (!Number.isInteger(n) || n < 0 || n > 60) throw badRequest('Số ngày nhắc mốc tiến độ: 0–60');
      out.milestone_remind_days = n;
    }
    settings.set('ipm.options', out, req.user.id);
    audit.log(req, 'ipm.settings.options', 'ipm', null, 'Cập nhật tham số module Dự án đầu tư', out);
    res.json({ ok: true, options: out });
  }));
  r.put('/settings/monitor-columns', ah(async (req, res) => {
    need(svc.canSettings(req.user), 'Bạn không có quyền sửa mẫu báo cáo');
    const b = req.body || {};
    const valid = new Set(C.MONITOR_COLUMNS.map((c) => c.key));
    const keys = (Array.isArray(b.keys) ? b.keys : []).map(String).filter((k) => valid.has(k));
    if (!keys.length) throw badRequest('Chọn ít nhất một cột');
    const labels = {};
    for (const [k, v] of Object.entries(b.labels || {})) if (valid.has(k) && String(v || '').trim()) labels[k] = String(v).trim().slice(0, 200);
    settings.set('ipm.report.monitor_columns', { keys: [...new Set(keys)], labels }, req.user.id);
    audit.log(req, 'ipm.settings.monitor', 'ipm', null, `Cập nhật mẫu báo cáo giám sát, đánh giá đầu tư (${keys.length} cột)`);
    res.json({ ok: true });
  }));
}

module.exports = { reportRoutes };
