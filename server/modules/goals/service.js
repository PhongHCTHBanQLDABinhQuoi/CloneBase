'use strict';
/**
 * Nghiệp vụ module MỤC TIÊU (OKR): quyền theo cấp, tính tiến độ KR → mục tiêu → mục tiêu cha, nhắc check-in.
 *
 * Tiến độ:
 *  - KR số lượng / phần trăm: (hiện tại − đầu) / (đích − đầu), giới hạn 0–100 (đích nhỏ hơn đầu = chỉ tiêu giảm).
 *  - KR có/không: đạt = 100, chưa đạt = 0.
 *  - KR tự động theo công việc: số việc liên kết đã hoàn thành / số việc liên kết (bỏ việc đã hủy, đã xóa).
 *  - Mục tiêu: bình quân gia quyền theo trọng số của các KR và các mục tiêu con căn chỉnh vào nó
 *    (progress_mode: auto = cả hai, kr = chỉ KR, children = chỉ mục tiêu con).
 */
const { badRequest, forbidden, notFound, now, today } = require('../../core/http');

const PERM = { manage: 'goals.manage' };
const LEVEL = { org: 'Cấp Ban', dept: 'Cấp phòng', personal: 'Cá nhân' };
const LEVEL_RANK = { org: 0, dept: 1, personal: 2 };
const KIND = { number: 'Số lượng', percent: 'Phần trăm', boolean: 'Hoàn thành có/không' };
const CONFIDENCE = { on_track: 'Đúng hướng', at_risk: 'Có rủi ro', off_track: 'Chệch hướng' };
const FREQ_DAYS = { weekly: 7, biweekly: 14, monthly: 30, none: 0 };
const FREQ = { weekly: 'Hằng tuần', biweekly: 'Hai tuần một lần', monthly: 'Hằng tháng', none: 'Không nhắc' };
const VISIBILITY = { public: 'Công khai (toàn Ban)', dept: 'Nội bộ phòng', private: 'Hạn chế (người liên quan, lãnh đạo)' };
const GOAL_STATUS = { active: 'Đang thực hiện', done: 'Đã hoàn thành', cancelled: 'Đã hủy' };
const PROGRESS_MODE = { auto: 'Theo KR và mục tiêu con', kr: 'Chỉ theo KR', children: 'Chỉ theo mục tiêu con' };
const PERIOD_KIND = { year: 'Năm', quarter: 'Quý', month: 'Tháng' };
const ROMAN = ['', 'I', 'II', 'III', 'IV'];
/** Tiêu đề thay thế của mục tiêu con mà người xem không có quyền xem (mục rút gọn trong chi tiết mục tiêu cha). */
const HIDDEN_CHILD_TITLE = 'Mục tiêu (không có quyền xem)';

const pad = (n) => String(n).padStart(2, '0');
const lastDay = (y, m) => new Date(y, m, 0).getDate(); // m: 1-12
const round1 = (x) => Math.round(x * 10) / 10;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/** Khoảng ngày và tên mặc định của kỳ mục tiêu. */
function periodRange(kind, year, quarter, month) {
  const y = Number(year);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) throw badRequest('Năm không hợp lệ');
  if (kind === 'year') return { start: `${y}-01-01`, end: `${y}-12-31`, name: `Năm ${y}` };
  if (kind === 'quarter') {
    const q = Number(quarter);
    if (!(q >= 1 && q <= 4)) throw badRequest('Quý phải từ 1 đến 4');
    const m1 = (q - 1) * 3 + 1; const m3 = m1 + 2;
    return { start: `${y}-${pad(m1)}-01`, end: `${y}-${pad(m3)}-${pad(lastDay(y, m3))}`, name: `Quý ${ROMAN[q]}/${y}` };
  }
  if (kind === 'month') {
    const m = Number(month);
    if (!(m >= 1 && m <= 12)) throw badRequest('Tháng phải từ 1 đến 12');
    return { start: `${y}-${pad(m)}-01`, end: `${y}-${pad(m)}-${pad(lastDay(y, m))}`, name: `Tháng ${pad(m)}/${y}` };
  }
  throw badRequest('Loại kỳ không hợp lệ');
}

