'use strict';
/**
 * Dịch vụ module ĐÁNH GIÁ, XẾP LOẠI (KPI): truy cập dữ liệu, phân quyền theo bước quy trình (Quy chế Điều 10),
 * tính điểm (gọi scoring.js), gợi ý từ module khác (gọi phòng thủ), sổ vi phạm, tổng hợp quý, đồng nghiệp, nhắc việc.
 */
const C = require('./criteria');
const S = require('./scoring');
const { now, today, badRequest, forbidden, notFound } = require('../../core/http');

const PERM = { manage: 'kpi.manage', approve: 'kpi.approve', viewAll: 'kpi.view_all', record: 'kpi.violations.record' };
const STATUS = {
  draft: 'Chưa nộp — cá nhân tự đánh giá',
  submitted: 'Chờ trưởng phòng nhận xét',
  dept_reviewed: 'Chờ Phòng HCTH rà soát, tổng hợp',
  hr_reviewed: 'Chờ Giám đốc phê duyệt',
  approved: 'Đã phê duyệt, công bố',
};
const STEPS = ['draft', 'submitted', 'dept_reviewed', 'hr_reviewed', 'approved'];
const COLS = { self: 'self_scores', dept: 'dept_scores', hr: 'hr_scores', final: 'final_scores' };

const J = (s, def = null) => { if (s === null || s === undefined || s === '') return def; try { return JSON.parse(s); } catch { return def; } };
const fmtDate = (s) => (s ? `${String(s).slice(8, 10)}/${String(s).slice(5, 7)}/${String(s).slice(0, 4)}` : '');
const num = (n) => S.fmtNum(n);

