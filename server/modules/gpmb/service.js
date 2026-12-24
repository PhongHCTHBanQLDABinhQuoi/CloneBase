'use strict';
/**
 * Dịch vụ module BỒI THƯỜNG – GPMB: phạm vi theo Tổ phụ trách, quyền xem thông tin cá nhân người dân (CCCD, điện thoại,
 * địa chỉ thường trú) và số tiền, tiến trình theo bước, thống kê tiến độ theo dự án.
 *
 * Mọi quyền của module kiểm trực tiếp user.perms.has(...) — đây là thông tin người dân, quản trị hệ thống ('*')
 * không tự xem được. Thông tin người dân không đưa vào tìm kiếm toàn cục, thông báo, nhật ký, sự kiện.
 */
const C = require('./catalogs');
const { today } = require('../../core/http');

function makeService(ctx) {
  const { db, rbac, settings } = ctx;
  const cat = C.makeCatalogs(settings);
  const P = C.PERM;
  const has = (u, p) => !!u && !!u.perms && u.perms.has(p);

  // ------------------------------------------------------------------ Tổ phụ trách
  function teamIds() {
    const o = cat.options();
    if (Array.isArray(o.team_dept_ids) && o.team_dept_ids.length) return o.team_dept_ids.map(Number).filter(Boolean);
    return db.all("SELECT id FROM departments WHERE deleted_at IS NULL AND code IN ('TOBT1','TOBT2','TOBT3','TOBT4') ORDER BY sort_order, id").map((r) => r.id);
  }
  const teams = () => {
    const ids = teamIds();
    if (!ids.length) return [];
    return db.all(`SELECT id, code, name FROM departments WHERE deleted_at IS NULL AND id IN (${ids.map(() => '?').join(',')}) ORDER BY sort_order, id`, ...ids);
  };
  /** Tổ bồi thường mà người dùng là thành viên (kể cả Tổ con), rỗng nếu không thuộc Tổ nào. */
  function userTeams(u) {
    if (!u || !u.department_id) return [];
    const ids = new Set(teamIds());
    return [...rbac.withDescendants([u.department_id])].filter((d) => ids.has(d));
  }
  /** Hồ sơ trong phạm vi được cập nhật: không giới hạn Tổ, hoặc hồ sơ thuộc Tổ mình/Tổ mình quản lý, mình phụ trách hoặc tạo. */
  function inScope(u, c) {
    if (!u || !c) return false;
    if (!cat.options().restrict_team) return true;
    const mine = userTeams(u);
    if (!mine.length) return true;
    if (c.officer_id === u.id || c.created_by === u.id) return true;
    const allowed = new Set([...mine, ...(u.managedDeptIds || [])]);
    return !c.team_dept_id || allowed.has(c.team_dept_id);
  }

  // ------------------------------------------------------------------ Quyền
  const canView = (u) => has(u, P.view) || has(u, P.manage) || has(u, P.finance);
  const canManageAny = (u) => has(u, P.manage);
  const canEdit = (u, c) => has(u, P.manage) && inScope(u, c);
  /** CCCD, điện thoại, địa chỉ thường trú: chỉ cán bộ bồi thường (gpmb.manage) trong phạm vi Tổ. */
  const canPII = (u, c) => canEdit(u, c);
  /**
   * canPII viết thành biểu thức SQL trên gpmb_cases (bí danh alias) + tham số — ghép vào vế tìm theo họ tên, tên đường,
   * số nhà của danh sách, để ô tìm không dò ra trường đã che ở hồ sơ ngoài phạm vi Tổ.
   * null = không được xem PII của hồ sơ nào (thiếu gpmb.manage). PHẢI khớp inScope (và Access::pii_scope_sql bản Rust).
   */
  function piiScopeSql(u, alias = 'c') {
    if (!has(u, P.manage)) return null;
    const mine = userTeams(u);
    if (!cat.options().restrict_team || !mine.length) return { where: '1 = 1', params: [] };
    const teamSet = [...new Set([...mine, ...(u.managedDeptIds || [])])];
    return {
      where: `(${alias}.officer_id = ? OR ${alias}.created_by = ? OR ${alias}.team_dept_id IS NULL OR ${alias}.team_dept_id = 0 OR ${alias}.team_dept_id IN (${teamSet.map(() => '?').join(',')}))`,
      params: [u.id, u.id, ...teamSet],
    };
  }
  /**
   * Hàng gpmb_cases theo quyền người xem (khớp case_for_viewer bản Rust). Đủ quyền → sao nguyên hàng.
   * Thiếu pii → chỉ giữ giá trị các cột trong DANH SÁCH CHO PHÉP, cột khác (số nhà, tên đường, mọi ô ghi chú tự do,
   * cột thêm sau này) thành null — giữ khoá để giao diện không vỡ. Thiếu money → cột tiền + plan_note thành null.
   */
  function caseForViewer(c, pii, money) {
    const out = {};
    for (const k of Object.keys(c)) out[k] = (pii || C.CASE_OPEN_COLS.includes(k) || C.CASE_MONEY_COLS.includes(k)) ? c[k] : null;
    if (!money) for (const k of C.CASE_MONEY_COLS) out[k] = null;
    return out;
  }
  /** Một chủ sử dụng theo quyền (khớp owner_for_viewer bản Rust): thiếu pii → nhãn thứ tự + cờ có/không, không tên. */
  const ownerForViewer = (o, idx, pii) => ({
    id: o.id, full_name: pii ? o.full_name : `Chủ sử dụng ${idx + 1}`, role: o.role, role_name: cat.nameOf('owner_roles', o.role),
    ...(pii ? { id_number: o.id_number, phone: o.phone, address: o.address } : { has_id_number: !!o.id_number, has_phone: !!o.phone }),
  });
  /** Giá trị phương án, chi trả của từng hồ sơ: người có quyền tài chính hoặc cán bộ phụ trách trong phạm vi. */
  const canMoney = (u, c) => has(u, P.finance) || canEdit(u, c);
  const canPay = (u, c) => has(u, P.finance) || canEdit(u, c);
  /** Số tiền trong báo cáo tổng hợp: chỉ người có quyền tài chính. */
  const reportMoney = (u) => has(u, P.finance);
  const canSettings = (u) => !!u && (has(u, P.manage) || rbac.isAdmin(u));
  const permsOf = (u) => ({ view: canView(u), manage: canManageAny(u), finance: has(u, P.finance), settings: canSettings(u), teams: userTeams(u), restricted: !!(cat.options().restrict_team && userTeams(u).length) });

  // ------------------------------------------------------------------ Tiến trình
  const steps = () => cat.get('steps');
  const getCase = (id) => db.get('SELECT * FROM gpmb_cases WHERE id = ? AND deleted_at IS NULL', id);
  function stepMap(caseIds) {
    const m = new Map();
    if (!caseIds.length) return m;
    for (let i = 0; i < caseIds.length; i += 500) {
      const part = caseIds.slice(i, i + 500);
      for (const r of db.all(`SELECT case_id, step_key, done_date FROM gpmb_case_steps WHERE done_date IS NOT NULL AND case_id IN (${part.map(() => '?').join(',')})`, ...part)) {
        if (!m.has(r.case_id)) m.set(r.case_id, {});
        m.get(r.case_id)[r.step_key] = r.done_date;
      }
    }
    return m;
  }
  /** Bước đã hoàn thành gần nhất (theo thứ tự danh mục), bước kế tiếp, các mốc báo cáo. */
  function progressOf(c, done, list = steps(), paid = 0) {
    let lastIdx = -1;
    list.forEach((s, i) => { if (done[s.code]) lastIdx = i; });
    const milestones = {};
    for (const s of list) if (s.milestone && done[s.code]) milestones[s.milestone] = done[s.code];
    if (c.plan_decision_no || c.plan_decision_date) milestones.phe_duyet = milestones.phe_duyet || c.plan_decision_date || true;
    if (paid > 0) milestones.chi_tra = milestones.chi_tra || true;
    if (c.handover_date) milestones.ban_giao = milestones.ban_giao || c.handover_date;
    const doneCount = list.filter((s) => done[s.code]).length;
    return {
      last_step: lastIdx >= 0 ? { code: list[lastIdx].code, no: list[lastIdx].no, name: list[lastIdx].name, date: done[list[lastIdx].code] } : null,
      next_step: lastIdx + 1 < list.length ? { code: list[lastIdx + 1].code, no: list[lastIdx + 1].no, name: list[lastIdx + 1].name } : null,
      milestones, done_count: doneCount, step_count: list.length, pct: list.length ? Math.round((doneCount / list.length) * 100) : 0,
    };
  }
  const paidMap = (caseIds) => {
    const m = new Map();
    if (!caseIds.length) return m;
    for (let i = 0; i < caseIds.length; i += 500) {
      const part = caseIds.slice(i, i + 500);
      for (const r of db.all(`SELECT case_id, SUM(amount) a, COUNT(*) n FROM gpmb_payments WHERE deleted_at IS NULL AND case_id IN (${part.map(() => '?').join(',')}) GROUP BY case_id`, ...part)) m.set(r.case_id, { amount: r.a || 0, count: r.n });
    }
    return m;
  };
  const planTotal = (c) => (c.comp_land || 0) + (c.comp_assets || 0) + (c.comp_support || 0) + (c.comp_bonus || 0);
  /** Quá hạn chi trả: đã phê duyệt phương án, chưa chi trả lần nào, quá số ngày cấu hình. */
  function paymentOverdue(c, paid) {
    if (!c.plan_decision_date || paid > 0 || c.status === 'stopped') return false;
    const days = Number(cat.options().payment_days) || 0;
    if (!days) return false;
    const d = new Date(`${c.plan_decision_date}T00:00:00`); d.setDate(d.getDate() + days);
    return today(d) < today();
  }
  const ownersOf = (caseIds) => {
    const m = new Map();
    if (!caseIds.length) return m;
    for (let i = 0; i < caseIds.length; i += 500) {
      const part = caseIds.slice(i, i + 500);
      for (const r of db.all(`SELECT * FROM gpmb_owners WHERE case_id IN (${part.map(() => '?').join(',')}) ORDER BY sort_order, id`, ...part)) {
        if (!m.has(r.case_id)) m.set(r.case_id, []);
        m.get(r.case_id).push(r);
      }
    }
    return m;
  };
  const addressOf = (c) => [c.house_no, c.street, cat.nameOf('quarters', c.quarter), c.ward ? `phường ${cat.nameOf('wards', c.ward)}` : ''].filter(Boolean).join(', ');

  // ------------------------------------------------------------------ Thống kê theo dự án (không chứa thông tin người dân)
  function stats(where = '1=1', params = []) {
    const rows = db.all(`SELECT * FROM gpmb_cases c WHERE c.deleted_at IS NULL AND ${where}`, ...params);
    const sm = stepMap(rows.map((c) => c.id));
    const pm = paidMap(rows.map((c) => c.id));
    const list = steps();
    const out = { total: 0, counted: 0, listed: 0, approved: 0, paid: 0, handed: 0, blocked: 0, area_total: 0, area_handed: 0, plan_total: 0, paid_amount: 0, recovered_decision: 0, overdue_payment: 0, by_issue: {} };
    for (const c of rows) {
      const pr = progressOf(c, sm.get(c.id) || {}, list, (pm.get(c.id) || {}).amount || 0);
      const m = pr.milestones;
      out.total++;
      if (m.kiem_dem) out.counted++;
      if (m.niem_yet) out.listed++;
      if (m.phe_duyet) out.approved++;
      if (m.chi_tra) out.paid++;
      if (m.thu_hoi) out.recovered_decision++;
      if (m.ban_giao) out.handed++;
      if (c.status === 'blocked') { out.blocked++; const k = c.issue_type || 'KHAC'; out.by_issue[k] = (out.by_issue[k] || 0) + 1; }
      out.area_total += Number(c.recover_area) || 0;
      if (m.ban_giao) out.area_handed += Number(c.handover_area) || (c.handover_date ? Number(c.recover_area) || 0 : 0);
      out.plan_total += planTotal(c);
      out.paid_amount += (pm.get(c.id) || {}).amount || 0;
      if (paymentOverdue(c, (pm.get(c.id) || {}).amount || 0)) out.overdue_payment++;
    }
    out.area_total = Math.round(out.area_total * 10) / 10;
    out.area_handed = Math.round(out.area_handed * 10) / 10;
    return out;
  }

  // ------------------------------------------------------------------ Dịch vụ cho module khác (ctx.gpmbService) — chỉ số liệu tổng hợp
  const publicService = {
    /** Thống kê tiến độ GPMB của một dự án — không kèm thông tin người dân, không kèm số tiền. */
    projectStats(projectId) {
      const s = stats('c.project_id = ?', [projectId]);
      return { total: s.total, counted: s.counted, listed: s.listed, approved: s.approved, paid: s.paid, handed: s.handed, blocked: s.blocked, area_total: s.area_total, area_handed: s.area_handed };
    },
    countByProject: (projectId) => db.value('SELECT COUNT(*) FROM gpmb_cases WHERE project_id = ? AND deleted_at IS NULL', projectId) || 0,
    /** Mã hồ sơ (không kèm tên chủ sử dụng). */
    caseCode: (id) => { const c = db.get('SELECT code FROM gpmb_cases WHERE id = ?', id); return c ? c.code : null; },
    canView,
  };

  return {
    cat, P, has, teamIds, teams, userTeams, inScope, canView, canManageAny, canEdit, canPII, canMoney, canPay, reportMoney, canSettings, permsOf,
    piiScopeSql, caseForViewer, ownerForViewer,
    steps, getCase, stepMap, progressOf, paidMap, planTotal, paymentOverdue, ownersOf, addressOf, stats, publicService,
  };
}

module.exports = { makeService };
