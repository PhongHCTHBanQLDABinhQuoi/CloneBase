'use strict';
/**
 * Dịch vụ module DỰ ÁN ĐẦU TƯ: kiểm quyền, tính toán số liệu (tổng mức hiện hành, giá trị hợp đồng sau phụ lục,
 * tạm ứng, thanh toán, thu hồi tạm ứng, giá trị còn lại, kế hoạch vốn, giải ngân theo tháng, cảnh báo chậm giải ngân).
 *
 * Phân quyền số liệu:
 *  - ipm.view (rbac.can): danh mục dự án, hồ sơ pháp lý, tiến độ — KHÔNG kèm số tiền.
 *  - Giá trị dự án, gói thầu, hợp đồng (tổng mức, giá gói thầu, giá trúng thầu, giá trị hợp đồng): người được cấp trực tiếp
 *    ipm.manage hoặc ipm.finance (user.perms.has — quản trị hệ thống '*' không tự xem được).
 *  - Số liệu tài chính (kế hoạch vốn, giải ngân, tạm ứng, thanh toán, bảo lãnh): chỉ người được cấp trực tiếp ipm.finance.
 */
const C = require('./catalogs');
const { today } = require('../../core/http');

function makeService(ctx) {
  const { db, rbac, settings } = ctx;
  const cat = C.makeCatalogs(settings);
  const P = C.PERM;

  // ------------------------------------------------------------------ Quyền
  const canView = (u) => !!u && (rbac.can(u, P.view) || rbac.can(u, P.manage) || u.perms.has(P.finance));
  const canManage = (u) => !!u && rbac.can(u, P.manage);
  const canFinance = (u) => !!u && u.perms.has(P.finance);
  const canValues = (u) => !!u && (u.perms.has(P.manage) || u.perms.has(P.finance));
  /** Gói thầu, hợp đồng, nhà thầu: Phòng QLCTXD (manage) chủ trì, Phòng KH-TC (finance) phối hợp. */
  const canProcure = (u) => !!u && (rbac.can(u, P.manage) || u.perms.has(P.finance));
  const canSettings = (u) => canProcure(u);
  /**
   * Tầng per-object (tệp đính kèm, bình luận của thực thể ipm_*): quyền phải được cấp TRỰC TIẾP — quản trị '*' KHÔNG vượt.
   * Khớp `can_view_exact` / `can_manage` của bản Rust (platform-web/src/ipm.rs). Xem giá trị: dùng canValues (đã là cấp trực tiếp).
   */
  const hasPerm = (u, p) => !!u && !!u.perms && u.perms.has(p);
  const canViewExact = (u) => hasPerm(u, P.view) || hasPerm(u, P.manage) || hasPerm(u, P.finance);
  const canManageExact = (u) => hasPerm(u, P.manage);
  const permsOf = (u) => ({ view: canView(u), manage: canManage(u), finance: canFinance(u), values: canValues(u), procure: canProcure(u), settings: canSettings(u) });

  // ------------------------------------------------------------------ Tiện ích
  const nameOfUser = (uid) => (uid ? (db.get('SELECT full_name FROM users WHERE id = ?', uid) || {}).full_name || '' : '');
  const deptName = (id) => (id ? (db.get('SELECT name FROM departments WHERE id = ?', id) || {}).name || '' : '');
  const parseList = (s) => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const sum = (arr, f) => arr.reduce((t, x) => t + (Number(typeof f === 'function' ? f(x) : x[f]) || 0), 0);
  const yearOf = (d) => (d ? Number(String(d).slice(0, 4)) : null);
  const MONEY_KEYS = new Set(['total', 'price', 'award_price', 'value', 'value_change', 'settlement_value', 'current_value', ...C.COST_FIELDS.map(([k]) => k)]);
  /** Bỏ các trường tiền khỏi đối tượng khi người dùng không có quyền xem giá trị. */
  function stripValues(obj, user) {
    if (!obj || canValues(user)) return obj;
    const o = { ...obj };
    for (const k of Object.keys(o)) if (MONEY_KEYS.has(k)) o[k] = null;
    o.values_hidden = true;
    return o;
  }

  // ------------------------------------------------------------------ Dự án
  const getProject = (id) => db.get('SELECT * FROM ipm_projects WHERE id = ? AND deleted_at IS NULL', id);
  const decisionsOf = (pid) => db.all(`SELECT * FROM ipm_decisions WHERE project_id = ? AND deleted_at IS NULL
                                       ORDER BY COALESCE(date, '9999'), id`, pid);
  /** Quyết định phê duyệt/điều chỉnh mới nhất (tổng mức hiện hành), quyết định chủ trương mới nhất. */
  function currentDecisions(list) {
    const appr = list.filter((d) => d.kind === 'approve' || d.kind === 'adjust');
    const pol = list.filter((d) => d.kind === 'policy');
    return { current: appr[appr.length - 1] || null, approve: appr.find((d) => d.kind === 'approve') || appr[0] || null, policy: pol[pol.length - 1] || null, adjustCount: appr.filter((d) => d.kind === 'adjust').length };
  }
  function decisionsMap(pids) {
    const m = new Map();
    if (!pids.length) return m;
    const rows = db.all(`SELECT * FROM ipm_decisions WHERE deleted_at IS NULL AND project_id IN (${pids.map(() => '?').join(',')})
                         ORDER BY COALESCE(date, '9999'), id`, ...pids);
    for (const r of rows) { if (!m.has(r.project_id)) m.set(r.project_id, []); m.get(r.project_id).push(r); }
    return m;
  }
  /** Đối tượng dự án trả về giao diện (tên danh mục, quyết định hiện hành, số tiền theo quyền). */
  function decorateProject(p, user, decs) {
    const d = currentDecisions(decs || decisionsOf(p.id));
    const cur = d.current;
    const out = {
      ...p, funding_sources: parseList(p.funding_sources),
      group_name: cat.nameOf('groups', p.group_code), work_type_name: cat.nameOf('work_types', p.work_type),
      work_level_name: cat.nameOf('work_levels', p.work_level), decision_level_name: cat.nameOf('decision_levels', p.decision_level),
      phase_name: C.PHASES[p.phase] || p.phase, status_name: C.STATUSES[p.status] || p.status,
      officer_name: nameOfUser(p.officer_id), department_name: deptName(p.department_id),
      decision_no: cur ? cur.number : null, decision_date: cur ? cur.date : null, adjust_count: d.adjustCount,
      policy_no: d.policy ? d.policy.number : null, policy_date: d.policy ? d.policy.date : null,
      total: cur ? cur.total : (d.policy ? d.policy.total : null),
      costs: cur ? Object.fromEntries(C.COST_FIELDS.map(([k]) => [k, cur[k]])) : null,
    };
    out.sources_text = out.funding_sources.map((c) => cat.nameOf('funding_sources', c)).join('; ');
    if (!canValues(user)) { out.total = null; out.costs = null; out.values_hidden = true; }
    return out;
  }

  // ------------------------------------------------------------------ Hợp đồng
  const getContract = (id) => db.get('SELECT * FROM ipm_contracts WHERE id = ? AND deleted_at IS NULL', id);
  /** Số liệu tài chính của một/nhiều hợp đồng: giá trị sau phụ lục, tạm ứng, thanh toán, thu hồi, còn lại. */
  function contractFigures(ids) {
    const m = new Map();
    if (!ids.length) return m;
    const ph = ids.map(() => '?').join(',');
    const am = db.all(`SELECT contract_id, SUM(COALESCE(value_change,0)) v, MAX(new_end_date) e FROM ipm_contract_amendments WHERE deleted_at IS NULL AND contract_id IN (${ph}) GROUP BY contract_id`, ...ids);
    const ds = db.all(`SELECT contract_id, kind, SUM(amount) a, SUM(COALESCE(advance_recovered,0)) r FROM ipm_disbursements WHERE deleted_at IS NULL AND contract_id IN (${ph}) GROUP BY contract_id, kind`, ...ids);
    const base = db.all(`SELECT id, value FROM ipm_contracts WHERE id IN (${ph})`, ...ids);
    for (const c of base) {
      const a = am.find((x) => x.contract_id === c.id);
      const rows = ds.filter((x) => x.contract_id === c.id);
      const advance = sum(rows.filter((x) => x.kind === 'advance'), 'a');
      const payment = sum(rows.filter((x) => x.kind === 'payment'), 'a');
      const other = sum(rows.filter((x) => x.kind === 'other'), 'a');
      const recovered = sum(rows, 'r');
      const current = (c.value || 0) + (a ? a.v || 0 : 0);
      const disbursed = advance + payment + other;
      m.set(c.id, {
        current_value: current, amend_change: a ? a.v || 0 : 0, amended_end: a ? a.e : null,
        advance, payment, other, recovered, advance_outstanding: advance - recovered, disbursed, remaining: current - disbursed,
        paid_pct: current ? Math.round((disbursed / current) * 1000) / 10 : 0,
      });
    }
    return m;
  }
  function decorateContract(c, user, fig) {
    const out = {
      ...c, contract_type_name: cat.nameOf('contract_types', c.contract_type), status_name: C.CONTRACT_STATUS[c.status] || c.status,
      warranty_active: !!(c.acceptance_date && c.warranty_end && c.warranty_end >= today()),
    };
    const p = c.project_id ? db.get('SELECT code, name FROM ipm_projects WHERE id = ?', c.project_id) : null;
    out.project_code = p ? p.code : null; out.project_name = p ? p.name : null;
    const k = c.contractor_id ? db.get('SELECT name FROM ipm_contractors WHERE id = ?', c.contractor_id) : null;
    out.contractor_name = k ? k.name : null;
    const g = c.package_id ? db.get('SELECT name FROM ipm_packages WHERE id = ?', c.package_id) : null;
    out.package_name = g ? g.name : null;
    if (fig) {
      if (canValues(user)) out.current_value = fig.current_value;
      if (canFinance(user)) Object.assign(out, { advance: fig.advance, payment: fig.payment, other: fig.other, recovered: fig.recovered, advance_outstanding: fig.advance_outstanding, disbursed: fig.disbursed, remaining: fig.remaining, paid_pct: fig.paid_pct });
      out.amended_end = fig.amended_end;
    }
    return stripValues(out, user);
  }

  // ------------------------------------------------------------------ Kế hoạch vốn, giải ngân
  /** Kế hoạch vốn năm theo dự án và nguồn: { 'pid|src': { initial, adjust, supplement, total } }. */
  function plansOf(year, { projectId, source } = {}) {
    const where = ['deleted_at IS NULL', 'year = ?']; const params = [year];
    if (projectId) { where.push('project_id = ?'); params.push(projectId); }
    if (source) { where.push('funding_source = ?'); params.push(source); }
    return db.all(`SELECT project_id, funding_source, kind, SUM(amount) a FROM ipm_capital_plans WHERE ${where.join(' AND ')} GROUP BY project_id, funding_source, kind`, ...params);
  }
  function disbOf(year, { projectId, source, upTo, from } = {}) {
    const where = ['deleted_at IS NULL', 'plan_year = ?']; const params = [year];
    if (projectId) { where.push('project_id = ?'); params.push(projectId); }
    if (source) { where.push('funding_source = ?'); params.push(source); }
    if (upTo) { where.push('pay_date <= ?'); params.push(upTo); }
    if (from) { where.push('pay_date >= ?'); params.push(from); }
    return db.all(`SELECT project_id, funding_source, SUM(amount) a FROM ipm_disbursements WHERE ${where.join(' AND ')} GROUP BY project_id, funding_source`, ...params);
  }
  /** Chỉ tiêu giải ngân lũy kế (%) đến tháng m (1..12). */
  const targetAt = (m) => { const o = cat.options(); return Number(o.disburse_targets[Math.max(0, Math.min(11, m - 1))]) || 0; };
  /** Tháng dùng để so chỉ tiêu: năm hiện tại → tháng hiện tại; năm đã qua → 12; năm sau → 0. */
  function refMonth(year) {
    const t = today(); const y = Number(t.slice(0, 4));
    if (year < y) return 12;
    if (year > y) return 0;
    return Number(t.slice(5, 7));
  }
  /** Cảnh báo chậm giải ngân: tỷ lệ lũy kế thấp hơn chỉ tiêu tháng tham chiếu quá biên độ. */
  function lateFlag(year, plan, disbursed) {
    const m = refMonth(year);
    if (!plan || !m) return { late: false, target: 0, rate: plan ? Math.round((disbursed / plan) * 1000) / 10 : 0 };
    const rate = Math.round((disbursed / plan) * 1000) / 10;
    const target = targetAt(m);
    return { late: rate + Number(cat.options().disburse_tolerance || 0) < target, target, rate, month: m };
  }
  /** Tổng hợp kế hoạch vốn và giải ngân năm theo dự án × nguồn. */
  function capitalSummary(year, { projectId, source, upTo } = {}) {
    const plans = plansOf(year, { projectId, source });
    const disb = disbOf(year, { projectId, source, upTo });
    const keys = new Map();
    const key = (p, s) => `${p}|${s || ''}`;
    for (const r of plans) {
      const k = key(r.project_id, r.funding_source);
      if (!keys.has(k)) keys.set(k, { project_id: r.project_id, funding_source: r.funding_source || null, initial: 0, adjust: 0, supplement: 0, plan: 0, disbursed: 0 });
      const o = keys.get(k); o[r.kind] = (o[r.kind] || 0) + (r.a || 0); o.plan += r.a || 0;
    }
    for (const r of disb) {
      const k = key(r.project_id, r.funding_source);
      if (!keys.has(k)) keys.set(k, { project_id: r.project_id, funding_source: r.funding_source || null, initial: 0, adjust: 0, supplement: 0, plan: 0, disbursed: 0 });
      keys.get(k).disbursed += r.a || 0;
    }
    const rows = [...keys.values()];
    const pmap = new Map();
    for (const r of rows) {
      if (!pmap.has(r.project_id)) pmap.set(r.project_id, db.get('SELECT id, code, name, status FROM ipm_projects WHERE id = ?', r.project_id) || { id: r.project_id, code: '', name: '(đã xóa)' });
      const p = pmap.get(r.project_id);
      r.project_code = p.code; r.project_name = p.name;
      r.source_name = r.funding_source ? cat.nameOf('funding_sources', r.funding_source) : 'Chưa xác định nguồn';
      Object.assign(r, lateFlag(year, r.plan, r.disbursed));
    }
    rows.sort((a, b) => String(a.project_code).localeCompare(String(b.project_code)) || String(a.source_name).localeCompare(String(b.source_name)));
    return rows;
  }
  /** Giải ngân theo tháng (12 tháng) so với kế hoạch: { plan, months:[{ m, amount, cum, rate, target }] }. */
  function monthly(year, { projectId, source } = {}) {
    const plan = sum(plansOf(year, { projectId, source }), 'a');
    const where = ['deleted_at IS NULL', 'plan_year = ?']; const params = [year];
    if (projectId) { where.push('project_id = ?'); params.push(projectId); }
    if (source) { where.push('funding_source = ?'); params.push(source); }
    const rows = db.all(`SELECT pay_date, amount FROM ipm_disbursements WHERE ${where.join(' AND ')}`, ...params);
    const months = [];
    let cum = 0;
    for (let m = 1; m <= 12; m++) {
      // Giải ngân của KH năm Y thực hiện sau 31/12/Y (nếu được kéo dài) cộng vào tháng 12
      const amount = sum(rows.filter((r) => { const y = yearOf(r.pay_date); const mm = Number(String(r.pay_date).slice(5, 7)); return (y === year && mm === m) || (m === 12 && y > year) || (m === 1 && y < year); }), 'amount');
      cum += amount;
      months.push({ m, amount, cum, rate: plan ? Math.round((cum / plan) * 1000) / 10 : 0, target: targetAt(m) });
    }
    const ref = refMonth(year);
    const flag = lateFlag(year, plan, ref ? months[ref - 1].cum : 0);
    return { year, plan, disbursed: cum, rate: plan ? Math.round((cum / plan) * 1000) / 10 : 0, months, ref_month: ref, late: flag.late, target: flag.target };
  }
  /** Lũy kế vốn đã bố trí trước năm (từ các năm trước) và lũy kế giải ngân từ khởi công đến ngày. */
  const capitalPrior = (pid, year) => db.value('SELECT COALESCE(SUM(amount),0) FROM ipm_capital_plans WHERE deleted_at IS NULL AND project_id = ? AND year < ?', pid, year) || 0;
  const disbCumulative = (pid, upTo) => db.value('SELECT COALESCE(SUM(amount),0) FROM ipm_disbursements WHERE deleted_at IS NULL AND project_id = ? AND pay_date <= ?', pid, upTo) || 0;

  // ------------------------------------------------------------------ Dịch vụ cho module khác (ctx.ipmService)
  const publicService = {
    /** Danh sách dự án (không kèm số liệu tài chính): [{ id, code, name, phase, status, location }]. */
    list({ q, status, includeClosed = true } = {}) {
      const where = ['deleted_at IS NULL']; const params = [];
      if (status) { where.push('status = ?'); params.push(status); }
      if (!includeClosed) where.push("status IN ('active','paused')");
      if (q) { where.push('(code LIKE ? OR name LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
      return db.all(`SELECT id, code, name, phase, status, location FROM ipm_projects WHERE ${where.join(' AND ')} ORDER BY code`, ...params)
        .map((p) => ({ ...p, label: `${p.code}: ${p.name}`, phase_name: C.PHASES[p.phase] || p.phase, status_name: C.STATUSES[p.status] || p.status }));
    },
    get(id) { const p = getProject(id); return p ? { id: p.id, code: p.code, name: p.name, phase: p.phase, status: p.status, location: p.location, officer_id: p.officer_id, department_id: p.department_id, label: `${p.code}: ${p.name}` } : null; },
    label(id) { const p = getProject(id); return p ? `${p.code}: ${p.name}` : ''; },
    exists: (id) => !!getProject(id),
    canView,
  };

  return {
    cat, P, canView, canManage, canFinance, canValues, canProcure, canSettings, canViewExact, canManageExact, permsOf,
    nameOfUser, deptName, parseList, sum, yearOf, stripValues,
    getProject, decisionsOf, currentDecisions, decisionsMap, decorateProject,
    getContract, contractFigures, decorateContract,
    plansOf, disbOf, targetAt, refMonth, lateFlag, capitalSummary, monthly, capitalPrior, disbCumulative,
    publicService,
  };
}

module.exports = { makeService };