function makeService(ctx) {
  const { db, rbac } = ctx;
  let hasTasksTable = null;
  const tasksReady = () => {
    if (hasTasksTable === null) hasTasksTable = !!db.get(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'tasks'`);
    return hasTasksTable;
  };

  const getPeriod = (id) => (id ? db.get('SELECT * FROM gl_periods WHERE id = ? AND deleted_at IS NULL', id) : null);
  const getGoal = (id) => (id ? db.get('SELECT * FROM gl_goals WHERE id = ? AND deleted_at IS NULL', id) : null);
  const getKr = (id) => (id ? db.get('SELECT * FROM gl_key_results WHERE id = ? AND deleted_at IS NULL', id) : null);
  const krsOf = (goalId) => db.all('SELECT * FROM gl_key_results WHERE goal_id = ? AND deleted_at IS NULL ORDER BY sort_order, id', goalId);
  const deptOf = (uid) => (uid ? (db.get('SELECT department_id FROM users WHERE id = ?', uid) || {}).department_id || null : null);
  const nameOf = (uid) => (uid ? (db.get('SELECT full_name FROM users WHERE id = ?', uid) || {}).full_name || '' : '');
  const userActive = (uid) => !!db.get(`SELECT 1 FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL`, uid);

  // ------------------------------------------------------------------ Quyền
  const canManage = (user) => rbac.can(user, PERM.manage);
  const isDirector = (user) => !!user && (user.roles || []).includes('director');
  const canManagePeriods = (user) => canManage(user) || isDirector(user);
  const managed = (user) => user.managedDeptIds || [];

  /** Quyền tạo (hoặc chuyển) mục tiêu theo cấp. */
  function canCreate(user, { level, department_id, owner_id }) {
    if (canManage(user)) return true;
    if (level === 'org') return isDirector(user);
    if (level === 'dept') return isDirector(user) || (!!department_id && managed(user).includes(department_id));
    if (level === 'personal') return owner_id === user.id || (!!owner_id && rbac.manages(user, owner_id));
    return false;
  }
  function createError(level) {
    if (level === 'org') return forbidden('Chỉ lãnh đạo Ban được tạo mục tiêu cấp Ban');
    if (level === 'dept') return forbidden('Chỉ trưởng phòng (người phụ trách phòng) hoặc lãnh đạo Ban được tạo mục tiêu của phòng');
    return forbidden('Bạn chỉ được tạo mục tiêu cá nhân của mình hoặc của nhân sự do mình quản lý');
  }
  /** Quyền sửa nội dung, KR, liên kết công việc, xóa. */
  function canEdit(user, g) {
    if (!g || !user) return false;
    if (canManage(user)) return true;
    if (g.owner_id === user.id || g.created_by === user.id) return true;
    if (g.level === 'org') return isDirector(user);
    if (g.level === 'dept') return isDirector(user) || (!!g.department_id && managed(user).includes(g.department_id));
    return rbac.manages(user, g.owner_id);
  }
  const isKrOwner = (user, goalId) => !!db.get('SELECT 1 FROM gl_key_results WHERE goal_id = ? AND owner_id = ? AND deleted_at IS NULL', goalId, user.id);
  const canCheckin = (user, g) => !!g && (canEdit(user, g) || isKrOwner(user, g.id));
  /** Người được chia sẻ riêng (mục tiêu hạn chế, nội bộ phòng). */
  const isViewer = (user, goalId) => !!db.get('SELECT 1 FROM gl_goal_viewers WHERE goal_id = ? AND user_id = ?', goalId, user.id);
  const viewerIds = (goalId) => db.all('SELECT user_id FROM gl_goal_viewers WHERE goal_id = ? ORDER BY user_id', goalId).map((r) => r.user_id);
  /**
   * Quyền xem theo phạm vi (đợt 3):
   *  - public (Công khai): toàn Ban;
   *  - dept (Nội bộ phòng): nhân sự thuộc phòng của mục tiêu (phòng của người phụ trách nếu là mục tiêu cá nhân), lãnh đạo, người liên quan, người được chia sẻ;
   *  - private (Hạn chế): người phụ trách, người phụ trách KR, người tạo, lãnh đạo Ban, người quản lý trực tiếp, người được chia sẻ.
   */
  function canView(user, g) {
    if (!g || !user) return false;
    const vis = g.visibility || 'public';
    if (vis === 'public') return true;
    if (canCheckin(user, g) || isDirector(user)) return true;
    if (g.department_id && managed(user).includes(g.department_id)) return true;
    if (rbac.manages(user, g.owner_id)) return true;
    if (isViewer(user, g.id)) return true;
    if (vis === 'dept') {
      const dept = g.department_id || deptOf(g.owner_id);
      return !!dept && user.department_id === dept;
    }
    return false;
  }
  /** Khóa cây mục tiêu theo kỳ: không thêm, sửa, xóa mục tiêu và kết quả then chốt (vẫn check-in, đánh giá, trao đổi). */
  function assertUnlocked(periodId) {
    const p = getPeriod(periodId);
    if (p && p.tree_locked) throw badRequest(`Cây mục tiêu kỳ ${p.name} đã khóa. Đề nghị lãnh đạo Ban hoặc người quản trị phân hệ mở khóa trước khi thay đổi mục tiêu, kết quả then chốt.`);
  }
  /** Lãnh đạo đánh giá mục tiêu: không tự đánh giá mục tiêu mình phụ trách. */
  function canReview(user, g) {
    if (!g || !user || g.owner_id === user.id) return false;
    if (canManage(user) || isDirector(user)) return true;
    if (g.level === 'org') return false;
    if (g.level === 'dept') return !!g.department_id && managed(user).includes(g.department_id);
    return rbac.manages(user, g.owner_id);
  }
  /** Check-in hộ: người quản lý (không phải người phụ trách mục tiêu, không phụ trách KR) check-in thay. */
  const isProxyCheckin = (user, g) => !!g && g.owner_id !== user.id && !isKrOwner(user, g.id);
  function krOwnerIds(goalId) {
    return db.all('SELECT DISTINCT owner_id FROM gl_key_results WHERE goal_id = ? AND deleted_at IS NULL AND owner_id IS NOT NULL', goalId).map((r) => r.owner_id);
  }
  function watchers(goalId) {
    const g = getGoal(goalId);
    if (!g) return [];
    return [...new Set([g.owner_id, g.created_by, ...krOwnerIds(goalId)].filter(Boolean))];
  }

  // ------------------------------------------------------------------ Cây mục tiêu
  function ancestors(goalId) {
    const out = []; const seen = new Set([goalId]);
    let g = getGoal(goalId);
    while (g && g.parent_id && !seen.has(g.parent_id)) {
      seen.add(g.parent_id);
      const p = getGoal(g.parent_id);
      if (!p) break;
      out.unshift(p); g = p;
    }
    return out;
  }
  function descendantIds(goalId) {
    const out = new Set(); let frontier = [goalId];
    while (frontier.length) {
      const rows = db.all(`SELECT id FROM gl_goals WHERE deleted_at IS NULL AND parent_id IN (${frontier.map(() => '?').join(',')})`, ...frontier);
      frontier = rows.map((r) => r.id).filter((id) => !out.has(id) && id !== goalId);
      frontier.forEach((id) => out.add(id));
    }
    return out;
  }
  /**
   * Kiểm tra mục tiêu cha hợp lệ: tồn tại, người gọi được xem, cấp cha không thấp hơn cấp con, không tạo vòng.
   *
   * `user` = người gọi khi `parentId` do người gọi CHỌN (tạo, đổi cha, nhập Excel): mục tiêu cha mà người gọi không
   * được xem bị từ chối đúng như "không tồn tại" (cùng mã 404, cùng lời) — không cho căn chỉnh vào mục tiêu của
   * người khác mà mình không thấy, và không thành máy dò tồn tại/đã hủy.
   * `user` = null chỉ dùng khi kiểm lại mục tiêu cha ĐANG CÓ (giữ nguyên parent_id, đổi cấp).
   */
  function checkParent(user, level, parentId, selfId) {
    if (!parentId) return null;
    const p = getGoal(parentId);
    if (!p || (user && !canView(user, p))) throw notFound('Không tìm thấy mục tiêu cha');
    if (selfId && (p.id === selfId || descendantIds(selfId).has(p.id))) throw badRequest('Không thể căn chỉnh vào chính mục tiêu này hoặc mục tiêu con của nó');
    if (LEVEL_RANK[p.level] > LEVEL_RANK[level]) throw badRequest(`Mục tiêu ${LEVEL[level].toLowerCase()} không thể căn chỉnh vào mục tiêu ${LEVEL[p.level].toLowerCase()}`);
    if (p.status === 'cancelled') throw badRequest('Mục tiêu cha đã bị hủy');
    return p;
  }

  // ------------------------------------------------------------------ Tiến độ
  function krTaskStats(krId) {
    if (!tasksReady()) return { total: 0, done: 0 };
    const r = db.get(`SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN t.status = 'done' THEN 1 ELSE 0 END), 0) AS done
                      FROM gl_kr_tasks k JOIN tasks t ON t.id = k.task_id
                      WHERE k.kr_id = ? AND t.deleted_at IS NULL AND t.status <> 'cancelled'`, krId);
    return { total: r.total || 0, done: r.done || 0 };
  }
  function krProgress(kr) {
    if (kr.auto_tasks) {
      const s = krTaskStats(kr.id);
      return s.total ? round1((s.done / s.total) * 100) : 0;
    }
    if (kr.kind === 'boolean') return Number(kr.current_value) >= 1 ? 100 : 0;
    const s = Number(kr.start_value) || 0; const t = Number(kr.target_value) || 0; const c = Number(kr.current_value) || 0;
    if (t === s) return c >= t ? 100 : 0;
    return round1(clamp(((c - s) / (t - s)) * 100, 0, 100));
  }
  function goalProgress(g) {
    const items = [];
    if (g.progress_mode !== 'children') {
      for (const k of db.all('SELECT progress, weight FROM gl_key_results WHERE goal_id = ? AND deleted_at IS NULL', g.id)) items.push(k);
    }
    if (g.progress_mode !== 'kr') {
      for (const c of db.all(`SELECT progress, weight FROM gl_goals WHERE parent_id = ? AND deleted_at IS NULL AND status <> 'cancelled'`, g.id)) items.push(c);
    }
    if (!items.length) return 0;
    const sw = items.reduce((a, x) => a + Math.max(0, Number(x.weight) || 0), 0);
    if (!sw) return round1(items.reduce((a, x) => a + (Number(x.progress) || 0), 0) / items.length);
    return round1(items.reduce((a, x) => a + (Number(x.progress) || 0) * Math.max(0, Number(x.weight) || 0), 0) / sw);
  }
  /** Tính lại một mục tiêu rồi lan lên các mục tiêu cha. */
  function recalcGoal(goalId, seen = new Set()) {
    if (!goalId || seen.has(goalId)) return;
    seen.add(goalId);
    const g = getGoal(goalId);
    if (!g) return;
    const p = goalProgress(g);
    if (p !== g.progress) db.run('UPDATE gl_goals SET progress = ? WHERE id = ?', p, g.id);
    if (g.parent_id) recalcGoal(g.parent_id, seen);
  }
  /** Tính lại một KR (giá trị hoặc công việc liên kết) rồi lan lên mục tiêu. */
  function recalcKr(krId, { propagate = true } = {}) {
    const kr = getKr(krId);
    if (!kr) return null;
    const p = krProgress(kr);
    const upd = { progress: p };
    if (kr.auto_tasks) upd.current_value = p;
    if (p !== kr.progress || (kr.auto_tasks && kr.current_value !== p)) db.update('gl_key_results', kr.id, upd);
    if (propagate) recalcGoal(kr.goal_id);
    return p;
  }
  /** Tính lại toàn bộ KR tự động theo công việc của các kỳ đang mở (bắt thay đổi xóa/hủy việc). */
  function recalcAutoKrs() {
    const rows = db.all(`SELECT k.id FROM gl_key_results k JOIN gl_goals g ON g.id = k.goal_id AND g.deleted_at IS NULL
                         JOIN gl_periods p ON p.id = g.period_id AND p.deleted_at IS NULL AND p.status = 'open'
                         WHERE k.deleted_at IS NULL AND k.auto_tasks = 1`);
    for (const r of rows) recalcKr(r.id);
    return rows.length;
  }

  // ------------------------------------------------------------------ Check-in
  const freqDays = (g) => FREQ_DAYS[g.checkin_freq] ?? 7;
  /** Hạn check-in kế tiếp (YYYY-MM-DD) hoặc null nếu không nhắc. */
  function nextCheckinDue(g) {
    const n = freqDays(g);
    if (!n || g.status !== 'active') return null;
    const base = (g.last_checkin_at || g.created_at || now()).slice(0, 10);
    const [y, m, d] = base.split('-').map(Number);
    const dt = new Date(y, m - 1, d + n);
    return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
  }
  function needsCheckin(g, period) {
    const due = nextCheckinDue(g);
    if (!due) return false;
    const p = period || getPeriod(g.period_id);
    const td = today();
    if (!p || p.status !== 'open' || p.start_date > td) return false;
    return due <= td;
  }
  /** Nhắc check-in định kỳ cho người phụ trách mục tiêu và người phụ trách KR. */
  function remindCheckins() {
    const td = today(); const n = now();
    const rows = db.all(`SELECT g.*, p.start_date AS p_start, p.end_date AS p_end FROM gl_goals g
                         JOIN gl_periods p ON p.id = g.period_id AND p.deleted_at IS NULL AND p.status = 'open'
                         WHERE g.deleted_at IS NULL AND g.status = 'active' AND g.checkin_freq <> 'none' AND p.start_date <= ?`, td);
    let sent = 0;
    for (const g of rows) {
      const due = nextCheckinDue(g);
      if (!due || due > td) continue;
      // Đã nhắc sau lần check-in gần nhất và chưa qua một chu kỳ → không nhắc lặp
      if (g.reminded_at && (!g.last_checkin_at || g.reminded_at > g.last_checkin_at)) {
        const [y, m, d] = g.reminded_at.slice(0, 10).split('-').map(Number);
        const nx = new Date(y, m - 1, d + freqDays(g));
        if (`${nx.getFullYear()}-${pad(nx.getMonth() + 1)}-${pad(nx.getDate())}` > td) continue;
      }
      const ids = [g.owner_id, ...krOwnerIds(g.id)];
      ctx.notify.send(ids, {
        type: 'goal.checkin', title: `Đến hạn check-in mục tiêu: ${g.title}`,
        body: g.last_checkin_at ? `Lần check-in gần nhất ${g.last_checkin_at.slice(8, 10)}/${g.last_checkin_at.slice(5, 7)}/${g.last_checkin_at.slice(0, 4)}. Đề nghị cập nhật kết quả then chốt và mức tự tin.`
          : 'Mục tiêu chưa có lần check-in nào. Đề nghị cập nhật kết quả then chốt và mức tự tin.',
        link: `/goals/${g.id}`, entity: 'goal', entityId: g.id,
      });
      db.run('UPDATE gl_goals SET reminded_at = ? WHERE id = ?', n, g.id);
      sent++;
    }
    return sent;
  }

  return {
    PERM, getPeriod, getGoal, getKr, krsOf, deptOf, nameOf, userActive, tasksReady,
    canManage, isDirector, canManagePeriods, canCreate, createError, canEdit, isKrOwner, canCheckin, canView, krOwnerIds, watchers,
    isViewer, viewerIds, assertUnlocked, canReview, isProxyCheckin,
    ancestors, descendantIds, checkParent, krTaskStats, krProgress, goalProgress, recalcGoal, recalcKr, recalcAutoKrs,
    nextCheckinDue, needsCheckin, remindCheckins,
  };
}

module.exports = {
  makeService, periodRange, HIDDEN_CHILD_TITLE, PERM, VISIBILITY, LEVEL, LEVEL_RANK, KIND, CONFIDENCE, FREQ, FREQ_DAYS, GOAL_STATUS, PROGRESS_MODE, PERIOD_KIND, ROMAN,
};
