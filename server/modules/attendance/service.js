'use strict';
/**
 * Nghiệp vụ module CHẤM CÔNG – PHÂN CA: nạp dữ liệu (ca, lịch phân ca, lần chấm công, nghỉ phép/công tác đã duyệt
 * từ module Nghỉ phép, đề xuất chấm công, làm thêm giờ), tính bảng công theo ngày/tháng, phân quyền phạm vi xem.
 */
const E = require('./engine');
const { badRequest, forbidden, notFound, now, today } = require('../../core/http');

const PERM = { manage: 'attendance.manage', schedule: 'attendance.schedule', viewAll: 'attendance.view_all', proxy: 'attendance.proxy' };
const REQ_STATUS = { pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Không duyệt', cancelled: 'Đã hủy' };
const CORR_KINDS = {
  forgot: 'Quên chấm công',
  wrong: 'Chấm công sai giờ / máy lỗi',
  business: 'Đi công tác, làm việc ngoài cơ quan',
  other: 'Lý do khác',
};
const DAY_STATUS = {
  off: 'Nghỉ', holiday: 'Ngày lễ', extra: 'Làm ngày nghỉ', leave: 'Nghỉ phép/chế độ', business: 'Công tác', leave_business: 'Nghỉ/Công tác',
  future: 'Chưa đến ca', ongoing: 'Đang trong ca', absent: 'Vắng không lý do', incomplete: 'Thiếu giờ vào/ra',
  present: 'Đúng giờ', late: 'Đi muộn', early: 'Về sớm', late_early: 'Đi muộn, về sớm',
};
/** Cách kiểm tra khi chấm công trên web/di động. */
const PUNCH_MODES = {
  ip: 'Theo dải IP mạng cơ quan', gps: 'Theo vị trí (trong bán kính địa điểm)', ip_or_gps: 'Dải IP hoặc vị trí', ip_and_gps: 'Cả dải IP và vị trí', none: 'Không giới hạn',
};
/** Hình thức quy đổi giờ làm thêm. */
const OT_COMP = { pay: 'Trả tiền làm thêm giờ', comp: 'Nghỉ bù', both: 'Cả hai (một phần trả tiền, một phần nghỉ bù)', choice: 'Người lao động chọn' };
/** Các cấp duyệt bảng công sau khi chốt. */
const APPROVAL_LEVELS = { preparer: 'Người lập bảng', dept_head: 'Trưởng phòng', hcth: 'Phòng Hành chính - Tổng hợp', director: 'Giám đốc' };
/** Ký hiệu bảng công mặc định (Mẫu C01-HD, Thông tư 107/2017/TT-BTC; cơ quan chỉnh theo thực tế). */
const SYMBOL_DEFAULTS = {
  codes: { work: 'x', half: 'x/2', holiday: 'L', absent: 'V', incomplete: 'T', extra: 'NN', business: 'CT', leave: 'P', ongoing: '…' },
  types: { PN: 'P', OM: 'Ô', TS: 'TS', KL: 'K', CT: 'CT', NB: 'NB', VR: 'R', HT: 'H' },
  priority: { L: 1, TS: 2, 'Ô': 3, K: 4, P: 5, NB: 6, R: 7, H: 8, CT: 9, x: 10, 'x/2': 11, NN: 12, T: 13, V: 14, '…': 15 },
  marks: true, shift_code: false,
};
const SYMBOL_LABELS = {
  work: 'Làm việc đủ công', half: 'Làm việc nửa công (ca nửa ngày)', holiday: 'Nghỉ lễ, Tết', absent: 'Vắng không lý do', incomplete: 'Thiếu giờ vào/ra',
  extra: 'Làm việc ngày nghỉ', business: 'Công tác (loại chưa khai báo ký hiệu)', leave: 'Nghỉ (loại chưa khai báo ký hiệu)', ongoing: 'Đang trong ca',
};
const SETTING_DEFAULTS = {
  'attendance.allowed_ips': '',
  'attendance.punch_mode': 'ip',
  'attendance.gps_max_accuracy': 100,
  'attendance.ot_comp_policy': 'choice',
  'attendance.ot_both_comp_percent': 50,
  'attendance.ot_comp_hour_ratio': 1,
  'attendance.ot_rate_normal': 150,
  'attendance.ot_rate_weekend': 200,
  'attendance.ot_rate_holiday': 300,
  'attendance.ot_night_bonus': 30,
  'attendance.ot_night_day_extra': 20,
  'attendance.night_start': '22:00',
  'attendance.night_end': '06:00',
  'attendance.ot_limit_block': false,
  'attendance.ot_require_actual': false,
  'attendance.ot_actual_tolerance': 15,
  'attendance.correction_month_limit': 3,
  'attendance.approval_levels': ['preparer', 'dept_head', 'hcth', 'director'],
  'attendance.symbols': SYMBOL_DEFAULTS,
  'attendance.ot_month_limit': 40,
  'attendance.ot_year_limit': 200,
  'attendance.ot_day_limit': 12,
  'attendance.punch_dedupe_seconds': 60,
  'attendance.window_before': 180,
  'attendance.window_after': 360,
  'attendance.leave_excuses_whole_day': true,
};

const fmtD = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
const fmtN = (n) => String(E.round2(n)).replace('.', ',');

function makeService(ctx) {
  const { db, rbac, calendar, settings } = ctx;
  const setting = (k) => { const v = settings.get(k, SETTING_DEFAULTS[k]); return v === null || v === undefined ? SETTING_DEFAULTS[k] : v; };
  const num = (k) => Number(setting(k));

  // ------------------------------------------------------------ Người dùng & quyền
  const can = (u, p) => rbac.can(u, p);
  const canManage = (u) => can(u, PERM.manage);
  const canViewAll = (u) => canManage(u) || can(u, PERM.viewAll);
  const canSchedule = (u) => canManage(u) || can(u, PERM.schedule);
  const USER_SQL = `SELECT u.id, u.username, u.full_name, u.employee_code, u.department_id, u.manager_id, u.title, u.status, u.support_kind,
      u.sort_order, d.name AS department_name, d.sort_order AS dept_sort, p.level AS position_level
    FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id`;
  const ORDER = 'ORDER BY COALESCE(d.sort_order, 99), COALESCE(p.level, 9), u.sort_order, u.full_name';
  const userInfo = (id) => db.get(`${USER_SQL} WHERE u.id = ? AND u.deleted_at IS NULL`, id);
  const activeUsers = () => db.all(`${USER_SQL} WHERE u.deleted_at IS NULL AND u.status = 'active' AND lower(u.username) <> 'admin' ${ORDER}`);
  const nameOf = (id) => (id ? db.value('SELECT full_name FROM users WHERE id = ?', id) || '' : '');
  const isActive = (id) => !!db.get(`SELECT 1 FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL`, id);

  // ------------------------------------------------------------ Ca làm việc
  const getShift = (id) => db.get('SELECT * FROM att_shifts WHERE id = ? AND deleted_at IS NULL', id);
  const allShifts = (activeOnly = false) => db.all(`SELECT * FROM att_shifts WHERE deleted_at IS NULL ${activeOnly ? 'AND active = 1' : ''} ORDER BY sort_order, id`);
  const defaultShift = () => db.get('SELECT * FROM att_shifts WHERE deleted_at IS NULL AND active = 1 AND is_default = 1 ORDER BY id LIMIT 1')
    || db.get(`SELECT * FROM att_shifts WHERE deleted_at IS NULL AND code = 'HC'`);
  function decorateShift(s) {
    const g = E.shiftGeometry(s, '2026-01-05');
    return { ...s, label: E.shiftLabel(s), hours: g.hours, overnight: g.overnight };
  }

  // ------------------------------------------------------------ Nhóm phân ca
  const getGroup = (id) => db.get('SELECT * FROM att_groups WHERE id = ? AND deleted_at IS NULL', id);
  const groupMembers = (gid) => db.all(`SELECT m.user_id FROM att_group_members m JOIN users u ON u.id = m.user_id
                                         WHERE m.group_id = ? AND u.deleted_at IS NULL ORDER BY m.sort_order, u.full_name`, gid).map((r) => r.user_id);
  function canScheduleGroup(u, g) {
    if (!g) return false;
    if (canManage(u)) return true;
    if (!can(u, PERM.schedule)) return false;
    if (g.manager_id === u.id) return true;
    const mem = groupMembers(g.id);
    return mem.length > 0 && mem.every((id) => id !== u.id && rbac.manages(u, id));
  }
  function canViewGroup(u, g) {
    if (!g) return false;
    return canViewAll(u) || canScheduleGroup(u, g) || groupMembers(g.id).includes(u.id);
  }
  const visibleGroups = (u) => db.all('SELECT * FROM att_groups WHERE deleted_at IS NULL ORDER BY name').filter((g) => canViewGroup(u, g));
  const scheduleOnlyUsers = () => new Set(db.all(`SELECT DISTINCT m.user_id FROM att_group_members m JOIN att_groups g ON g.id = m.group_id
                                                   WHERE g.deleted_at IS NULL AND g.schedule_only = 1`).map((r) => r.user_id));

  /** Người dùng có được xem bảng công/chấm công của người khác không. */
  function canViewUser(u, uid) {
    uid = Number(uid);
    if (!uid) return false;
    if (uid === u.id || canViewAll(u) || rbac.manages(u, uid)) return true;
    if (can(u, PERM.schedule)) return visibleGroups(u).some((g) => canScheduleGroup(u, g) && groupMembers(g.id).includes(uid));
    return false;
  }
  /** Danh sách người trong phạm vi xem bảng công (không gồm chính mình nếu không quản lý ai). */
  function scopeUsers(u) {
    const all = activeUsers();
    if (canViewAll(u)) return all;
    const ids = new Set();
    for (const x of all) if (x.manager_id === u.id || (x.department_id && u.managedDeptIds.includes(x.department_id))) ids.add(x.id);
    if (can(u, PERM.schedule)) for (const g of visibleGroups(u)) if (canScheduleGroup(u, g)) groupMembers(g.id).forEach((id) => ids.add(id));
    if (!ids.size) return [];
    ids.add(u.id);
    return all.filter((x) => ids.has(x.id));
  }

  // ------------------------------------------------------------ Người duyệt
  /** Quản lý trực tiếp (ctx.rbac.directManagerOf) → lãnh đạo phụ trách → Giám đốc; người nộp là Giám đốc → HCTH. */
  function approverFor(userId) {
    const cands = [rbac.directManagerOf(userId), rbac.deptLeaderOf(userId), rbac.directorId()];
    for (const a of cands) if (a && a !== userId && isActive(a)) return a;
    const hr = rbac.usersWithPerm(PERM.manage, { exact: true }).filter((id) => id !== userId);
    return hr[0] || null;
  }

  // ------------------------------------------------------------ Chốt bảng công
  const monthOf = (date) => String(date).slice(0, 7);
  const sheetOf = (month) => db.get('SELECT * FROM att_timesheets WHERE month = ?', month);
  const isLocked = (month) => { const s = sheetOf(month); return !!s && ['locked', 'approved'].includes(s.status); };
  function assertOpen(date, what = 'thay đổi dữ liệu chấm công') {
    const m = monthOf(date);
    if (isLocked(m)) throw badRequest(`Bảng công tháng ${m.slice(5, 7)}/${m.slice(0, 4)} đã chốt — không thể ${what}. Liên hệ Phòng HCTH để mở lại.`);
  }

  // ------------------------------------------------------------ Nạp dữ liệu nghỉ phép (module Nghỉ phép – Công tác)
  function loadLeaves(userIds, from, to) {
    const out = new Map();
    if (!userIds.length) return out;
    const has = (ctx.modules || []).some((m) => m.id === 'timeoff');
    if (!has) return out;
    try {
      let hasTime = true;
      try { db.get('SELECT from_time FROM to_request_days LIMIT 1'); } catch (_) { hasTime = false; }
      const rows = db.all(`SELECT d.user_id, d.date, d.part, ${hasTime ? 'd.from_time, d.to_time, d.hours,' : ''} r.kind, r.type_code, r.type_name, r.id AS request_id, r.counts_as_working, r.paid
                           FROM to_request_days d JOIN to_requests r ON r.id = d.request_id
                           WHERE r.status = 'approved' AND r.deleted_at IS NULL AND d.date BETWEEN ? AND ?
                             AND d.user_id IN (${userIds.map(() => '?').join(',')})`, from, to, ...userIds);
      for (const r of rows) {
        const k = `${r.user_id}|${r.date}`;
        if (!out.has(k)) out.set(k, []);
        out.get(k).push({
          part: r.part, kind: r.kind === 'business' || r.counts_as_working ? 'business' : 'leave', type_code: r.type_code, type_name: r.type_name, request_id: r.request_id,
          paid: r.paid === 0 ? 0 : 1, ...(r.from_time && r.to_time ? { from_time: r.from_time, to_time: r.to_time, hours: r.hours } : {}),
        });
      }
    } catch (e) { console.error('[attendance] Không đọc được dữ liệu nghỉ phép:', e.message); }
    return out;
  }

  /**
   * Tính bản ghi ngày cho nhiều người trong khoảng [from, to].
   * Trả về Map userId → { days: [...], pendingCorrections: Set(date), ot: { approved, pending, byDate } }.
   */
  function computeRange(userIds, from, to, { nowStr = now() } = {}) {
    const result = new Map();
    userIds = [...new Set(userIds.map(Number).filter(Boolean))];
    if (!userIds.length) return result;
    const nowAbs = E.tsToAbs(nowStr);
    const lo = E.addDays(from, -1); const hi = E.addDays(to, 1);
    const IN = userIds.map(() => '?').join(',');
    const shifts = new Map(db.all('SELECT * FROM att_shifts').map((s) => [s.id, s])); // gồm ca đã xóa (giữ đúng bảng công cũ)
    const def = defaultShift();
    const hs = calendar.holidaySet();
    const holNames = new Map(db.all('SELECT date, name FROM holidays WHERE date BETWEEN ? AND ?', lo, hi).map((h) => [h.date, h.name]));
    const schedOnly = scheduleOnlyUsers();
    const sched = new Map(db.all(`SELECT * FROM att_schedules WHERE deleted_at IS NULL AND date BETWEEN ? AND ? AND user_id IN (${IN})`, lo, hi, ...userIds)
      .map((s) => [`${s.user_id}|${s.date}`, s]));
    const leaves = loadLeaves(userIds, lo, hi);
    const corr = new Map(); const pend = new Map();
    for (const c of db.all(`SELECT * FROM att_corrections WHERE deleted_at IS NULL AND status IN ('approved','pending') AND date BETWEEN ? AND ? AND user_id IN (${IN}) ORDER BY id`, lo, hi, ...userIds)) {
      const k = `${c.user_id}|${c.date}`;
      if (c.status === 'approved') corr.set(k, c); else pend.set(k, c);
    }
    const punches = new Map();
    for (const p of db.all(`SELECT id, user_id, ts, kind, source, ip FROM att_punches WHERE deleted_at IS NULL AND ts >= ? AND ts < ? AND user_id IN (${IN}) ORDER BY ts`,
      `${lo} 00:00:00`, `${E.addDays(hi, 1)} 00:00:00`, ...userIds)) {
      if (!punches.has(p.user_id)) punches.set(p.user_id, []);
      punches.get(p.user_id).push({ ...p, abs: E.tsToAbs(p.ts) });
    }
    const ot = new Map();
    for (const o of db.all(`SELECT * FROM att_overtime WHERE deleted_at IS NULL AND status IN ('approved','pending') AND date BETWEEN ? AND ? AND user_id IN (${IN})`, from, to, ...userIds)) {
      if (!ot.has(o.user_id)) ot.set(o.user_id, { approved: 0, pending: 0, byDate: {} });
      const x = ot.get(o.user_id);
      const h = otEffective(o).hours;
      x[o.status] += h;
      if (o.status === 'approved') x.byDate[o.date] = (x.byDate[o.date] || 0) + h;
    }
    const SYM = symbols();
    const before = Number(setting('attendance.window_before')) * 60;
    const after = Number(setting('attendance.window_after')) * 60;
    const wholeDayExcuse = !!setting('attendance.leave_excuses_whole_day');
    const dates = []; for (let d = lo; d <= hi; d = E.addDays(d, 1)) dates.push(d);

    for (const uid of userIds) {
      const plan = new Map();
      for (const d of dates) {
        const s = sched.get(`${uid}|${d}`);
        let shift = null; let source = null; let isOff = false; let schedStatus = null;
        if (s) {
          schedStatus = s.status;
          if (s.is_off || !s.shift_id) isOff = true; else { shift = shifts.get(s.shift_id) || null; source = 'schedule'; }
        } else if (!schedOnly.has(uid) && def && calendar.isWorkingDay(d, hs)) { shift = def; source = 'default'; }
        plan.set(d, { shift, source, isOff, schedStatus });
      }
      const slots = dates.filter((d) => plan.get(d).shift).map((d) => { const g = E.shiftGeometry(plan.get(d).shift, d); return { key: d, start: g.start, end: g.end }; });
      const { byKey, unassigned } = E.assignPunches(slots, punches.get(uid) || [], { before, after });
      const extraByDate = new Map();
      for (const p of unassigned) { const d = p.ts.slice(0, 10); if (!extraByDate.has(d)) extraByDate.set(d, []); extraByDate.get(d).push(p); }
      const days = [];
      for (let d = from; d <= to; d = E.addDays(d, 1)) {
        const pl = plan.get(d);
        const k = `${uid}|${d}`;
        const rec = E.evaluateDay({
          date: d, shift: pl.shift, source: pl.source, isOff: pl.isOff, holiday: holNames.get(d) || null,
          leaves: leaves.get(k) || [], correction: corr.get(k) || null,
          punches: pl.shift ? (byKey.get(d) || []) : (extraByDate.get(d) || []), nowAbs, wholeDayExcuse,
        });
        rec.schedule_status = pl.schedStatus;
        if (pl.shift && extraByDate.has(d)) rec.extra_punches = extraByDate.get(d).map((p) => p.ts);
        const pc = pend.get(k);
        rec.pending_correction_id = pc ? pc.id : null;
        const o = ot.get(uid);
        rec.ot_hours = o && o.byDate[d] ? E.round2(o.byDate[d]) : 0;
        rec.code = E.symbolCode(rec, SYM);
        days.push(rec);
      }
      const o = ot.get(uid) || { approved: 0, pending: 0 };
      result.set(uid, { days, ot: { approved: E.round2(o.approved), pending: E.round2(o.pending) } });
    }
    return result;
  }

  function monthRange(month) {
    if (!/^\d{4}-\d{2}$/.test(String(month || ''))) month = today().slice(0, 7);
    const days = E.monthDays(month);
    return { month, from: days[0], to: days[days.length - 1] };
  }
  /** Bảng công tháng cho một người: ngày + tổng hợp. */
  function monthFor(uid, month) {
    const { from, to } = monthRange(month);
    const r = computeRange([uid], from, to).get(Number(uid)) || { days: [], ot: { approved: 0, pending: 0 } };
    return { days: r.days, summary: E.summarize(r.days, { otApproved: r.ot.approved, otPending: r.ot.pending }) };
  }

  /** Ca hiện tại (để chấm công trên web): ca hôm qua qua đêm chưa kết thúc, hoặc ca hôm nay. */
  function currentShiftState(uid) {
    const nowStr = now(); const td = nowStr.slice(0, 10);
    const r = computeRange([uid], E.addDays(td, -1), td, { nowStr }).get(Number(uid));
    const nowAbs = E.tsToAbs(nowStr);
    const after = Number(setting('attendance.window_after')) * 60;
    const [y, t] = r.days;
    let cur = t;
    if (y.shift) {
      const g = E.shiftGeometry(y.shift, y.date);
      if (g.overnight && nowAbs <= g.end + after && !(t.shift && nowAbs >= E.shiftGeometry(t.shift, t.date).start - Number(setting('attendance.window_before')) * 60 && y.check_out)) cur = y;
    }
    return { now: nowStr, day: cur, today: t };
  }

  /** Chuẩn hóa tổng hợp tháng của danh sách người dùng (bảng công). */
  function timesheet(users, month) {
    const { from, to } = monthRange(month);
    const map = computeRange(users.map((u) => u.id), from, to);
    return users.map((u) => {
      const r = map.get(u.id) || { days: [], ot: { approved: 0, pending: 0 } };
      return { user: u, days: r.days, summary: E.summarize(r.days, { otApproved: r.ot.approved, otPending: r.ot.pending }) };
    });
  }

  // ------------------------------------------------------------ Làm thêm giờ
  /** Số giờ làm thêm (khung giờ HH:MM–HH:MM, qua đêm nếu giờ kết thúc ≤ giờ bắt đầu). */
  function otHours(start, end) {
    const s = E.hmToMin(start); let e = E.hmToMin(end);
    if (e <= s) e += 1440;
    return E.round2((e - s) / 60);
  }
  /** Cảnh báo giới hạn làm thêm giờ (NĐ 145/2020/NĐ-CP Điều 60, 62 — cấu hình được). */
  function otWarnings(uid, date, hours, { excludeId = 0 } = {}) {
    const mLimit = Number(setting('attendance.ot_month_limit')); const yLimit = Number(setting('attendance.ot_year_limit'));
    const dLimit = Number(setting('attendance.ot_day_limit'));
    const sum = (where, ...p) => Number(db.value(`SELECT COALESCE(SUM(hours), 0) FROM att_overtime WHERE deleted_at IS NULL AND status IN ('approved','pending')
                                                   AND user_id = ? AND id <> ? AND ${where}`, uid, excludeId || 0, ...p)) || 0;
    const month = sum('substr(date, 1, 7) = ?', date.slice(0, 7)) + hours;
    const year = sum('substr(date, 1, 4) = ?', date.slice(0, 4)) + hours;
    const sameDay = sum('date = ?', date) + hours;
    const day = computeRange([uid], date, date).get(Number(uid)).days[0];
    const normal = day && day.shift && !['leave', 'business', 'leave_business'].includes(day.status) ? day.hours_expected : 0;
    const warnings = [];
    if (mLimit > 0 && month > mLimit + 1e-9) warnings.push(`Tổng giờ làm thêm tháng ${date.slice(5, 7)}/${date.slice(0, 4)} sẽ là ${fmtN(month)} giờ — vượt giới hạn ${mLimit} giờ/tháng (NĐ 145/2020/NĐ-CP, Điều 60).`);
    if (yLimit > 0 && year > yLimit + 1e-9) warnings.push(`Tổng giờ làm thêm năm ${date.slice(0, 4)} sẽ là ${fmtN(year)} giờ — vượt giới hạn ${yLimit} giờ/năm (NĐ 145/2020/NĐ-CP, Điều 60; trên 200 đến 300 giờ chỉ áp dụng trường hợp Điều 61 và phải thông báo Sở Nội vụ theo Điều 62).`);
    if (dLimit > 0 && normal + sameDay > dLimit + 1e-9) warnings.push(`Ngày ${fmtD(date)}: giờ làm việc bình thường (${fmtN(normal)} giờ) + làm thêm (${fmtN(sameDay)} giờ) = ${fmtN(normal + sameDay)} giờ — vượt ${dLimit} giờ/ngày (NĐ 145/2020/NĐ-CP, Điều 60).`);
    return { warnings, month: E.round2(month), year: E.round2(year), day: E.round2(normal + sameDay), limits: { month: mLimit, year: yLimit, day: dLimit } };
  }

  // ------------------------------------------------------------ Lịch sử đề xuất
  function hist(entity, id, userId, action, text) {
    db.run('INSERT INTO att_history (entity, entity_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?, ?)', entity, id, userId, action, text, now());
  }
  const historyOf = (entity, id) => db.all(`SELECT h.*, u.full_name AS user_name FROM att_history h LEFT JOIN users u ON u.id = h.user_id
                                             WHERE h.entity = ? AND h.entity_id = ? ORDER BY h.id`, entity, id);

  // ------------------------------------------------------------ Ký hiệu bảng công
  /** Cấu hình ký hiệu (gộp với mặc định). */
  function symbols() {
    const v = setting('attendance.symbols') || {};
    return {
      codes: { ...SYMBOL_DEFAULTS.codes, ...(v.codes || {}) }, types: { ...SYMBOL_DEFAULTS.types, ...(v.types || {}) },
      priority: { ...SYMBOL_DEFAULTS.priority, ...(v.priority || {}) },
      marks: v.marks === undefined ? SYMBOL_DEFAULTS.marks : !!v.marks, shift_code: v.shift_code === undefined ? SYMBOL_DEFAULTS.shift_code : !!v.shift_code,
    };
  }
  /** Danh sách ký hiệu đang dùng (để in chú giải): [{ code, label }]. */
  function symbolLegend() {
    const S = symbols();
    const out = new Map();
    let types = [];
    try { types = db.all('SELECT code, name FROM to_types WHERE deleted_at IS NULL ORDER BY sort_order, id'); } catch (_) { types = []; }
    // Ký hiệu theo loại nghỉ trước (tên cụ thể), sau đó ký hiệu chung
    for (const t of types) { const c = S.types[t.code]; if (c && !out.has(c)) out.set(c, t.name); }
    for (const [k, c] of Object.entries(S.codes)) if (c && !out.has(c)) out.set(c, SYMBOL_LABELS[k] || k);
    return [...out.entries()].map(([code, label]) => ({ code, label, priority: S.priority[code] ?? 50 })).sort((a, b) => a.priority - b.priority);
  }

  // ------------------------------------------------------------ Làm thêm giờ: hệ số, quy đổi
  /** Loại ngày cho làm thêm: holiday (ngày lễ, Tết) | weekend (ngày nghỉ hằng tuần) | normal; ngày đi làm bù (makeup) tính ngày thường. */
  function dayTypeFn() {
    let rows;
    try { rows = db.all(`SELECT date, COALESCE(kind, 'holiday') AS kind FROM holidays`); } catch (_) { rows = db.all('SELECT date, \'holiday\' AS kind FROM holidays'); }
    const hol = new Set(rows.filter((r) => r.kind !== 'makeup').map((r) => r.date));
    const makeup = new Set(rows.filter((r) => r.kind === 'makeup').map((r) => r.date));
    const hs = calendar.holidaySet();
    return (d) => (hol.has(d) ? 'holiday' : makeup.has(d) ? 'normal' : calendar.isWorkingDay(d, hs) ? 'normal' : 'weekend');
  }
  const dayTypeOf = (d) => dayTypeFn()(d);
  /** Hệ số làm thêm (%), cấu hình theo BLLĐ 2019 Điều 98 / NĐ 145/2020/NĐ-CP Điều 55, 57. */
  function otRates() {
    return {
      normal: num('attendance.ot_rate_normal'), weekend: num('attendance.ot_rate_weekend'), holiday: num('attendance.ot_rate_holiday'),
      night_bonus: num('attendance.ot_night_bonus'), night_day_extra: num('attendance.ot_night_day_extra'),
      night_start: String(setting('attendance.night_start')), night_end: String(setting('attendance.night_end')),
    };
  }
  /** Hệ số giờ làm thêm ban đêm theo loại ngày: hệ số ngày + phụ cấp đêm + % × hệ số ngày (VD 150 + 30 + 20% × 150 = 210%). */
  const nightFactor = (R, t) => R[t] + R.night_bonus + (R.night_day_extra * R[t]) / 100;
  /** Giờ làm thêm hiệu lực: giờ thực tế đã xác nhận (nếu có) hoặc giờ đăng ký. */
  function otEffective(o) {
    const confirmed = o.actual_status === 'confirmed' && o.actual_start && o.actual_end;
    return confirmed ? { start: o.actual_start, end: o.actual_end, hours: Number(o.actual_hours) || otHours(o.actual_start, o.actual_end), confirmed: true }
      : { start: o.start_time, end: o.end_time, hours: Number(o.hours) || 0, confirmed: false };
  }
  /** Tỷ lệ trả tiền (0..1) theo hình thức quy đổi của đăng ký. */
  function payShare(o) {
    const mode = o.comp_mode || 'pay';
    if (mode === 'comp') return 0;
    if (mode === 'both') return Math.max(0, Math.min(1, 1 - num('attendance.ot_both_comp_percent') / 100));
    if (mode === 'choice') return o.comp_choice === 'comp' ? 0 : 1;
    return 1;
  }
  /**
   * Tính một đăng ký làm thêm: tách giờ theo loại ngày / ban đêm, phần trả tiền, phần nghỉ bù, giờ quy đổi theo hệ số.
   * Trả về { hours, split, pay_share, pay: {normal,weekend,holiday,night}, weighted, comp_hours, confirmed }.
   */
  function otCompute(o, dt = null) {
    const ef = otEffective(o);
    const R = otRates();
    const split = E.otSplit(o.date, ef.start, ef.end, dt || dayTypeFn(), { nightStart: R.night_start, nightEnd: R.night_end });
    const share = payShare(o);
    const pay = {
      normal: E.round2(split.day.normal * share), weekend: E.round2(split.day.weekend * share), holiday: E.round2(split.day.holiday * share), night: E.round2(split.night_total * share),
    };
    let weighted = 0;
    for (const t of ['normal', 'weekend', 'holiday']) weighted += split.day[t] * R[t] / 100 + split.night[t] * nightFactor(R, t) / 100;
    weighted = E.round2(weighted * share);
    const comp = E.round2(split.hours * (1 - share) * num('attendance.ot_comp_hour_ratio'));
    return { hours: split.hours, split, pay_share: share, pay, weighted, comp_hours: comp, confirmed: ef.confirmed, start: ef.start, end: ef.end };
  }
  /**
   * Đồng bộ quỹ nghỉ bù của module Nghỉ phép theo đăng ký làm thêm (đã duyệt): phần giờ chọn nghỉ bù → ctx.timeoffService.upsertCompGrant;
   * đăng ký bị hủy / thu hồi / không còn giờ nghỉ bù → thu hồi. Khi cấu hình “chỉ tính giờ thực tế đã xác nhận”, chỉ cộng sau khi xác nhận.
   */
  function syncComp(o, actorId = null) {
    const to = ctx.timeoffService;
    if (!to || typeof to.upsertCompGrant !== 'function') return null;
    const active = o.status === 'approved' && (!setting('attendance.ot_require_actual') || o.actual_status === 'confirmed');
    const c = active ? otCompute(o) : null;
    if (!c || !c.comp_hours) {
      to.revokeCompGrant('overtime', o.id, actorId, o.status !== 'approved' ? 'Đăng ký làm thêm giờ không còn hiệu lực' : 'Không còn giờ quy đổi nghỉ bù');
      db.run('UPDATE att_overtime SET comp_hours = 0, comp_grant_id = NULL WHERE id = ?', o.id);
      return null;
    }
    const g = to.upsertCompGrant({ userId: o.user_id, sourceType: 'overtime', sourceId: o.id, workDate: o.date, hours: c.comp_hours, actorId,
      note: `Làm thêm ${o.date.split('-').reverse().join('/')} ${c.start}–${c.end}${c.confirmed ? ' (giờ thực tế đã xác nhận)' : ''}` });
    db.run('UPDATE att_overtime SET comp_hours = ?, comp_grant_id = ? WHERE id = ?', c.comp_hours, g ? g.grant_id : null, o.id);
    return g;
  }

  // ------------------------------------------------------------ Chấm công di động theo vị trí
  const locations = (activeOnly = true) => db.all(`SELECT * FROM att_locations WHERE deleted_at IS NULL ${activeOnly ? 'AND active = 1' : ''} ORDER BY name`);
  /** Chính sách chấm công áp dụng cho một người: riêng từng người > theo nhóm phân ca > mặc định toàn cơ quan. */
  function policyFor(userId) {
    const user = db.get(`SELECT * FROM att_punch_policies WHERE deleted_at IS NULL AND scope = 'user' AND target_id = ?`, userId);
    const grp = user ? null : db.get(`SELECT p.*, g.name AS group_name FROM att_punch_policies p JOIN att_groups g ON g.id = p.target_id AND g.deleted_at IS NULL
                                       JOIN att_group_members m ON m.group_id = g.id AND m.user_id = ?
                                       WHERE p.deleted_at IS NULL AND p.scope = 'group' ORDER BY p.id LIMIT 1`, userId);
    const p = user || grp;
    const mode = p ? p.mode : String(setting('attendance.punch_mode') || 'ip');
    const ids = p && p.location_ids ? JSON.parse(p.location_ids) : [];
    const locs = locations().filter((l) => !ids.length || ids.includes(l.id));
    return {
      mode: PUNCH_MODES[mode] ? mode : 'ip', mode_label: PUNCH_MODES[mode] || mode,
      source: user ? 'user' : grp ? 'group' : 'default', source_label: user ? 'Áp dụng riêng cho bạn' : grp ? `Theo nhóm “${grp.group_name}”` : 'Mặc định toàn cơ quan',
      locations: locs.map((l) => ({ id: l.id, name: l.name, lat: l.lat, lng: l.lng, radius: l.radius, address: l.address })),
    };
  }
  /**
   * Kiểm tra một lần chấm công: ip (dải IP), geo { lat, lng, accuracy } (vị trí trình duyệt). Trả về
   * { ok, method, ip_ok, gps: { ok, location, distance, accuracy } | null, message }.
   */
  function checkPunch(userId, ip, geo) {
    const pol = policyFor(userId);
    const allowed = String(setting('attendance.allowed_ips') || '');
    const ipOk = E.ipAllowed(ip, allowed);
    let gps = null;
    if (geo && Number.isFinite(Number(geo.lat)) && Number.isFinite(Number(geo.lng))) {
      const lat = Number(geo.lat); const lng = Number(geo.lng); const acc = Number(geo.accuracy) || 0;
      const maxAcc = num('attendance.gps_max_accuracy');
      let best = null;
      for (const l of pol.locations) {
        const d = E.geoDistance(lat, lng, l.lat, l.lng);
        if (!best || d - l.radius < best.d - best.l.radius) best = { l, d };
      }
      const inside = !!best && best.d <= best.l.radius;
      const accOk = !maxAcc || acc <= maxAcc;
      gps = { ok: inside && accOk, lat, lng, accuracy: acc, location: best ? { id: best.l.id, name: best.l.name, radius: best.l.radius } : null, distance: best ? Math.round(best.d) : null, accuracy_ok: accOk };
    }
    const gpsOk = !!(gps && gps.ok);
    let ok; let method;
    switch (pol.mode) {
      case 'none': ok = true; method = 'none'; break;
      case 'gps': ok = gpsOk; method = 'gps'; break;
      case 'ip_or_gps': ok = ipOk || gpsOk; method = ipOk ? 'ip' : 'gps'; break;
      case 'ip_and_gps': ok = ipOk && gpsOk; method = 'ip_gps'; break;
      default: ok = ipOk; method = 'ip';
    }
    let message = null;
    if (!ok) {
      const parts = [];
      if (['ip', 'ip_and_gps'].includes(pol.mode) || (pol.mode === 'ip_or_gps' && !gps)) if (!ipOk) parts.push(`địa chỉ IP ${ip} không thuộc dải mạng cơ quan`);
      if (['gps', 'ip_or_gps', 'ip_and_gps'].includes(pol.mode)) {
        if (!pol.locations.length) parts.push('chưa khai báo địa điểm chấm công');
        else if (!gps) parts.push('chưa lấy được vị trí của thiết bị (cho phép trình duyệt truy cập vị trí rồi thử lại)');
        else if (!gps.accuracy_ok) parts.push(`vị trí chưa đủ chính xác (sai số ${Math.round(gps.accuracy)} m, yêu cầu không quá ${num('attendance.gps_max_accuracy')} m); ra chỗ thoáng hoặc bật định vị chính xác`);
        else parts.push(`bạn đang cách ${gps.location ? `“${gps.location.name}”` : 'địa điểm chấm công'} khoảng ${gps.distance} m (bán kính cho phép ${gps.location ? gps.location.radius : 0} m)`);
      }
      message = `Không chấm công được (${pol.mode_label.toLowerCase()}): ${parts.join('; ')}. Nếu đang làm việc ngoài cơ quan, hãy dùng “Tự đề xuất chấm công”.`;
    }
    return { ok, method, ip_ok: ipOk, gps, message, policy: pol };
  }

  // ------------------------------------------------------------ Khóa phân ca, không sẵn sàng
  /** Khoảng khóa phân ca áp dụng cho ngày (nhóm cụ thể hoặc toàn cơ quan). */
  const scheduleLockOf = (date, groupId = null) => db.get(`SELECT * FROM att_schedule_locks WHERE deleted_at IS NULL AND ? BETWEEN from_date AND to_date
                                                           AND (group_id IS NULL OR group_id = ?) ORDER BY id LIMIT 1`, date, groupId || 0);
  function assertScheduleOpen(date, groupId, what = 'phân ca') {
    const l = scheduleLockOf(date, groupId);
    if (l) throw badRequest(`Lịch làm việc từ ${fmtD(l.from_date)} đến ${fmtD(l.to_date)} đã khóa${l.reason ? ` (${l.reason})` : ''}, không thể ${what} ngày ${fmtD(date)}. Người phụ trách phân ca mở khóa nếu cần.`);
  }
  /** Khai báo không sẵn sàng của các người trong khoảng ngày. */
  const unavailableIn = (userIds, from, to) => (userIds.length ? db.all(`SELECT * FROM att_unavailability WHERE deleted_at IS NULL AND from_date <= ? AND to_date >= ?
                                                                        AND user_id IN (${userIds.map(() => '?').join(',')}) ORDER BY from_date`, to, from, ...userIds) : []);

  // ------------------------------------------------------------ Duyệt bảng công nhiều cấp
  function approvalLevels() {
    const v = setting('attendance.approval_levels');
    const list = (Array.isArray(v) ? v : []).filter((k) => APPROVAL_LEVELS[k]);
    return [...new Set(list)];
  }
  /** Các phòng có nhân sự trong bảng công (cấp Trưởng phòng duyệt theo từng phòng). */
  function sheetDepartments() {
    return db.all(`SELECT d.id, d.name, d.head_user_id, d.deputy_user_id, d.sort_order FROM departments d WHERE d.deleted_at IS NULL
                   AND EXISTS (SELECT 1 FROM users u WHERE u.department_id = d.id AND u.deleted_at IS NULL AND u.status = 'active' AND lower(u.username) <> 'admin')
                   ORDER BY d.sort_order, d.name`);
  }
  /** Trạng thái duyệt bảng công tháng: từng cấp (đã xong / đang chờ / chưa đến), người được duyệt cấp hiện tại. */
  function approvalState(month, user = null) {
    const sheet = sheetOf(month);
    const levels = approvalLevels();
    const rows = sheet ? db.all(`SELECT a.*, u.full_name FROM att_sheet_approvals a LEFT JOIN users u ON u.id = a.user_id WHERE a.month = ? AND a.revoked_at IS NULL ORDER BY a.id`, month) : [];
    const depts = levels.includes('dept_head') ? sheetDepartments() : [];
    const out = [];
    let current = null;
    for (const k of levels) {
      const mine = rows.filter((x) => x.level === k);
      let done;
      let deptList = null;
      if (k === 'dept_head') {
        deptList = depts.map((d) => {
          const a = mine.find((x) => x.department_id === d.id);
          return { id: d.id, name: d.name, head_id: d.head_user_id || d.deputy_user_id || null, head_name: nameOf(d.head_user_id || d.deputy_user_id), approved_by: a ? a.full_name : null, approved_at: a ? a.created_at : null, note: a ? a.note : null };
        });
        done = deptList.every((d) => d.approved_at);
      } else done = mine.length > 0;
      const st = !sheet || sheet.status === 'open' ? 'waiting' : done ? 'done' : (current ? 'waiting' : 'current');
      if (st === 'current') current = k;
      out.push({ key: k, label: APPROVAL_LEVELS[k], status: st, approvals: mine.map((x) => ({ user_id: x.user_id, full_name: x.full_name, department_id: x.department_id, note: x.note, created_at: x.created_at })), departments: deptList });
    }
    const can = { approve: false, departments: [] };
    if (user && sheet && sheet.status === 'locked' && current) {
      const deptsCan = current === 'dept_head' ? (out.find((x) => x.key === 'dept_head').departments || []).filter((d) => !d.approved_at && canApproveDept(user, d)) : [];
      can.approve = current === 'dept_head' ? deptsCan.length > 0 : canApproveLevel(user, current, sheet);
      can.departments = deptsCan.map((d) => d.id);
      can.reject = can.approve;
    }
    return { month, status: sheet ? sheet.status : 'open', levels: out, current, can };
  }
  function canApproveDept(user, d) {
    if (d.head_id === user.id) return true;
    const dep = db.get('SELECT head_user_id, deputy_user_id FROM departments WHERE id = ?', d.id) || {};
    if (dep.head_user_id === user.id || dep.deputy_user_id === user.id) return true;
    // Phòng chưa có trưởng/phó: Phòng HCTH (quyền quản lý chấm công) duyệt thay
    return !d.head_id && canManage(user);
  }
  function canApproveLevel(user, level, sheet) {
    if (level === 'preparer') return sheet.locked_by === user.id || canManage(user);
    if (level === 'hcth') return canManage(user);
    if (level === 'director') return rbac.directorId() === user.id || rbac.isAdmin(user);
    return false;
  }
  /** Người cần duyệt ở cấp hiện tại (để gửi thông báo). */
  function approversOf(month) {
    const st = approvalState(month);
    if (!st.current) return [];
    if (st.current === 'dept_head') return [...new Set((st.levels.find((x) => x.key === 'dept_head').departments || []).filter((d) => !d.approved_at && d.head_id).map((d) => d.head_id))];
    if (st.current === 'director') return [rbac.directorId()].filter(Boolean);
    if (st.current === 'preparer') { const s = sheetOf(month); return [s && s.locked_by].filter(Boolean); }
    return rbac.usersWithPerm(PERM.manage, { exact: true });
  }

  // ------------------------------------------------------------ Tổng hợp tháng cho module Lương
  /**
   * monthSummary(ym) → { ym, status: 'approved'|'locked'|'open', rows: [{ user_id, standard_days, work_days, paid_leave_days, unpaid_leave_days,
   *   ot_hours: { normal, weekend, holiday, night }, ot_hours_weighted, late_count, late_minutes, ot_comp_hours }] }.
   * Bảng đã chốt/duyệt: dùng số liệu chốt (snapshot) để ổn định; chưa chốt: tính trực tiếp. Giờ làm thêm chỉ gồm phần TRẢ TIỀN
   * (phần chọn nghỉ bù chuyển sang quỹ nghỉ bù, ghi ở ot_comp_hours); giờ thực tế đã xác nhận được ưu tiên.
   */
  function monthSummary(ym) {
    const { month, from, to } = monthRange(ym);
    const sheet = sheetOf(month);
    const status = sheet ? sheet.status : 'open';
    if (sheet && status !== 'open' && sheet.snapshot) {
      try {
        const snap = JSON.parse(sheet.snapshot);
        if (Array.isArray(snap) && snap.length && snap[0].payroll) return { ym: month, status, rows: snap.map((x) => x.payroll) };
      } catch (_) { /* tính lại */ }
    }
    return { ym: month, status, rows: payrollRows(activeUsers(), month, from, to) };
  }
  function payrollRows(users, month, from, to) {
    if (!from) ({ from, to } = monthRange(month));
    const sheets = timesheet(users, month);
    const ids = users.map((u) => u.id);
    const ots = ids.length ? db.all(`SELECT * FROM att_overtime WHERE deleted_at IS NULL AND status = 'approved' AND date BETWEEN ? AND ? AND user_id IN (${ids.map(() => '?').join(',')})`, from, to, ...ids) : [];
    const requireActual = !!setting('attendance.ot_require_actual');
    const dt = dayTypeFn();
    const otBy = new Map();
    for (const o of ots) {
      if (requireActual && o.actual_status !== 'confirmed') continue;
      const c = otCompute(o, dt);
      const x = otBy.get(o.user_id) || { normal: 0, weekend: 0, holiday: 0, night: 0, weighted: 0, comp: 0 };
      x.normal += c.pay.normal; x.weekend += c.pay.weekend; x.holiday += c.pay.holiday; x.night += c.pay.night; x.weighted += c.weighted; x.comp += c.comp_hours;
      otBy.set(o.user_id, x);
    }
    return sheets.map((r) => {
      const s = r.summary;
      const o = otBy.get(r.user.id) || { normal: 0, weekend: 0, holiday: 0, night: 0, weighted: 0, comp: 0 };
      return {
        user_id: r.user.id, standard_days: s.units_standard, work_days: s.units_actual,
        paid_leave_days: E.round2(s.units_leave - s.units_leave_unpaid), unpaid_leave_days: s.units_leave_unpaid,
        ot_hours: { normal: E.round2(o.normal), weekend: E.round2(o.weekend), holiday: E.round2(o.holiday), night: E.round2(o.night) },
        ot_hours_weighted: E.round2(o.weighted), late_count: s.late_under30 + s.late_over30, late_minutes: s.late_minutes,
        ot_comp_hours: E.round2(o.comp), business_days: s.units_business, absent_days: s.absent_days,
      };
    });
  }

  // ------------------------------------------------------------ Liên thông KPI
  function latenessViolations(uid, from, to) {
    if (!E.isDate(from) || !E.isDate(to) || from > to) return [];
    const r = computeRange([uid], from, to).get(Number(uid));
    return r ? E.latenessOf(r.days) : [];
  }

  return {
    PERM, REQ_STATUS, CORR_KINDS, DAY_STATUS, SETTING_DEFAULTS, PUNCH_MODES, OT_COMP, APPROVAL_LEVELS, SYMBOL_DEFAULTS, SYMBOL_LABELS, E, fmtD, fmtN, setting, num,
    symbols, symbolLegend, dayTypeOf, dayTypeFn, otRates, nightFactor, otEffective, payShare, otCompute, syncComp,
    locations, policyFor, checkPunch, scheduleLockOf, assertScheduleOpen, unavailableIn,
    approvalLevels, sheetDepartments, approvalState, canApproveDept, canApproveLevel, approversOf, monthSummary, payrollRows,
    can, canManage, canViewAll, canSchedule, userInfo, activeUsers, nameOf, isActive,
    getShift, allShifts, defaultShift, decorateShift, getGroup, groupMembers, canScheduleGroup, canViewGroup, visibleGroups, scheduleOnlyUsers,
    canViewUser, scopeUsers, approverFor, monthOf, sheetOf, isLocked, assertOpen,
    computeRange, monthRange, monthFor, currentShiftState, timesheet, otHours, otWarnings, hist, historyOf, latenessViolations,
    badRequest, forbidden, notFound,
  };
}

module.exports = { makeService, PERM, REQ_STATUS, CORR_KINDS, DAY_STATUS, SETTING_DEFAULTS, PUNCH_MODES, OT_COMP, APPROVAL_LEVELS, SYMBOL_DEFAULTS, SYMBOL_LABELS };