function makeService(ctx) {
  const { db, rbac, calendar, notify } = ctx;
  const T = () => now();
  const can = (u, p) => rbac.can(u, p);
  const isAdmin = (u) => rbac.isAdmin(u);
  const canSeeAll = (u) => can(u, PERM.viewAll) || can(u, PERM.manage) || can(u, PERM.approve) || isAdmin(u);

  // ============================================================ Người dùng
  const USER_SQL = `SELECT u.id, u.username, u.full_name, u.department_id, u.job_group, u.support_kind, u.title, u.status, u.is_manager,
      u.sort_order, d.name AS department_name, d.sort_order AS dept_sort, p.name AS position_name, p.level AS position_level
    FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id`;
  const userInfo = (id) => db.get(`${USER_SQL} WHERE u.id = ?`, id);
  const activeUsers = () => db.all(`${USER_SQL} WHERE u.deleted_at IS NULL AND u.status = 'active' AND lower(u.username) <> 'admin'
    ORDER BY COALESCE(d.sort_order, 99), COALESCE(p.level, 9), u.sort_order, u.full_name`);
  const nameOf = (id) => (id ? db.value('SELECT full_name FROM users WHERE id = ?', id) || '' : '');
  const directorId = () => rbac.directorId();
  /** Người nhận thông báo theo quyền, bỏ tài khoản quản trị kỹ thuật 'admin'. */
  const permUsers = (perm) => rbac.usersWithPerm(perm).filter((id) => db.value('SELECT lower(username) FROM users WHERE id = ?', id) !== 'admin');

  // ============================================================ Gọi module khác (phòng thủ)
  function call(modId, fn, ...args) {
    const m = (ctx.modules || []).find((x) => x.id === modId);
    if (!m || typeof m[fn] !== 'function') return { available: false, value: null };
    try { return { available: true, value: m[fn](ctx, ...args) }; } catch (e) {
      console.error(`[kpi] Lỗi gọi ${modId}.${fn}:`, e.message);
      return { available: true, value: null, error: e.message };
    }
  }
  const hasModule = (id) => !!(ctx.modules || []).find((x) => x.id === id);

  // ============================================================ Kỳ đánh giá
  const getPeriod = (id) => db.get('SELECT * FROM kpi_periods WHERE id = ? AND deleted_at IS NULL', id);
  const periodName = (kind, y, m, q) => (kind === 'month' ? `Tháng ${S.pad(m)}/${y}` : `Quý ${S.ROMAN[q]}/${y}`);
  function findPeriod(kind, year, month, quarter) {
    return kind === 'month'
      ? db.get(`SELECT * FROM kpi_periods WHERE kind = 'month' AND year = ? AND month = ? AND deleted_at IS NULL`, year, month)
      : db.get(`SELECT * FROM kpi_periods WHERE kind = 'quarter' AND year = ? AND quarter = ? AND deleted_at IS NULL`, year, quarter);
  }
  function monthPeriodOf(date) {
    const [y, m] = String(date).slice(0, 7).split('-').map(Number);
    return findPeriod('month', y, m);
  }

  // ============================================================ Phiếu đánh giá
  const getEval = (id) => db.get(`SELECT e.*, u.full_name, u.username, d.name AS department_name
    FROM kpi_evaluations e JOIN users u ON u.id = e.user_id LEFT JOIN departments d ON d.id = e.department_id
    WHERE e.id = ? AND e.deleted_at IS NULL`, id);
  const formOf = (ev) => C.getForm(ev.form_code, ev.criteria_version);
  function hist(evId, userId, action, text) {
    db.run('INSERT INTO kpi_eval_history (evaluation_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)', evId, userId, action, text, T());
  }

  function createEvaluation(period, u, actorId) {
    if (db.get('SELECT id FROM kpi_evaluations WHERE period_id = ? AND user_id = ? AND deleted_at IS NULL', period.id, u.id)) return null;
    const t = T();
    return db.insert('kpi_evaluations', {
      period_id: period.id, user_id: u.id, department_id: u.department_id || null, position_name: u.position_name || null, title: u.title || null,
      form_code: C.formCodeFor(u), criteria_version: period.criteria_version, is_director: directorId() === u.id ? 1 : 0,
      status: 'draft', created_by: actorId, created_at: t, updated_at: t,
    });
  }

  /** Người nhận xét bước 2 (trưởng/phó phòng; nếu phòng không có thì lãnh đạo Ban phụ trách). */
  function deptReviewerIds(ev) {
    if (ev.is_director) return [];
    const uid = ev.user_id;
    const dep = ev.department_id ? db.get('SELECT head_user_id, deputy_user_id, leader_user_id FROM departments WHERE id = ?', ev.department_id) : null;
    let ids = dep ? [dep.head_user_id, dep.deputy_user_id].filter((x) => x && x !== uid) : [];
    if (!ids.length && dep && dep.leader_user_id && dep.leader_user_id !== uid) ids = [dep.leader_user_id];
    if (!ids.length) { const h = rbac.deptHeadOf(uid); if (h && h !== uid) ids = [h]; }
    if (!ids.length) { const d = directorId(); if (d && d !== uid) ids = [d]; }
    return [...new Set(ids)];
  }
  const needsDeptStep = (ev) => !ev.is_director && deptReviewerIds(ev).length > 0;
  const canDeptReview = (user, ev) => user.id !== ev.user_id && !ev.is_director
    && (isAdmin(user) || deptReviewerIds(ev).includes(user.id) || rbac.manages(user, ev.user_id));
  const canHr = (user, ev) => user.id !== ev.user_id && can(user, PERM.manage);
  /** Bước 4: Giám đốc (kpi.approve). Phiếu của Giám đốc: Phòng HCTH ghi nhận kết quả do Chủ tịch UBND phường đánh giá. */
  const canApprove = (user, ev) => user.id !== ev.user_id && (ev.is_director ? can(user, PERM.manage) : can(user, PERM.approve));
  function canViewEval(user, ev) {
    if (!ev) return false;
    return ev.user_id === user.id || canSeeAll(user) || rbac.manages(user, ev.user_id) || deptReviewerIds(ev).includes(user.id);
  }

  function appealDeadline(approvedAt) { return approvedAt ? calendar.addWorkingDays(String(approvedAt).slice(0, 10), C.RULES.appealWorkingDays) : null; }

  function actionsFor(user, ev, period) {
    const open = period && period.status === 'open';
    const owner = user.id === ev.user_id;
    const dept = canDeptReview(user, ev); const hr = canHr(user, ev); const approver = canApprove(user, ev);
    const a = {
      editSelf: open && owner && ev.status === 'draft',
      editDept: open && dept && ev.status === 'submitted',
      editHr: open && hr && ev.status === 'dept_reviewed',
      editFinal: open && approver && ev.status === 'hr_reviewed',
    };
    a.submit = a.editSelf; a.forward = a.editDept || a.editHr; a.approve = a.editFinal;
    a.returnTargets = [];
    if (open && ((ev.status === 'submitted' && dept) || (ev.status === 'dept_reviewed' && hr) || (ev.status === 'hr_reviewed' && approver))) {
      const idx = STEPS.indexOf(ev.status);
      a.returnTargets = STEPS.slice(0, idx).filter((s) => s !== 'submitted' || needsDeptStep(ev)).reverse();
    }
    a.revoke = open && ev.status === 'approved' && approver;
    const deadline = ev.status === 'approved' ? appealDeadline(ev.approved_at) : null;
    a.appealDeadline = deadline;
    a.appeal = owner && ev.status === 'approved' && !!deadline && today() <= deadline
      && !db.get(`SELECT 1 FROM kpi_appeals WHERE target_type = 'evaluation' AND target_id = ? AND status = 'pending' AND deleted_at IS NULL`, ev.id);
    a.respondAppeal = approver || (hr && can(user, PERM.approve));
    a.attach = owner || dept || hr || approver || isAdmin(user);
    a.viewPeer = !owner && (dept || hr || approver || canSeeAll(user));
    a.remove = open && can(user, PERM.manage) && ev.status === 'draft';
    a.role = { owner, dept, hr, approver };
    return a;
  }

  // ============================================================ Sổ vi phạm
  function decorateViolation(v) {
    const item = C.CATALOG_MAP[v.code] || {};
    return { ...v, label: item.label || v.code, section: item.section || '', ref: item.ref || '' };
  }
  function violationsFor(uid, from, to) {
    return db.all(`SELECT v.*, r.full_name AS recorder_name FROM kpi_violations v LEFT JOIN users r ON r.id = v.created_by
                   WHERE v.deleted_at IS NULL AND v.user_id = ? AND v.date BETWEEN ? AND ? ORDER BY v.date, v.id`, uid, from, to).map(decorateViolation);
  }
  function criticismCount(uid, from, to) {
    return db.all(`SELECT times FROM kpi_violations WHERE deleted_at IS NULL AND excused = 0 AND criticism = 1 AND user_id = ? AND date BETWEEN ? AND ?`, uid, from, to)
      .reduce((a, r) => a + Math.max(1, Number(r.times) || 0), 0);
  }
  function canRecordFor(actor, targetId) {
    if (!actor || !targetId) return false;
    if (isAdmin(actor)) return true;
    if (actor.id === Number(targetId)) return false; // không tự ghi nhận vi phạm của chính mình
    if (!can(actor, PERM.record)) return false;
    return can(actor, PERM.manage) || rbac.manages(actor, targetId);
  }
  const canDecideViolation = (actor) => isAdmin(actor) || can(actor, PERM.manage) || can(actor, PERM.approve);
  function violationScopeWhere(user, alias = 'v') {
    if (canSeeAll(user)) return { where: '1=1', params: [] };
    const ids = user.managedDeptIds || [];
    if (ids.length) return { where: `(${alias}.user_id = ? OR ${alias}.department_id IN (${ids.map(() => '?').join(',')}))`, params: [user.id, ...ids] };
    return { where: `${alias}.user_id = ?`, params: [user.id] };
  }
  function canViewViolation(user, v) {
    if (!v) return false;
    return v.user_id === user.id || canSeeAll(user) || rbac.manages(user, v.user_id) || canRecordFor(user, v.user_id);
  }
  /** Mẫu phiếu áp dụng cho một người tại một ngày: theo phiếu của tháng (nếu đã lập), ngược lại theo vị trí hiện tại. */
  function formCodeAt(uid, date) {
    const p = monthPeriodOf(date);
    if (p) {
      const ev = db.get('SELECT form_code, criteria_version FROM kpi_evaluations WHERE period_id = ? AND user_id = ? AND deleted_at IS NULL', p.id, uid);
      if (ev) return { form: ev.form_code, version: ev.criteria_version, period: p, evaluation: ev };
    }
    const u = userInfo(uid);
    return { form: C.formCodeFor(u || {}), version: C.CURRENT_VERSION, period: p || null, evaluation: null };
  }
  /** Không cho sửa sổ vi phạm khi phiếu tháng đã phê duyệt hoặc kỳ đã khóa. */
  function assertLedgerEditable(uid, date) {
    const p = monthPeriodOf(date);
    if (!p) return;
    if (p.status === 'locked') throw badRequest(`Kỳ ${p.name} đã khóa — không thể điều chỉnh sổ vi phạm của tháng này`);
    const ev = db.get('SELECT status FROM kpi_evaluations WHERE period_id = ? AND user_id = ? AND deleted_at IS NULL', p.id, uid);
    if (ev && ev.status === 'approved') throw badRequest(`Phiếu đánh giá ${p.name} của người này đã được phê duyệt — đề nghị người có thẩm quyền thu hồi phê duyệt trước khi điều chỉnh sổ vi phạm`);
  }

  // ============================================================ Tính điểm phiếu
  function computeEval(ev, period) {
    if (ev.status === 'approved' && ev.result_json) {
      const snap = J(ev.result_json);
      if (snap) return { ...snap, frozen: true };
    }
    const f = formOf(ev);
    const isMonth = period.kind === 'month';
    const viols = isMonth ? violationsFor(ev.user_id, period.from_date, period.to_date) : [];
    const deductions = S.applyDeductions(f.criteria, viols);
    const flags = S.monthFlags(viols);
    const qFrom = S.quarterRange(period.year, period.quarter).from;
    flags.criticismsQuarter = criticismCount(ev.user_id, qFrom, period.to_date);
    const columns = {};
    for (const [k, field] of Object.entries(COLS)) {
      const sc = J(ev[field]);
      if (!sc) { columns[k] = null; continue; }
      const col = S.computeColumn(f.criteria, sc, deductions.byCriterion, deductions.extra);
      col.classification = col.complete ? S.classify({
        score: col.official, criticisms: flags.criticisms, criticismsQuarter: flags.criticismsQuarter, discipline: flags.discipline,
        demote: flags.demote, demoteReason: 'Hạ 01 bậc xếp loại trong tháng', override: k === 'final' ? ev.rank_override : null,
      }) : null;
      columns[k] = col;
    }
    const per = new Map(deductions.perViolation.map((p) => [p.id, p]));
    const violations = viols.map((v) => ({ ...v, calc: per.get(v.id) || null }));
    const latest = ['final', 'hr', 'dept', 'self'].find((k) => columns[k]) || null;
    return { frozen: false, deductions, flags, columns, latest, violations };
  }

  /** Kết quả hiển thị nhanh (bảng tổng hợp): ưu tiên kết quả đã chốt; nếu chưa duyệt thì tạm tính theo cột mới nhất. */
  function quickResult(ev, period) {
    if (ev.status === 'approved') {
      return { official: ev.official_score, total: ev.total_score, extra: ev.extra_deduction, rank: ev.final_rank, baseRank: ev.base_rank,
        demoted: !!ev.demoted, tntt: ev.tntt_rate, selfOfficial: ev.self_official, selfRank: ev.self_rank, provisional: false, actualDays: ev.actual_days };
    }
    const calc = computeEval(ev, period);
    const col = calc.latest ? calc.columns[calc.latest] : null;
    const self = calc.columns.self;
    return {
      official: col && col.complete ? col.official : null, total: col && col.complete ? col.total : null, extra: calc.deductions.extra,
      rank: col && col.classification ? col.classification.rank : null, baseRank: col && col.classification ? col.classification.baseRank : null,
      demoted: calc.flags.demote, tntt: col && col.classification ? col.classification.tntt : 0,
      selfOfficial: self && self.complete ? self.official : null, selfRank: self && self.classification ? self.classification.rank : null,
      provisional: true, column: calc.latest, actualDays: null,
    };
  }

  // ============================================================ Gợi ý tự động
  function suggestionsFor(ev, period, calc) {
    const f = formOf(ev);
    const from = period.from_date; const to = period.to_date;
    const items = {}; const notes = [];
    for (const c of f.criteria) {
      const ded = calc.deductions.byCriterion[c.key] || 0;
      const cap = S.round2(Math.max(0, c.max - ded));
      if (!c.auto) {
        items[c.key] = { value: cap, source: 'violations', note: ded ? `Theo sổ theo dõi vi phạm: đã trừ ${num(ded)} điểm` : 'Không có vi phạm được ghi nhận trong sổ theo dõi' };
      }
    }
    // Công việc → nhóm III, vượt tiến độ
    const ts = call('tasks', 'statsForUser', ev.user_id, from, to);
    const stats = ts.value || null;
    if (!C.isForm1B(ev.form_code)) {
      const sug = S.suggestFromTaskStats(f, ts.available ? stats : null);
      for (const [k, v] of Object.entries(sug)) {
        const c = f.criteria.find((x) => x.key === k);
        const cap = S.round2(Math.max(0, c.max - (calc.deductions.byCriterion[k] || 0)));
        items[k] = { ...v, value: v.value === null ? null : Math.min(v.value, cap), source: 'tasks' };
      }
      if (!ts.available) notes.push('Module Công việc chưa sẵn sàng — nhóm III chấm theo kế hoạch công việc tháng.');
    }
    // Sáng kiến (Bảng tin – ý tưởng)
    const sc = f.criteria.find((c) => c.auto === 'sang_tao');
    const ir = call('news', 'appliedIdeas', ev.user_id, from, to);
    const ideas = Array.isArray(ir.value) ? ir.value : [];
    if (sc) {
      if (!ir.available) items[sc.key] = { value: null, source: 'news', note: 'Chưa có dữ liệu sáng kiến (module Bảng tin – Ý tưởng chưa có) — người chấm căn cứ minh chứng đính kèm' };
      else if (ideas.length) {
        items[sc.key] = { value: Math.min(sc.max, S.round2(sc.max - (calc.deductions.byCriterion[sc.key] || 0))), source: 'news',
          note: `Có ${ideas.length} sáng kiến/ý tưởng được ghi nhận áp dụng: ${ideas.slice(0, 3).map((i) => i.title).join('; ')}. Sáng kiến chưa hoàn thiện → Giám đốc quyết định từ 1,0 đến dưới 5,0 điểm (HD Điều 5)` };
      } else items[sc.key] = { value: null, source: 'news', note: 'Không có sáng kiến được ghi nhận áp dụng trong kỳ — không có sáng kiến thì không tính điểm (HD Điều 5)' };
    }
    // Ngày làm việc thực tế (Quy chế Điều 9)
    const workDays = calendar.workingDaysBetween(from, to);
    const lv = call('timeoff', 'leaveSummary', ev.user_id, from, to);
    let nonWorkingDays = 0;
    if (lv.value && Number.isFinite(Number(lv.value.nonWorkingDays))) nonWorkingDays = Number(lv.value.nonWorkingDays);
    if (!lv.available) notes.push('Chưa có dữ liệu Nghỉ phép — số ngày làm việc thực tế tạm tính bằng số ngày làm việc của tháng.');
    const actualDays = S.round2(Math.max(0, workDays - nonWorkingDays));
    // Điểm danh họp chưa ghi sổ
    let pendingMeetings = null;
    const mv = call('meetings', 'attendanceViolations', ev.user_id, from, to);
    if (Array.isArray(mv.value)) {
      const refs = new Set(db.all(`SELECT source_ref FROM kpi_violations WHERE deleted_at IS NULL AND user_id = ? AND source = 'meetings'`, ev.user_id).map((r) => r.source_ref));
      pendingMeetings = mv.value.filter((x) => !x.excused && !refs.has(`meeting:${x.meeting_id}:${ev.user_id}`)).length;
      if (pendingMeetings) notes.push(`Có ${pendingMeetings} trường hợp đến muộn/vắng họp chưa có lý do chưa được ghi sổ vi phạm — Phòng HCTH/trưởng phòng dùng “Đồng bộ vi phạm”.`);
    }
    return {
      items, stats, tasksAvailable: ts.available, workDays, nonWorkingDays, actualDays, leave: lv.value || null, timeoffAvailable: lv.available,
      ideas, newsAvailable: ir.available, meetingsAvailable: mv.available, pendingMeetings, notes,
    };
  }

  // ============================================================ Lưu điểm
  function cleanScores(f, input, { groups = null } = {}) {
    const out = {};
    if (!input || typeof input !== 'object') return out;
    for (const [k, v] of Object.entries(input)) {
      const c = f.criteria.find((x) => x.key === k);
      if (!c || (groups && !groups.includes(c.group))) continue;
      if (v === null || v === '' || v === undefined) { out[k] = null; continue; }
      const err = S.checkScore(c, Number(v));
      if (err) throw badRequest(err);
      out[k] = Number(v);
    }
    return out;
  }
  function cleanNotes(f, input) {
    const out = {};
    if (!input || typeof input !== 'object') return out;
    for (const [k, v] of Object.entries(input)) {
      if (!f.criteria.find((x) => x.key === k)) continue;
      const s = String(v ?? '').trim().slice(0, 1000);
      if (s) out[k] = s;
    }
    return out;
  }
  const merge = (...sets) => {
    const out = {};
    for (const s of sets) if (s) for (const [k, v] of Object.entries(s)) if (v !== null && v !== undefined) out[k] = v;
    return out;
  };

  // ============================================================ Thông báo
  const evLink = (id) => `/kpi/evaluations/${id}`;
  function notifyEval(ev, userIds, title, body, actorId) {
    notify.send(userIds, { type: 'kpi', title, body, link: evLink(ev.id), entity: 'kpi_evaluation', entityId: ev.id, actorId });
  }
  function approverIdsFor(ev) {
    if (ev.is_director) return permUsers(PERM.manage).filter((id) => id !== ev.user_id);
    const d = directorId();
    if (d && d !== ev.user_id) return [d];
    return permUsers(PERM.approve).filter((id) => id !== ev.user_id);
  }

  // ============================================================ Đồng nghiệp (Mẫu 2A/2B)
  function peerTargets(user, period) {
    const heads = new Set(db.all('SELECT head_user_id FROM departments WHERE deleted_at IS NULL AND head_user_id IS NOT NULL').map((r) => r.head_user_id));
    const evs = db.all(`SELECT e.id, e.user_id, e.form_code, e.criteria_version, e.department_id, e.is_director, u.full_name, u.title, d.name AS department_name
                        FROM kpi_evaluations e JOIN users u ON u.id = e.user_id LEFT JOIN departments d ON d.id = e.department_id
                        WHERE e.period_id = ? AND e.deleted_at IS NULL AND e.user_id <> ? ORDER BY u.sort_order, u.full_name`, period.id, user.id);
    return evs.filter((e) => (user.department_id && e.department_id === user.department_id) || (e.is_director && heads.has(user.id)));
  }
  function peerSummary(ev) {
    const f = formOf(ev);
    const rows = db.all(`SELECT p.*, u.full_name AS reviewer_name FROM kpi_peer_reviews p JOIN users u ON u.id = p.reviewer_id
                         WHERE p.period_id = ? AND p.reviewee_id = ? AND p.submitted_at IS NOT NULL ORDER BY p.id`, ev.period_id, ev.user_id);
    const byCriterion = {};
    for (const c of f.criteria.filter((x) => x.group !== 'III')) {
      const vals = rows.map((r) => J(r.scores, {})[c.key]).filter((v) => v !== null && v !== undefined && Number.isFinite(Number(v)));
      byCriterion[c.key] = vals.length ? S.round2(vals.reduce((a, v) => a + Number(v), 0) / vals.length) : null;
    }
    const totals = rows.map((r) => r.total).filter((v) => Number.isFinite(v));
    return {
      count: rows.length, maxTotal: f.groupMax.I + f.groupMax.II, avgTotal: totals.length ? S.round2(totals.reduce((a, v) => a + v, 0) / totals.length) : null,
      byCriterion, comments: rows.filter((r) => r.comment).map((r) => ({ reviewer_name: r.reviewer_name, comment: r.comment, total: r.total, at: r.submitted_at })),
    };
  }

  // ============================================================ Việc cần xử lý
  function inbox(user) {
    const items = [];
    const evs = db.all(`SELECT e.*, u.full_name, p.name AS period_name, p.deadline, p.status AS period_status
                        FROM kpi_evaluations e JOIN kpi_periods p ON p.id = e.period_id JOIN users u ON u.id = e.user_id
                        WHERE e.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status = 'open' AND e.status <> 'approved'
                        ORDER BY p.year DESC, p.month DESC, u.sort_order`);
    const dId = directorId();
    for (const e of evs) {
      const link = evLink(e.id);
      if (e.user_id === user.id) {
        if (e.status === 'draft') {
          items.push({ kind: 'self', evaluation_id: e.id, period_name: e.period_name, deadline: e.deadline, returned: !!e.returned_at, title: `Tự đánh giá ${e.period_name}`, link,
            subtitle: e.returned_at ? `Bị trả lại: ${e.return_note || ''}` : (e.deadline ? `Hạn nộp ${fmtDate(e.deadline)}` : 'Chưa nộp'),
            badge: e.returned_at ? 'Bị trả lại' : 'Chưa nộp', badgeColor: e.returned_at ? 'red' : 'orange' });
        }
        continue;
      }
      if (e.status === 'submitted' && deptReviewerIds(e).includes(user.id)) {
        items.push({ kind: 'dept', evaluation_id: e.id, title: `Nhận xét, đề xuất điểm: ${e.full_name}`, subtitle: e.period_name, link, badge: 'Trưởng phòng', badgeColor: 'blue' });
      } else if (e.status === 'dept_reviewed' && can(user, PERM.manage)) {
        items.push({ kind: 'hr', evaluation_id: e.id, title: `Rà soát, tổng hợp: ${e.full_name}`, subtitle: e.period_name, link, badge: 'Phòng HCTH', badgeColor: 'cyan' });
      } else if (e.status === 'hr_reviewed' && (e.is_director ? can(user, PERM.manage) : (can(user, PERM.approve) && (!dId || dId === user.id)))) {
        items.push({ kind: 'approve', evaluation_id: e.id, title: `Phê duyệt: ${e.full_name}`, subtitle: e.period_name, link, badge: 'Chờ phê duyệt', badgeColor: 'violet' });
      }
    }
    // Kiến nghị chờ trả lời
    if (can(user, PERM.approve) || can(user, PERM.manage)) {
      const aps = db.all(`SELECT a.*, u.full_name FROM kpi_appeals a JOIN users u ON u.id = a.user_id WHERE a.status = 'pending' AND a.deleted_at IS NULL AND a.user_id <> ?`, user.id);
      for (const a of aps) {
        let link = '/kpi/quarter';
        if (a.target_type === 'evaluation') link = evLink(a.target_id);
        else {
          const qr = db.get('SELECT q.year, q.quarter FROM kpi_quarter_results r JOIN kpi_periods q ON q.id = r.period_id WHERE r.id = ?', a.target_id);
          if (qr) link = `/kpi/quarter?year=${qr.year}&quarter=${qr.quarter}`;
        }
        items.push({ kind: 'appeal', appeal_id: a.id, title: `Kiến nghị của ${a.full_name}`, subtitle: String(a.content).slice(0, 100), link, badge: 'Kiến nghị', badgeColor: 'red' });
      }
    }
    // Đánh giá đồng nghiệp
    for (const p of db.all(`SELECT * FROM kpi_periods WHERE deleted_at IS NULL AND status = 'open' AND peer_enabled = 1 AND kind = 'month'`)) {
      const targets = peerTargets(user, p);
      if (!targets.length) continue;
      const done = new Set(db.all('SELECT reviewee_id FROM kpi_peer_reviews WHERE period_id = ? AND reviewer_id = ? AND submitted_at IS NOT NULL', p.id, user.id).map((r) => r.reviewee_id));
      const left = targets.filter((t) => !done.has(t.user_id)).length;
      if (left) items.push({ kind: 'peer', period_id: p.id, title: `Đánh giá đồng nghiệp ${p.name}`, subtitle: `Còn ${left}/${targets.length} đồng nghiệp chưa đánh giá (Mẫu 2A/2B)`, link: `/kpi/peer/${p.id}`, badge: 'Đồng nghiệp', badgeColor: 'gray' });
    }
    // Kết quả quý chờ phê duyệt
    if (can(user, PERM.approve) && (!dId || dId === user.id)) {
      for (const q of db.all(`SELECT * FROM kpi_periods WHERE deleted_at IS NULL AND kind = 'quarter' AND closed_at IS NOT NULL AND approved_at IS NULL`)) {
        items.push({ kind: 'quarter', period_id: q.id, title: `Phê duyệt kết quả xếp loại ${q.name}`, subtitle: 'Phòng HCTH đã tổng hợp, trình Giám đốc', link: `/kpi/quarter?year=${q.year}&quarter=${q.quarter}`, badge: 'Kết quả quý', badgeColor: 'violet' });
      }
    }
    return items;
  }

  // ============================================================ Tổng hợp quý
  function quarterRows(year, quarter, viewer) {
    const qp = findPeriod('quarter', year, null, quarter);
    const mps = db.all(`SELECT * FROM kpi_periods WHERE kind = 'month' AND year = ? AND quarter = ? AND deleted_at IS NULL ORDER BY month`, year, quarter);
    let rows;
    if (qp && qp.closed_at) {
      rows = db.all(`SELECT r.*, u.full_name, u.sort_order, d.name AS department_name, d.sort_order AS dept_sort FROM kpi_quarter_results r
                     JOIN users u ON u.id = r.user_id LEFT JOIN departments d ON d.id = r.department_id WHERE r.period_id = ?`, qp.id)
        .map((r) => ({
          id: r.id, user_id: r.user_id, full_name: r.full_name, department_id: r.department_id, department_name: r.department_name, dept_sort: r.dept_sort, sort_order: r.sort_order,
          position_name: r.position_name, title: r.title, form_code: r.form_code, months: J(r.months_json, []), average: r.average, baseRank: r.base_rank,
          computedRank: r.computed_rank, rank: r.final_rank, rankOverride: r.rank_override, overrideReason: r.override_reason, tntt: r.tntt_rate,
          criticisms: r.criticisms, discipline: !!r.discipline, demoted: !!r.demoted, actualDays: r.actual_days, reasons: J(r.reasons_json, []), notes: J(r.notes_json, []), snapshot: true,
        }));
    } else rows = liveQuarterRows(year, quarter, mps);
    rows = rows.filter((r) => canSeeAll(viewer) || r.user_id === viewer.id || (viewer.managedDeptIds || []).includes(r.department_id));
    rows.sort((a, b) => (a.dept_sort ?? 99) - (b.dept_sort ?? 99) || (a.sort_order ?? 100) - (b.sort_order ?? 100) || String(a.full_name).localeCompare(String(b.full_name), 'vi'));
    return { quarterPeriod: qp || null, monthPeriods: mps.map((p) => ({ id: p.id, month: p.month, name: p.name, status: p.status })), months: S.quarterMonths(quarter), rows };
  }
  function liveQuarterRows(year, quarter, mps) {
    const months = S.quarterMonths(quarter);
    const byUser = new Map();
    for (const p of mps) {
      const evs = db.all(`SELECT e.*, u.full_name, u.sort_order, d.name AS department_name, d.sort_order AS dept_sort FROM kpi_evaluations e JOIN users u ON u.id = e.user_id
                          LEFT JOIN departments d ON d.id = e.department_id WHERE e.period_id = ? AND e.deleted_at IS NULL`, p.id);
      for (const e of evs) {
        if (!byUser.has(e.user_id)) byUser.set(e.user_id, { user: e, months: {} });
        const rec = byUser.get(e.user_id);
        if (p.month >= (rec.lastMonth || 0)) { rec.user = e; rec.lastMonth = p.month; }
        const snap = e.status === 'approved' ? J(e.result_json, {}) : {};
        const flags = snap.flags || {};
        rec.months[p.month] = {
          month: p.month, period_id: p.id, evaluation_id: e.id, status: e.status, score: e.status === 'approved' ? e.official_score : null,
          rank: e.status === 'approved' ? e.final_rank : null, demoted: e.status === 'approved' && !!e.demoted, demoteLate30: !!flags.demoteLate30,
          criticisms: Number(flags.criticisms) || 0, discipline: !!flags.discipline, actualDays: e.actual_days,
        };
      }
    }
    const rows = [];
    for (const [uid, rec] of byUser) {
      const list = months.map((m) => rec.months[m] || { month: m, score: null, status: null });
      const sum = S.quarterSummary(list);
      const notes = [...sum.notes];
      for (const m of list) if (m.status && m.status !== 'approved') notes.push(`Tháng ${m.month}: phiếu chưa được phê duyệt (${STATUS[m.status] || m.status})`);
      const actualDays = list.reduce((a, m) => a + (Number.isFinite(Number(m.actualDays)) && m.actualDays !== null ? Number(m.actualDays) : 0), 0);
      const u = rec.user;
      rows.push({
        user_id: uid, full_name: u.full_name, department_id: u.department_id, department_name: u.department_name, dept_sort: u.dept_sort, sort_order: u.sort_order,
        position_name: u.position_name, title: u.title, form_code: u.form_code, months: list, average: sum.average, baseRank: sum.baseRank,
        computedRank: sum.rank, rank: sum.rank, rankOverride: null, overrideReason: null, tntt: sum.tntt, criticisms: sum.criticisms, discipline: sum.discipline,
        demoted: sum.demoted, actualDays: S.round2(actualDays), reasons: sum.reasons, notes, snapshot: false,
      });
    }
    return rows;
  }

  // ============================================================ Nhắc việc định kỳ
  function firstWorkingOnOrAfter(dateStr) { let d = dateStr; let i = 0; while (!calendar.isWorkingDay(d) && i++ < 20) d = calendar.ymd(new Date(calendar.parse(d).getTime() + 86400000)); return d; }
  function lastWorkingBefore(dateStr) { let d = calendar.ymd(new Date(calendar.parse(dateStr).getTime() - 86400000)); let i = 0; while (!calendar.isWorkingDay(d) && i++ < 20) d = calendar.ymd(new Date(calendar.parse(d).getTime() - 86400000)); return d; }
  function runReminders(d = today()) {
    const sent = { drafts: 0, hr: 0 };
    if (!calendar.isWorkingDay(d)) return sent;
    // (1) Phiếu chưa nộp khi gần hạn / vừa quá hạn
    for (const p of db.all(`SELECT * FROM kpi_periods WHERE deleted_at IS NULL AND kind = 'month' AND status = 'open' AND deadline IS NOT NULL`)) {
      const near = d <= p.deadline && calendar.workingDaysBetween(d, p.deadline) <= 3;
      const justLate = d > p.deadline && calendar.workingDaysBetween(p.deadline, d) === 2;
      if (!near && !justLate) continue;
      const drafts = db.all(`SELECT id, user_id FROM kpi_evaluations WHERE period_id = ? AND deleted_at IS NULL AND status = 'draft'`, p.id);
      for (const e of drafts) {
        notify.send([e.user_id], {
          type: 'kpi.remind', title: `Phiếu tự đánh giá ${p.name} chưa nộp`,
          body: near ? `Hạn nộp: ${fmtDate(p.deadline)}. Đề nghị hoàn thành tự chấm điểm, báo cáo tự đánh giá và nộp phiếu.` : `Đã quá hạn nộp (${fmtDate(p.deadline)}). Đề nghị nộp phiếu ngay.`,
          link: evLink(e.id), entity: 'kpi_evaluation', entityId: e.id,
        });
        sent.drafts++;
      }
      // Trưởng phòng còn phiếu chờ nhận xét
      const pend = db.all(`SELECT * FROM kpi_evaluations WHERE period_id = ? AND deleted_at IS NULL AND status = 'submitted'`, p.id);
      const byRev = new Map();
      for (const e of pend) for (const r of deptReviewerIds(e)) byRev.set(r, (byRev.get(r) || 0) + 1);
      for (const [rid, n] of byRev) notify.send([rid], { type: 'kpi.remind', title: `Còn ${n} phiếu đánh giá ${p.name} chờ trưởng phòng nhận xét`, link: `/kpi/periods/${p.id}` });
    }
    // (2) Mốc của Phòng HCTH (Quy chế Điều 10)
    const [y, m] = d.split('-').map(Number);
    const hr = permUsers(PERM.manage);
    const send = (title, body, link) => { notify.send(hr, { type: 'kpi.milestone', title, body, link }); sent.hr += hr.length; };
    if (m % 3 === 0) {
      const q = m / 3;
      const d22 = `${y}-${S.pad(m)}-22`;
      if (d === firstWorkingOnOrAfter(`${y}-${S.pad(m)}-15`) || d === lastWorkingBefore(d22)) {
        const open = db.value(`SELECT COUNT(*) FROM kpi_evaluations e JOIN kpi_periods p ON p.id = e.period_id
                               WHERE p.kind = 'month' AND p.year = ? AND p.quarter = ? AND p.deleted_at IS NULL AND e.deleted_at IS NULL AND e.status <> 'approved'`, y, q);
        send(`Mốc trước ngày 22/${S.pad(m)}/${y}: hoàn thành đánh giá, xếp loại Quý ${S.ROMAN[q]}/${y}`,
          `Quy chế Điều 10: quy trình 4 bước thực hiện trước ngày 22 của tháng cuối quý. Hiện còn ${open} phiếu tháng trong quý chưa được phê duyệt.`, `/kpi/quarter?year=${y}&quarter=${q}`);
      }
      if (d === firstWorkingOnOrAfter(`${y}-${S.pad(m)}-25`)) {
        const nm = m === 12 ? 1 : m + 1; const ny = m === 12 ? y + 1 : y;
        send(`Chuẩn bị hồ sơ gửi Phòng Văn hóa - Xã hội trước ngày 02/${S.pad(nm)}/${ny}`,
          `Hồ sơ đánh giá, xếp loại của Giám đốc Ban và báo cáo kết quả đánh giá VC, NLĐ Quý ${S.ROMAN[q]}/${y} (Quy chế Điều 10 khoản 2). Xuất “Danh sách tổng hợp kết quả” (Phụ lục I) tại trang Tổng hợp quý.`, `/kpi/quarter?year=${y}&quarter=${q}`);
      }
    }
    if ([1, 4, 7, 10].includes(m) || [3, 6, 9, 12].includes(m)) {
      // Ngày làm việc cuối cùng trước ngày 02 của tháng đầu quý tiếp theo
      const nm = [3, 6, 9, 12].includes(m) ? (m === 12 ? 1 : m + 1) : m;
      const ny = m === 12 ? y + 1 : y;
      const due = `${ny}-${S.pad(nm)}-02`;
      if (d === lastWorkingBefore(due)) {
        const pq = nm === 1 ? 4 : (nm - 1) / 3; const py = nm === 1 ? ny - 1 : ny;
        send(`Hạn gửi Phòng Văn hóa - Xã hội: trước ngày 02/${S.pad(nm)}/${ny}`,
          `Gửi hồ sơ đánh giá Giám đốc Ban và báo cáo kết quả đánh giá, xếp loại Quý ${S.ROMAN[pq]}/${py} (Quy chế Điều 10 khoản 2).`, `/kpi/quarter?year=${py}&quarter=${pq}`);
      }
    }
    return sent;
  }

  return {
    PERM, STATUS, STEPS, COLS, J, fmtDate, num,
    can, isAdmin, canSeeAll, userInfo, activeUsers, nameOf, directorId, permUsers, call, hasModule,
    getPeriod, periodName, findPeriod, monthPeriodOf, getEval, formOf, hist, createEvaluation,
    deptReviewerIds, needsDeptStep, canDeptReview, canHr, canApprove, canViewEval, appealDeadline, actionsFor,
    decorateViolation, violationsFor, criticismCount, canRecordFor, canDecideViolation, violationScopeWhere, canViewViolation, formCodeAt, assertLedgerEditable,
    computeEval, quickResult, suggestionsFor, cleanScores, cleanNotes, merge, notifyEval, approverIdsFor, evLink,
    peerTargets, peerSummary, inbox, quarterRows, runReminders,
  };
}

module.exports = { makeService, PERM, STATUS, STEPS };
