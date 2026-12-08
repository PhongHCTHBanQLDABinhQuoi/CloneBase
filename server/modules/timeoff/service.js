'use strict';
/**
 * Nghiệp vụ module NGHỈ PHÉP – CÔNG TÁC:
 *  - tính số ngày theo nửa buổi (trừ T7, CN, ngày lễ qua ctx.calendar); nghỉ theo giờ (quy đổi giờ sang ngày theo giờ chuẩn/ngày)
 *  - kiểm tra thời hạn nộp trước / nghỉ đột xuất (chặn hoặc chỉ cảnh báo theo loại), trùng đơn, số đơn tối đa/tháng, giấy tờ đính kèm
 *  - xác định người duyệt theo Hướng dẫn chấm điểm (QĐ 09/QĐ-BQLDA-HCTH, Điều 4 khoản 1.a(ii), (iv))
 *  - các quỹ: phép tồn năm trước (có hạn dùng), phép năm (cấp đầu năm hoặc cộng dồn hằng tháng — BLLĐ 2019 Điều 113–114,
 *    NĐ 145/2020/NĐ-CP Điều 66), nghỉ bù (từ giờ làm thêm chọn hình thức nghỉ bù — module Chấm công);
 *    thứ tự trừ cấu hình được, phân bổ lưu theo từng đơn (to_allocations), hủy đơn hoàn đúng quỹ
 *  - nhật ký biến động phép (to_ledger); khóa đơn theo kỳ đã chốt bảng công (att_timesheets)
 */
const { badRequest, forbidden, notFound, conflict, now, today } = require('../../core/http');

const PERM = { manage: 'timeoff.manage', viewAll: 'timeoff.view_all', period: 'timeoff.period_override' };
const PARTS = { full: 'Cả ngày', am: 'Buổi sáng', pm: 'Buổi chiều' };
const STATUS = { pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Không duyệt', cancelled: 'Đã hủy' };
const RULES = {
  duration: 'Theo thời lượng: đến nửa buổi do Phụ trách phòng; 01 ngày do Lãnh đạo Ban phụ trách; trên 01 ngày do Giám đốc',
  dept_head: 'Phụ trách phòng',
  leader: 'Lãnh đạo Ban phụ trách phòng',
  director: 'Giám đốc',
  user: 'Người duyệt chỉ định',
};
const LEVEL_NAME = { head: 'Phụ trách phòng', leader: 'Lãnh đạo Ban phụ trách', director: 'Giám đốc', user: 'Người duyệt chỉ định', self: 'Giám đốc tự đăng ký' };
const KINDS = { leave: 'Nghỉ', business: 'Công tác / đi họp ngoài cơ quan' };
const FUNDS = { carried: 'Phép tồn năm trước', annual: 'Phép năm', comp: 'Nghỉ bù' };
const FUND_MODES = { none: 'Không trừ quỹ phép', pool: 'Trừ quỹ phép theo thứ tự cấu hình', comp: 'Chỉ trừ quỹ nghỉ bù' };
const LEDGER_KINDS = {
  grant: 'Cấp phép năm', accrual: 'Cộng dồn phép hằng tháng', deduct: 'Trừ phép (đơn được duyệt)', refund: 'Hoàn phép (hủy đơn đã duyệt)',
  adjust: 'Điều chỉnh quỹ phép', carry: 'Kết chuyển phép tồn sang năm sau', expire: 'Phép tồn năm trước hết hạn',
  comp_grant: 'Cộng nghỉ bù từ làm thêm giờ', comp_adjust: 'Điều chỉnh nghỉ bù', comp_revoke: 'Thu hồi nghỉ bù', comp_expire: 'Nghỉ bù hết hạn',
};
const DEFAULT_ORDER = ['carried', 'annual', 'comp'];
/** Cấu hình mặc định (khóa settings 'timeoff.<tên>'). Căn cứ ghi tại giao diện cấu hình. */
const SETTING_DEFAULTS = {
  annual_base: 12, seniority_step_years: 5, urgent_late_days: 3, carry_expiry: '',
  hours_per_day: 8, hour_rounding: 30, work_start: '07:30', work_end: '17:00', break_start: '11:30', break_end: '13:00',
  accrual_mode: 'annual', carry_max: null, deduct_order: DEFAULT_ORDER, comp_expiry_months: 6,
};

const rd = (n) => Math.round((Number(n) || 0) * 1e6) / 1e6;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const fmtD = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
const fmtN = (n) => String(Math.round((Number(n) || 0) * 1000) / 1000).replace('.', ',');
const fmtH = (h) => { const m = Math.round((Number(h) || 0) * 60); const hh = Math.floor(m / 60); const mm = m % 60; return mm ? `${hh} giờ ${mm} phút` : `${hh} giờ`; };
const hmToMin = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const isHM = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ''));
const overlap = (a1, a2, b1, b2) => Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));
/** Phạm vi ủy quyền dùng cho module này (ctx.delegation). */
const DL_SCOPE = 'timeoff';

/** Hạn dùng phép tồn năm trước dạng 'DD/MM' (VD '31/03') → { d, m } hoặc null (không giới hạn). */
function parseExpiry(s) {
  const m = /^\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*$/.exec(String(s || ''));
  if (!m) return null;
  const d = Number(m[1]); const mo = Number(m[2]);
  if (mo < 1 || mo > 12 || d < 1) return null;
  const max = new Date(2001, mo, 0).getDate(); // năm không nhuận
  if (d > max && !(mo === 2 && d === 29)) return null;
  return { d, m: mo };
}

function makeService(ctx) {
  const { db, rbac, calendar, settings } = ctx;
  const cfg = (k) => { const v = settings.get(`timeoff.${k}`, SETTING_DEFAULTS[k]); return v === undefined ? SETTING_DEFAULTS[k] : v; };
  const hpd = () => { const v = Number(cfg('hours_per_day')); return v > 0 ? v : 8; };

  // ------------------------------------------------------------------ Ủy quyền (module Ủy quyền, có thể không được nạp)
  const principalsOf = (uid) => {
    if (!ctx.delegation || !uid) return [];
    try { return (ctx.delegation.principalsOf(uid, DL_SCOPE) || []).map(Number).filter((x) => x !== Number(uid)); } catch (e) { console.error('[timeoff] delegation:', e.message); return []; }
  };
  const delegatesOf = (uid) => {
    if (!ctx.delegation || !uid) return [];
    try { return (ctx.delegation.activeFor(uid, DL_SCOPE) || []).map(Number).filter((x) => x !== Number(uid)); } catch (e) { console.error('[timeoff] delegation:', e.message); return []; }
  };
  const canActFor = (actorId, principalId) => {
    if (!ctx.delegation || !actorId || !principalId) return false;
    try { return !!ctx.delegation.canActFor(actorId, principalId, DL_SCOPE); } catch (e) { console.error('[timeoff] delegation:', e.message); return false; }
  };

  const holidaySet = () => calendar.holidaySet();
  const nextDay = (s) => { const d = calendar.parse(s); d.setDate(d.getDate() + 1); return calendar.ymd(d); };
  const validDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && calendar.ymd(calendar.parse(s)) === s;
  const addMonths = (s, n) => { const d = calendar.parse(s); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); d.setDate(Math.min(day, last)); return calendar.ymd(d); };
  const getType = (id) => db.get('SELECT * FROM to_types WHERE id = ? AND deleted_at IS NULL', id);
  const get = (id) => db.get('SELECT * FROM to_requests WHERE id = ? AND deleted_at IS NULL', id);
  const userRow = (id) => db.get('SELECT id, full_name, department_id, status, joined_at, username FROM users WHERE id = ? AND deleted_at IS NULL', id);
  const nameOf = (id) => (id ? (db.get('SELECT full_name FROM users WHERE id = ?', id) || {}).full_name || '' : '');
  const isActive = (id) => !!db.get(`SELECT 1 FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL`, id);
  const activeUserIds = () => db.all(`SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND lower(username) <> 'admin'`).map((r) => r.id);

  /** Người có đúng quyền timeoff.manage qua vai trò (Phòng HCTH) — không gồm tài khoản quản trị '*'. */
  const hrIds = () => db.all(`SELECT DISTINCT ur.user_id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id
                              JOIN users u ON u.id = ur.user_id
                              WHERE rp.perm_code = ? AND u.status = 'active' AND u.deleted_at IS NULL`, PERM.manage).map((r) => r.user_id);

  const canManage = (user) => rbac.can(user, PERM.manage);
  const canViewAll = (user) => rbac.can(user, PERM.viewAll) || canManage(user);
  const canOverridePeriod = (user) => rbac.can(user, PERM.period);

  /** Được duyệt thay theo ủy quyền: đơn đang chờ người ủy quyền duyệt, không phải đơn của chính mình. */
  const isDelegateFor = (user, r) => !!r && r.status === 'pending' && r.user_id !== user.id && r.approver_id !== user.id && canActFor(user.id, r.approver_id);

  function canView(user, r) {
    if (!r) return false;
    if (canViewAll(user)) return true;
    if ([r.user_id, r.created_by, r.approver_id, r.decided_by, r.handover_user_id].includes(user.id)) return true;
    if (r.department_id && user.managedDeptIds.includes(r.department_id)) return true;
    return isDelegateFor(user, r);
  }
  /** Người được quyết định duyệt / từ chối: người duyệt được chỉ định, Giám đốc, hoặc người được người duyệt ủy quyền (ctx.delegation). */
  const canDecide = (user, r) => !!r && r.status === 'pending' && (r.approver_id === user.id || rbac.directorId() === user.id || isDelegateFor(user, r));
  /** Tư cách duyệt: 'approver' | 'director' (Giám đốc duyệt thay) | 'delegate' (theo ủy quyền) | null. */
  function decideMode(user, r) {
    if (!canDecide(user, r)) return null;
    if (r.approver_id === user.id) return 'approver';
    if (rbac.directorId() === user.id) return 'director';
    return 'delegate';
  }

  function visibleWhere(user, alias = 'r') {
    if (canViewAll(user)) return { where: '1=1', params: [] };
    const params = [user.id, user.id, user.id, user.id, user.id];
    let where = `(${alias}.user_id = ? OR ${alias}.created_by = ? OR ${alias}.approver_id = ? OR ${alias}.decided_by = ? OR ${alias}.handover_user_id = ?`;
    if (user.managedDeptIds.length) {
      where += ` OR ${alias}.department_id IN (${user.managedDeptIds.map(() => '?').join(',')})`;
      params.push(...user.managedDeptIds);
    }
    const ps = principalsOf(user.id);
    if (ps.length) {
      where += ` OR (${alias}.status = 'pending' AND ${alias}.user_id <> ? AND ${alias}.approver_id IN (${ps.map(() => '?').join(',')}))`;
      params.push(user.id, ...ps);
    }
    return { where: `${where})`, params };
  }

  // ------------------------------------------------------------------ Kỳ chốt công (module Chấm công)
  /** Bảng công tháng 'YYYY-MM' đã chốt/duyệt → bản ghi att_timesheets, ngược lại null. */
  function lockedSheet(month) {
    try {
      const s = db.get('SELECT month, status, locked_at, approved_at FROM att_timesheets WHERE month = ?', month);
      return s && ['locked', 'approved'].includes(s.status) ? s : null;
    } catch (_) { return null; } // chưa có module Chấm công
  }
  /** Các tháng đã chốt công trong danh sách ngày. */
  function lockedMonths(dates) {
    const months = [...new Set((dates || []).filter(Boolean).map((d) => String(d).slice(0, 7)))].sort();
    return months.map((m) => ({ month: m, sheet: lockedSheet(m) })).filter((x) => x.sheet);
  }
  const monthText = (list) => list.map((x) => `${x.month.slice(5, 7)}/${x.month.slice(0, 4)}`).join(', ');
  /**
   * Kiểm tra kỳ chốt công: ngày thuộc tháng đã chốt bảng công → chỉ người có quyền mở khóa kỳ (timeoff.period_override) được thao tác.
   * Trả về cảnh báo (chuỗi) cho người có quyền, ném lỗi với người khác, null khi không vướng.
   */
  function assertPeriod(user, dates, action) {
    const locked = lockedMonths(dates);
    if (!locked.length) return null;
    const label = monthText(locked);
    if (user && canOverridePeriod(user)) return `Tháng ${label} đã chốt bảng công — bạn ${action} đơn bằng quyền mở khóa kỳ chốt công; đề nghị Phòng HCTH rà soát lại bảng công tháng này.`;
    throw badRequest(`Không thể ${action} đơn: bảng công tháng ${label} đã được chốt${locked[0].sheet.locked_at ? ` (ngày ${fmtD(String(locked[0].sheet.locked_at).slice(0, 10))})` : ''}. `
      + 'Đơn có ngày thuộc kỳ đã chốt công chỉ được tạo, sửa, duyệt hoặc hủy bởi người có quyền mở khóa kỳ chốt công (Phòng Hành chính - Tổng hợp).');
  }

  // ------------------------------------------------------------------ Quỹ phép năm
  /**
   * Số ngày phép năm được hưởng: 12 ngày (BLLĐ Điều 113 khoản 1.a) + 1 ngày mỗi đủ 5 năm (Điều 114),
   * số năm công tác tính từ users.joined_at đến 31/12 của năm xét. Vào làm trong năm → tính theo tỷ lệ
   * số tháng làm việc (NĐ 145/2020/NĐ-CP Điều 66, làm tròn: phần lẻ ≥ 0,5 làm tròn lên).
   */
  function entitlement(userId, year) {
    const u = userRow(userId) || {};
    const base = Number(cfg('annual_base'));
    const step = Number(cfg('seniority_step_years'));
    const joined = u.joined_at ? String(u.joined_at).slice(0, 10) : null;
    let seniority = 0; let months = 12; let serviceYears = null; let firstMonth = 1;
    if (joined && validDate(joined)) {
      const [jy, jm, jd] = joined.split('-').map(Number);
      if (jy > year) { months = 0; firstMonth = 13; } else {
        serviceYears = year - jy;
        seniority = step > 0 ? Math.floor(serviceYears / step) : 0;
        if (jy === year) { months = Math.max(0, 12 - jm + 1 - (jd > 15 ? 1 : 0)); firstMonth = 13 - months; }
      }
    }
    const full = base + seniority;
    const annual = months >= 12 ? full : Math.round((full * months) / 12);
    return { base, seniority, months, annual, full, first_month: firstMonth, joined_at: joined, serviceYears };
  }

  /** Hạn dùng phép tồn năm trước của năm year (cấu hình 'DD/MM'); null = không giới hạn. 29/02 năm không nhuận → 28/02. */
  function carryExpiry(year) {
    const e = parseExpiry(cfg('carry_expiry'));
    if (!e) return null;
    const pad = (n) => String(n).padStart(2, '0');
    let s = `${year}-${pad(e.m)}-${pad(e.d)}`;
    if (!validDate(s) && e.m === 2) s = `${year}-02-28`;
    return validDate(s) ? s : null;
  }
  const balRow = (userId, year) => db.get('SELECT * FROM to_balances WHERE user_id = ? AND year = ?', userId, year) || {};
  const accrualMode = () => (cfg('accrual_mode') === 'monthly' ? 'monthly' : 'annual');

  // ------------------------------------------------------------------ Nhật ký biến động phép
  /** Ghi một dòng nhật ký biến động (days: + cộng, − trừ). */
  function ledger({ userId, year = null, fund, kind, days = 0, hours = null, requestId = null, grantId = null, period = null, note = null, actorId = null }) {
    db.run(`INSERT INTO to_ledger (user_id, year, fund, kind, days, hours, request_id, grant_id, period, note, actor_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, userId, year, fund, kind, rd(days), hours === null ? null : rd(hours), requestId, grantId, period, note, actorId, now());
  }
  const ledgerSum = (userId, year, kinds) => Number(db.value(`SELECT COALESCE(SUM(days), 0) FROM to_ledger WHERE user_id = ? AND year = ? AND kind IN (${kinds.map(() => '?').join(',')})`,
    userId, year, ...kinds)) || 0;

  /** Phép năm “đầy đủ” của năm (đã tính ấn định của Phòng HCTH). */
  function fullAnnual(userId, year) {
    const b = balRow(userId, year);
    const ent = entitlement(userId, year);
    return b.base_override !== null && b.base_override !== undefined ? { full: Number(b.base_override), ent, override: true } : { full: ent.annual, ent, override: false };
  }
  /**
   * Mức phép năm phải có đến thời điểm hiện tại theo chính sách:
   *  - annual: cấp đủ cả năm ngay từ đầu năm;
   *  - monthly: cộng dồn mỗi tháng 1/12 (tính từ tháng vào làm), tháng hiện tại được cộng vào ngày 01.
   */
  function targetAnnual(userId, year) {
    const { full, ent, override } = fullAnnual(userId, year);
    if (accrualMode() !== 'monthly') return { target: full, full, mode: 'annual' };
    const td = today(); const cy = Number(td.slice(0, 4)); const cm = Number(td.slice(5, 7));
    const upTo = year < cy ? 12 : year > cy ? 0 : cm;
    const first = override ? 1 : ent.first_month;
    const eligible = Math.max(0, upTo - first + 1);
    const yearFull = override ? full : (ent.base + ent.seniority);
    // Tháng 12: bằng đúng số phép năm (tránh lệch do làm tròn theo tỷ lệ tháng làm việc)
    const tgt = upTo >= 12 ? full : rd(Math.min(full, (yearFull * eligible) / 12));
    return { target: tgt, full, mode: 'monthly', months_accrued: eligible };
  }
  /**
   * Đồng bộ nhật ký cấp/cộng dồn phép năm với mức phải có (idempotent): thiếu thì ghi thêm dòng cộng, thừa (do giảm ấn định) ghi dòng điều chỉnh âm.
   * Dùng cho tác vụ ngày 01 hằng tháng, lúc khởi động và khi Phòng HCTH bấm “Chạy cộng dồn”.
   */
  function syncAnnualLedger(userId, year, actorId = null) {
    const t = targetAnnual(userId, year);
    const kind = t.mode === 'monthly' ? 'accrual' : 'grant';
    const have = ledgerSum(userId, year, ['grant', 'accrual']);
    const delta = rd(t.target - have);
    if (Math.abs(delta) < 1e-6) return 0;
    const period = t.mode === 'monthly' ? (Number(today().slice(0, 4)) === year ? today().slice(0, 7) : `${year}-12`) : String(year);
    ledger({
      userId, year, fund: 'annual', kind, days: delta, period, actorId,
      note: t.mode === 'monthly'
        ? `Cộng dồn đến tháng ${period.slice(5, 7)}/${year}: ${fmtN(t.target)}/${fmtN(t.full)} ngày`
        : `Phép năm ${year}: ${fmtN(t.full)} ngày${have ? ` (điều chỉnh từ ${fmtN(have)})` : ''}`,
    });
    return delta;
  }
  /** Chạy đồng bộ cấp/cộng dồn phép năm cho mọi người (năm hiện hành). Trả về số người có biến động. */
  function runAccrual(actorId = null) {
    const year = Number(today().slice(0, 4));
    let n = 0;
    db.tx(() => { for (const uid of activeUserIds()) if (syncAnnualLedger(uid, year, actorId)) n++; });
    return { year, mode: accrualMode(), changed: n };
  }
  /** Phép năm đang được dùng để tính quỹ (annual: đủ năm; monthly: số đã cộng dồn theo nhật ký). */
  function annualCap(userId, year) {
    const { full } = fullAnnual(userId, year);
    if (accrualMode() !== 'monthly') return full;
    if (year === Number(today().slice(0, 4))) syncAnnualLedger(userId, year);
    const acc = ledgerSum(userId, year, ['accrual']);
    return rd(Math.min(full, acc || targetAnnual(userId, year).target));
  }

  // ------------------------------------------------------------------ Phân bổ trừ quỹ (to_allocations)
  function fundOrder(mode) {
    if (mode === 'comp') return ['comp'];
    const o = cfg('deduct_order');
    const list = (Array.isArray(o) ? o : DEFAULT_ORDER).filter((k) => FUNDS[k]);
    return list.length ? [...new Set(list)] : ['carried', 'annual'];
  }
  /** Phần quỹ đã giữ chỗ / đã trừ bởi các đơn khác (khóa `fund|năm|grant`). approvedOnly: chỉ tính đơn đã duyệt. */
  function usedMap(userId, excludeId = 0, approvedOnly = false) {
    const m = new Map();
    for (const r of db.all(`SELECT a.fund, a.ref_year, a.grant_id, SUM(a.days) AS days FROM to_allocations a JOIN to_requests r ON r.id = a.request_id
                            WHERE a.user_id = ? AND r.deleted_at IS NULL AND r.status IN (${approvedOnly ? "'approved'" : "'pending','approved'"}) AND r.id <> ?
                            GROUP BY a.fund, a.ref_year, a.grant_id`, userId, excludeId || 0)) {
      const k = r.fund === 'comp' ? `comp|${r.grant_id || 0}` : `${r.fund}|${r.ref_year}`;
      m.set(k, rd((m.get(k) || 0) + r.days));
    }
    return m;
  }
  const compGrantsActive = (userId) => db.all(`SELECT * FROM to_comp_grants WHERE user_id = ? AND status = 'active' AND days > 0
                                               ORDER BY COALESCE(expires_on, '9999-12-31'), work_date, id`, userId);
  /**
   * Phân bổ các ngày nghỉ của một đơn vào các quỹ theo thứ tự cấu hình (theo từng ngày, ngày sớm trước):
   *  phép tồn năm trước (chỉ ngày đến hết hạn dùng, chưa quá hạn), phép năm của năm chứa ngày nghỉ, nghỉ bù (khoản sắp hết hạn trước,
   *  chỉ cho ngày nghỉ từ ngày làm thêm đến hết hạn). force = true: không đủ thì ghi vượt vào phép năm/nghỉ bù (dùng khi chuyển dữ liệu cũ).
   * Trả về { ok, allocations: [{ fund, ref_year, grant_id, days }], short, message, order }.
   */
  function allocate(userId, days, { excludeId = 0, mode = 'pool', force = false, approvedOnly = false } = {}) {
    const order = fundOrder(mode);
    const used = usedMap(userId, excludeId, approvedOnly);
    const take = new Map();
    const td = today();
    const caps = new Map();
    const capOf = (fund, y) => {
      const k = `${fund}|${y}`;
      if (!caps.has(k)) {
        if (fund === 'carried') caps.set(k, Number(balRow(userId, y).carried_over || 0));
        else caps.set(k, rd(annualCap(userId, y) + Number(balRow(userId, y).adjustment || 0)));
      }
      return caps.get(k);
    };
    const grants = order.includes('comp') ? compGrantsActive(userId) : [];
    const out = new Map();
    const add = (fund, y, g, amt) => {
      const k = `${fund}|${fund === 'comp' ? 0 : y}|${g || 0}`;
      const cur = out.get(k) || { fund, ref_year: y, grant_id: g || null, days: 0 };
      cur.days = rd(cur.days + amt);
      out.set(k, cur);
    };
    let short = 0;
    for (const d of [...days].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
      let need = rd(d.portion);
      const y = Number(d.date.slice(0, 4));
      for (const f of order) {
        if (need <= 1e-9) break;
        if (f === 'carried' || f === 'annual') {
          if (f === 'carried') {
            const exp = carryExpiry(y);
            if (exp && (d.date > exp || td > exp)) continue;
          }
          const k = `${f}|${y}`;
          const avail = rd(capOf(f, y) - (used.get(k) || 0) - (take.get(k) || 0));
          const t = Math.min(need, Math.max(0, avail));
          if (t > 1e-9) { take.set(k, rd((take.get(k) || 0) + t)); add(f, y, null, t); need = rd(need - t); }
        } else if (f === 'comp') {
          for (const g of grants) {
            if (need <= 1e-9) break;
            if (g.work_date && g.work_date > d.date) continue;
            if (g.expires_on && (d.date > g.expires_on || td > g.expires_on)) continue;
            const k = `comp|${g.id}`;
            const avail = rd(g.days - (used.get(k) || 0) - (take.get(k) || 0));
            const t = Math.min(need, Math.max(0, avail));
            if (t > 1e-9) { take.set(k, rd((take.get(k) || 0) + t)); add('comp', y, g.id, t); need = rd(need - t); }
          }
        }
      }
      if (need > 1e-9) {
        short = rd(short + need);
        if (force) add(mode === 'comp' ? 'comp' : 'annual', y, null, need);
      }
    }
    const allocations = [...out.values()];
    const ok = short <= 1e-9;
    let message = null;
    if (!ok) {
      const need = rd(days.reduce((a, x) => a + x.portion, 0));
      const years = [...new Set(days.map((x) => Number(x.date.slice(0, 4))))];
      const parts = [];
      for (const f of order) {
        if (f === 'comp') {
          const cb = compBalance(userId, { excludeId });
          parts.push(`nghỉ bù còn ${fmtN(cb.available)} ngày (${fmtH(cb.available * hpd())})`);
        } else {
          for (const y of years) {
            const k = `${f}|${y}`;
            let avail = rd(capOf(f, y) - (used.get(k) || 0));
            if (f === 'carried') {
              const exp = carryExpiry(y);
              if (exp && td > exp) avail = 0;
              if (!capOf(f, y)) continue;
              parts.push(`phép tồn năm trước (dùng trong năm ${y}) còn ${fmtN(Math.max(0, avail))} ngày${exp ? `, chỉ cho ngày nghỉ đến hết ${fmtD(exp)}` : ''}`);
            } else parts.push(`phép năm ${y} còn ${fmtN(Math.max(0, avail))} ngày${accrualMode() === 'monthly' && y === Number(td.slice(0, 4)) ? ' (đã cộng dồn đến tháng này)' : ''}`);
          }
        }
      }
      message = mode === 'comp'
        ? `Không đủ quỹ nghỉ bù: đơn ${fmtN(need)} ngày, còn thiếu ${fmtN(short)} ngày; ${parts.join('; ')}. Nghỉ bù chỉ dùng cho ngày nghỉ sau ngày làm thêm và trước hạn dùng.`
        : `Không đủ quỹ phép: đơn ${fmtN(need)} ngày, còn thiếu ${fmtN(short)} ngày. Thứ tự trừ: ${order.map((f) => FUNDS[f].toLowerCase()).join(', ')}; ${parts.join('; ')}.`;
    }
    return { ok, allocations, short, message, order };
  }
  function saveAllocations(requestId, userId, allocations) {
    db.run('DELETE FROM to_allocations WHERE request_id = ?', requestId);
    for (const a of allocations) {
      if (!(a.days > 1e-9)) continue;
      db.run('INSERT INTO to_allocations (request_id, user_id, fund, ref_year, grant_id, days, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        requestId, userId, a.fund, a.ref_year, a.grant_id || null, rd(a.days), now());
    }
  }
  const allocationsOf = (requestId) => db.all(`SELECT a.fund, a.ref_year, a.grant_id, a.days, g.work_date, g.expires_on FROM to_allocations a
                                               LEFT JOIN to_comp_grants g ON g.id = a.grant_id WHERE a.request_id = ? ORDER BY a.id`, requestId);
  /** “Phép tồn 2026: 1 ngày; Phép năm 2026: 2 ngày; Nghỉ bù: 0,5 ngày”. */
  const allocationText = (list) => list.map((a) => `${FUNDS[a.fund] || a.fund}${a.fund === 'comp' ? '' : ` ${a.ref_year}`}: ${fmtN(a.days)} ngày`).join('; ');
  /** Ghi nhật ký trừ (đơn được duyệt) hoặc hoàn (hủy đơn đã duyệt) theo đúng phân bổ của đơn. */
  function ledgerForRequest(r, kind, actorId, note) {
    for (const a of allocationsOf(r.id)) {
      ledger({
        userId: r.user_id, year: a.ref_year, fund: a.fund, kind, days: kind === 'deduct' ? -a.days : a.days,
        hours: a.fund === 'comp' ? (kind === 'deduct' ? -a.days : a.days) * hpd() : null,
        requestId: r.id, grantId: a.grant_id, actorId, note: note || `Đơn #${r.id}: ${r.type_name}`,
      });
    }
  }
  /** Lập phân bổ cho đơn cũ (trước khi có bảng phân bổ) — chạy lúc khởi động, không chặn khi thiếu quỹ. */
  function ensureAllocations() {
    const rows = db.all(`SELECT r.* FROM to_requests r WHERE r.deleted_at IS NULL AND r.status IN ('pending','approved') AND r.fund_mode <> 'none'
                         AND NOT EXISTS (SELECT 1 FROM to_allocations a WHERE a.request_id = r.id) ORDER BY r.id`);
    if (!rows.length) return 0;
    db.tx(() => {
      for (const r of rows) {
        const days = db.all('SELECT date, portion FROM to_request_days WHERE request_id = ? ORDER BY date', r.id);
        const al = allocate(r.user_id, days, { excludeId: r.id, mode: r.fund_mode, force: true });
        saveAllocations(r.id, r.user_id, al.allocations);
      }
    });
    return rows.length;
  }

  /**
   * Quỹ phép năm (tương thích các module khác: total, used, pending, remaining, available…), tính từ phân bổ đã lưu:
   * phép tồn năm trước + phép năm (cấp đầu năm hoặc cộng dồn) + điều chỉnh; hết hạn dùng phép tồn thì phần chưa dùng hết hiệu lực.
   * detail = true → kèm allocation: { [requestId]: { carried, regular, comp } }.
   */
  function balance(userId, year, { excludeId = 0, detail = false } = {}) {
    const ent = entitlement(userId, year);
    const b = balRow(userId, year);
    const fa = fullAnnual(userId, year);
    const mode = accrualMode();
    const annual = annualCap(userId, year);
    const carried = Number(b.carried_over || 0);
    const adjustment = Number(b.adjustment || 0);
    const expiry = carryExpiry(year);
    const expired = !!expiry && today() > expiry;
    const sums = db.all(`SELECT a.fund, r.status, SUM(a.days) AS days FROM to_allocations a JOIN to_requests r ON r.id = a.request_id
                         WHERE a.user_id = ? AND a.ref_year = ? AND a.fund IN ('carried','annual') AND r.deleted_at IS NULL
                           AND r.status IN ('approved','pending') AND r.id <> ? GROUP BY a.fund, r.status`, userId, year, excludeId || 0);
    const s = (f, st) => rd((sums.find((x) => x.fund === f && x.status === st) || {}).days || 0);
    const used = rd(s('carried', 'approved') + s('annual', 'approved'));
    const pending = rd(s('carried', 'pending') + s('annual', 'pending'));
    const carriedUsed = rd(s('carried', 'approved') + s('carried', 'pending'));
    const regular = rd(annual + adjustment);
    const carriedUsable = expired ? carriedUsed : carried;
    const total = rd(regular + carriedUsable);
    const regularUsed = rd(s('annual', 'approved') + s('annual', 'pending'));
    const out = {
      user_id: userId, year, ...ent, annual, annual_full: fa.full, accrual_mode: mode, base_override: b.base_override ?? null, carried_over: carried, adjustment,
      note: b.note || null, total, used, pending, remaining: rd(total - used), available: rd(total - used - pending),
      updated_at: b.updated_at || null, updated_by: b.updated_by || null,
      carry_expiry: expiry, carry_expired: expired, carried_used: carriedUsed, carried_expired: rd(carried - carriedUsable),
      carried_left: expired ? 0 : rd(carried - carriedUsed), regular_total: regular, regular_used: regularUsed,
      available_after_expiry: expiry && !expired ? rd(regular - regularUsed) : null,
    };
    if (detail) {
      const alloc = {};
      for (const a of db.all(`SELECT a.request_id, a.fund, SUM(a.days) AS days FROM to_allocations a JOIN to_requests r ON r.id = a.request_id
                              WHERE a.user_id = ? AND a.ref_year = ? AND r.deleted_at IS NULL GROUP BY a.request_id, a.fund`, userId, year)) {
        const x = alloc[a.request_id] || (alloc[a.request_id] = { carried: 0, regular: 0, comp: 0 });
        if (a.fund === 'carried') x.carried = rd(x.carried + a.days); else if (a.fund === 'annual') x.regular = rd(x.regular + a.days); else x.comp = rd(x.comp + a.days);
      }
      out.allocation = alloc;
    }
    return out;
  }

  // ------------------------------------------------------------------ Quỹ nghỉ bù (to_comp_grants)
  /** Quỹ nghỉ bù: khoản được cộng (từ làm thêm giờ chọn nghỉ bù), đã dùng, chờ duyệt, còn lại, hết hạn. */
  function compBalance(userId, { excludeId = 0 } = {}) {
    const td = today();
    const grants = db.all(`SELECT * FROM to_comp_grants WHERE user_id = ? AND status IN ('active','revoked') ORDER BY work_date DESC, id DESC`, userId);
    const usedRows = db.all(`SELECT a.grant_id, r.status, SUM(a.days) AS days FROM to_allocations a JOIN to_requests r ON r.id = a.request_id
                             WHERE a.user_id = ? AND a.fund = 'comp' AND r.deleted_at IS NULL AND r.status IN ('pending','approved') AND r.id <> ?
                             GROUP BY a.grant_id, r.status`, userId, excludeId || 0);
    const u = (gid, st) => rd((usedRows.find((x) => (x.grant_id || 0) === (gid || 0) && x.status === st) || {}).days || 0);
    let total = 0; let used = 0; let pending = 0; let available = 0; let expiredLeft = 0;
    const list = grants.map((g) => {
      const ua = u(g.id, 'approved'); const up = u(g.id, 'pending');
      const left = rd(g.days - ua - up);
      const expired = !!g.expires_on && td > g.expires_on;
      if (g.status === 'active') {
        total += g.days; used += ua; pending += up;
        if (expired) expiredLeft += Math.max(0, left); else available += Math.max(0, left);
      }
      return { ...g, used: ua, pending: up, left, expired };
    });
    // Phần dùng vượt (đơn cũ không gắn khoản nghỉ bù)
    const orphan = u(0, 'approved') + u(0, 'pending');
    used = rd(used + u(0, 'approved')); pending = rd(pending + u(0, 'pending'));
    available = rd(available - orphan);
    const h = hpd();
    return {
      total: rd(total), used: rd(used), pending: rd(pending), available: rd(available), expired: rd(expiredLeft),
      hours_per_day: h, available_hours: rd(available * h), grants: list,
    };
  }
  /**
   * Cộng (hoặc cập nhật) khoản nghỉ bù theo nguồn (VD: sourceType 'overtime', sourceId = id đăng ký làm thêm). hours = số giờ nghỉ bù được hưởng.
   * Quy đổi ngày = giờ / giờ chuẩn mỗi ngày; hạn dùng = ngày làm thêm + số tháng cấu hình (0 = không giới hạn). hours ≤ 0 → thu hồi.
   * Trả về { grant_id, days, hours, expires_on } hoặc null khi thu hồi.
   */
  function upsertCompGrant({ userId, sourceType, sourceId, workDate, hours, actorId = null, note = null }) {
    hours = rd(Math.max(0, Number(hours) || 0));
    const ex = db.get(`SELECT * FROM to_comp_grants WHERE source_type = ? AND source_id = ? AND status = 'active'`, sourceType, sourceId);
    if (!hours) { if (ex) revokeCompGrant(sourceType, sourceId, actorId, note || 'Không còn giờ quy đổi nghỉ bù'); return null; }
    const days = rd(hours / hpd());
    const months = Number(cfg('comp_expiry_months')) || 0;
    const expires = months > 0 ? addMonths(workDate, months) : null;
    if (ex) {
      if (Math.abs(ex.hours - hours) < 1e-6) return { grant_id: ex.id, days: ex.days, hours: ex.hours, expires_on: ex.expires_on };
      db.run('UPDATE to_comp_grants SET hours = ?, days = ?, note = COALESCE(?, note), updated_at = ? WHERE id = ?', hours, days, note, now(), ex.id);
      ledger({ userId, year: Number(workDate.slice(0, 4)), fund: 'comp', kind: 'comp_adjust', days: rd(days - ex.days), hours: rd(hours - ex.hours), grantId: ex.id, actorId,
        note: `Cập nhật nghỉ bù từ ${sourceType === 'overtime' ? 'làm thêm giờ' : sourceType} #${sourceId}: ${fmtH(ex.hours)} thành ${fmtH(hours)}` });
      return { grant_id: ex.id, days, hours, expires_on: ex.expires_on };
    }
    const id = db.insert('to_comp_grants', {
      user_id: userId, source_type: sourceType, source_id: sourceId, work_date: workDate, hours, days, expires_on: expires, note,
      status: 'active', created_by: actorId, created_at: now(), updated_at: now(),
    });
    ledger({ userId, year: Number(workDate.slice(0, 4)), fund: 'comp', kind: 'comp_grant', days, hours, grantId: id, actorId,
      note: `${sourceType === 'overtime' ? `Làm thêm giờ #${sourceId}` : sourceType === 'manual' ? 'Phòng HCTH cộng' : sourceType} ngày ${fmtD(workDate)}: ${fmtH(hours)}${expires ? `, hạn dùng đến ${fmtD(expires)}` : ''}${note ? ` (${note})` : ''}` });
    return { grant_id: id, days, hours, expires_on: expires };
  }
  /** Thu hồi khoản nghỉ bù (phần đã dùng vẫn giữ). */
  function revokeCompGrant(sourceType, sourceId, actorId = null, note = null) {
    const g = db.get(`SELECT * FROM to_comp_grants WHERE source_type = ? AND source_id = ? AND status = 'active'`, sourceType, sourceId);
    if (!g) return 0;
    const usedDays = rd(db.value(`SELECT COALESCE(SUM(a.days), 0) FROM to_allocations a JOIN to_requests r ON r.id = a.request_id
                                  WHERE a.grant_id = ? AND r.deleted_at IS NULL AND r.status IN ('pending','approved')`, g.id) || 0);
    const left = rd(g.days - usedDays);
    db.run(`UPDATE to_comp_grants SET status = 'revoked', days = ?, hours = ?, revoked_at = ?, updated_at = ? WHERE id = ?`, usedDays, rd(usedDays * hpd()), now(), now(), g.id);
    ledger({ userId: g.user_id, year: Number(g.work_date.slice(0, 4)), fund: 'comp', kind: 'comp_revoke', days: -left, hours: -rd(left * hpd()), grantId: g.id, actorId,
      note: `Thu hồi nghỉ bù ${sourceType === 'overtime' ? `làm thêm giờ #${sourceId}` : `#${g.id}`}${usedDays ? ` (đã dùng ${fmtN(usedDays)} ngày, giữ nguyên)` : ''}${note ? `: ${note}` : ''}` });
    return left;
  }
  /** Ghi nhật ký phép tồn / nghỉ bù hết hạn (một lần cho mỗi khoản). */
  function logExpirations() {
    const td = today(); const y = Number(td.slice(0, 4));
    let n = 0;
    const exp = carryExpiry(y);
    if (exp && td > exp) {
      for (const uid of activeUserIds()) {
        if (db.get(`SELECT 1 FROM to_ledger WHERE user_id = ? AND year = ? AND kind = 'expire'`, uid, y)) continue;
        const b = balance(uid, y);
        if (b.carried_expired > 1e-9) { ledger({ userId: uid, year: y, fund: 'carried', kind: 'expire', days: -b.carried_expired, note: `Phép tồn năm trước chưa dùng hết hạn ngày ${fmtD(exp)}` }); n++; }
      }
    }
    for (const g of db.all(`SELECT * FROM to_comp_grants WHERE status = 'active' AND expires_on IS NOT NULL AND expires_on < ?`, td)) {
      if (db.get(`SELECT 1 FROM to_ledger WHERE grant_id = ? AND kind = 'comp_expire'`, g.id)) continue;
      const usedDays = rd(db.value(`SELECT COALESCE(SUM(a.days), 0) FROM to_allocations a JOIN to_requests r ON r.id = a.request_id
                                    WHERE a.grant_id = ? AND r.deleted_at IS NULL AND r.status IN ('pending','approved')`, g.id) || 0);
      const left = rd(g.days - usedDays);
      if (left > 1e-9) { ledger({ userId: g.user_id, year: Number(g.expires_on.slice(0, 4)), fund: 'comp', kind: 'comp_expire', days: -left, hours: -rd(left * hpd()), grantId: g.id, note: `Nghỉ bù làm thêm ngày ${fmtD(g.work_date)} hết hạn ngày ${fmtD(g.expires_on)}` }); n++; }
    }
    return n;
  }

  // ------------------------------------------------------------------ Người duyệt
  /**
   * Xác định người duyệt. Cấp: head (phụ trách phòng – deptHeadOf) → leader (lãnh đạo Ban phụ trách – deptLeaderOf)
   * → director (Giám đốc). Người duyệt trùng người nộp / chưa có / không hoạt động → chuyển lên cấp trên.
   * Người nộp là Giám đốc → tự đăng ký (ghi nhận, báo cáo UBND phường).
   */
  function resolveApprover(userId, type, days) {
    const director = rbac.directorId();
    const rule = type.approver_rule || 'duration';
    let level;
    let basis;
    if (rule === 'duration') {
      level = days <= 0.5 ? 'head' : days <= 1 ? 'leader' : 'director';
      basis = days <= 0.5 ? 'Nghỉ không quá nửa buổi làm việc: Phụ trách phòng xem xét, phê duyệt'
        : days <= 1 ? 'Nghỉ 01 ngày làm việc: Lãnh đạo Ban phụ trách phòng xem xét, quyết định'
          : `Nghỉ ${fmtN(days)} ngày (trên 01 ngày làm việc): Giám đốc xem xét, phê duyệt`;
      basis += ' (Hướng dẫn chấm điểm – QĐ 09/QĐ-BQLDA-HCTH, Điều 4 khoản 1.a(ii))';
    } else if (rule === 'dept_head') {
      level = 'head';
      basis = type.kind === 'business'
        ? 'Đi họp, công tác bên ngoài cơ quan: Phụ trách phòng phê duyệt (QĐ 09/QĐ-BQLDA-HCTH, Điều 4 khoản 1.a(iv))'
        : `Loại “${type.name}”: Phụ trách phòng phê duyệt`;
    } else if (rule === 'leader') {
      level = 'leader'; basis = `Loại “${type.name}”: Lãnh đạo Ban phụ trách phòng phê duyệt`;
    } else if (rule === 'user' && type.approver_user_id && type.approver_user_id !== userId && isActive(type.approver_user_id)) {
      return { approverId: type.approver_user_id, level: 'user', basis: `Loại “${type.name}”: người duyệt chỉ định ${nameOf(type.approver_user_id)}`, selfApprove: false };
    } else {
      level = 'director';
      basis = type.paid === 0 && type.code === 'KL'
        ? 'Nghỉ không hưởng lương: Giám đốc phê duyệt (Nội quy cơ quan – QĐ 14/QĐ-BQLDA-HCTH, Điều 5 khoản 4)'
        : `Loại “${type.name}”: Giám đốc phê duyệt`;
    }
    const order = ['head', 'leader', 'director'];
    const pick = (lvl) => (lvl === 'head' ? rbac.deptHeadOf(userId) : lvl === 'leader' ? rbac.deptLeaderOf(userId) : director);
    const startIdx = order.indexOf(level);
    for (let i = startIdx; i < order.length; i++) {
      const a = pick(order[i]);
      if (a && a !== userId && isActive(a)) {
        const escalated = i > startIdx;
        return {
          approverId: a, level: order[i], selfApprove: false,
          basis: escalated ? `${basis}; ${LEVEL_NAME[order[startIdx]]} là chính người nộp đơn hoặc chưa được phân công nên chuyển lên ${LEVEL_NAME[order[i]]}` : basis,
        };
      }
    }
    if (director && director === userId) {
      return { approverId: userId, level: 'self', selfApprove: true, basis: 'Đơn của Giám đốc: tự đăng ký, ghi nhận để báo cáo UBND phường Bình Quới' };
    }
    throw badRequest('Chưa xác định được người duyệt (thiếu cấu hình phụ trách phòng / lãnh đạo phụ trách / Giám đốc). Liên hệ quản trị hệ thống.');
  }

  // ------------------------------------------------------------------ Nghỉ theo giờ
  /** Khung giờ làm việc trong ngày (phút): làm việc từ ws đến we, nghỉ trưa bs–be. */
  function workWindow() {
    const ws = hmToMin(cfg('work_start')) ?? 450; const we = hmToMin(cfg('work_end')) ?? 1020;
    let bs = hmToMin(cfg('break_start')); let be = hmToMin(cfg('break_end'));
    if (bs === null || be === null || be <= bs || bs < ws || be > we) { bs = null; be = null; }
    return { ws, we, bs, be };
  }
  const minToHm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  /** Khoảng giờ (phút) của một ngày nghỉ: hourly → from/to; nửa buổi → buổi sáng/chiều; cả ngày → cả khung. */
  function spanOf(x) {
    const w = workWindow();
    if (x.from_time && x.to_time) return [hmToMin(x.from_time), hmToMin(x.to_time)];
    if (x.part === 'am') return [w.ws, w.bs ?? Math.round((w.ws + w.we) / 2)];
    if (x.part === 'pm') return [w.be ?? Math.round((w.ws + w.we) / 2), w.we];
    return [w.ws, w.we];
  }
  /**
   * Quy đổi khoảng giờ nghỉ trong ngày: chỉ tính phần trùng giờ làm việc (trừ nghỉ trưa), làm tròn lên theo bước cấu hình (15/30 phút),
   * quy đổi ngày = giờ / giờ chuẩn mỗi ngày (mặc định 8). Trả về { hours, minutes, raw_minutes, portion, part }.
   */
  function hourlySpan(fromTime, toTime) {
    if (!isHM(fromTime) || !isHM(toTime)) throw badRequest('Giờ bắt đầu / kết thúc nghỉ phải dạng HH:MM');
    const f = hmToMin(fromTime); const t = hmToMin(toTime);
    if (t <= f) throw badRequest('Giờ kết thúc nghỉ phải sau giờ bắt đầu (nghỉ theo giờ trong cùng một ngày)');
    const w = workWindow();
    if (f < w.ws || t > w.we) throw badRequest(`Nghỉ theo giờ phải nằm trong giờ làm việc ${minToHm(w.ws)} đến ${minToHm(w.we)}`);
    const am = w.bs !== null ? overlap(f, t, w.ws, w.bs) : overlap(f, t, w.ws, Math.round((w.ws + w.we) / 2));
    const pm = w.bs !== null ? overlap(f, t, w.be, w.we) : overlap(f, t, Math.round((w.ws + w.we) / 2), w.we);
    const raw = am + pm;
    if (raw <= 0) throw badRequest('Khoảng giờ đã chọn trùng hoàn toàn giờ nghỉ trưa, không có giờ làm việc nào');
    const step = Number(cfg('hour_rounding')) || 0;
    const minutes = step > 0 ? Math.ceil(raw / step) * step : raw;
    const h = hpd();
    const hours = Math.min(rd(minutes / 60), h);
    return { hours, minutes, raw_minutes: raw, portion: rd(Math.min(1, hours / h)), part: am >= pm ? 'am' : 'pm' };
  }

  // ------------------------------------------------------------------ Lập kế hoạch đơn (kiểm tra toàn bộ)
  /**
   * input: { type_id, unit ('day'|'hour'), from_date, from_part, to_date, to_part, from_time, to_time, is_urgent, reason, location, handover_user_id, file_ids }
   * opts: { excludeId, hasFiles, relax } — relax = true: Phòng HCTH tạo hộ: bỏ kiểm tra thời hạn nộp, thiếu giấy tờ/vượt số đơn chỉ cảnh báo.
   * Ném HttpError khi không hợp lệ; trả về kế hoạch đơn (ngày chi tiết, người duyệt, phân bổ quỹ, cảnh báo).
   */
  function plan(userId, input, { excludeId = 0, hasFiles = false, relax = false } = {}) {
    const type = getType(input.type_id);
    if (!type || !type.active) throw badRequest('Loại nghỉ / vắng mặt không hợp lệ hoặc đã ngừng sử dụng');
    const hourly = input.unit === 'hour';
    if (hourly && !type.allow_hourly) throw badRequest(`Loại “${type.name}” không cho phép nghỉ theo giờ`);
    const from = input.from_date;
    const to = hourly ? from : (input.to_date || input.from_date);
    if (!validDate(from) || !validDate(to)) throw badRequest('Ngày bắt đầu / kết thúc không hợp lệ');
    let fromPart = PARTS[input.from_part] ? input.from_part : 'full';
    let toPart = PARTS[input.to_part] ? input.to_part : (from === to ? fromPart : 'full');
    if (to < from) throw badRequest('Ngày kết thúc phải sau hoặc bằng ngày bắt đầu');
    if ((calendar.parse(to) - calendar.parse(from)) / 86400000 > 366) throw badRequest('Mỗi đơn tối đa 01 năm');
    const hs = holidaySet();
    const days = [];
    let span = null;
    if (hourly) {
      if (!calendar.isWorkingDay(from, hs)) throw badRequest('Ngày nghỉ theo giờ phải là ngày làm việc');
      span = hourlySpan(input.from_time, input.to_time);
      fromPart = span.part; toPart = span.part;
      days.push({ date: from, part: span.part, portion: span.portion, from_time: input.from_time, to_time: input.to_time, hours: span.hours });
    } else {
      const startHalf = fromPart === 'pm' ? 'pm' : 'am';
      const endHalf = toPart === 'am' ? 'am' : 'pm';
      if (from === to && startHalf === 'pm' && endHalf === 'am') throw badRequest('Buổi kết thúc phải sau buổi bắt đầu');
      for (let d = from; d <= to; d = nextDay(d)) {
        if (!calendar.isWorkingDay(d, hs)) continue;
        const s = d === from ? startHalf : 'am';
        const e = d === to ? endHalf : 'pm';
        const part = s === e ? s : 'full';
        days.push({ date: d, part, portion: part === 'full' ? 1 : 0.5 });
      }
    }
    const total = rd(days.reduce((a, x) => a + x.portion, 0));
    if (!total) throw badRequest('Khoảng thời gian đã chọn không có ngày làm việc nào (thứ Bảy, Chủ nhật hoặc ngày lễ)');
    if (type.max_days && total > type.max_days + 1e-9) throw badRequest(`Loại “${type.name}” tối đa ${fmtN(type.max_days)} ngày mỗi đơn (đơn này ${fmtN(total)} ngày)`);

    if (type.kind === 'business' && !String(input.location || '').trim()) throw badRequest('Vui lòng nhập địa điểm / nơi đi họp, công tác');
    if (input.handover_user_id && Number(input.handover_user_id) === Number(userId)) throw badRequest('Người nhận bàn giao phải là người khác');

    const td = today();
    const urgent = !!input.is_urgent;
    const last = days[days.length - 1];
    const returnDate = hourly ? from : (last.part === 'am' ? last.date : calendar.addWorkingDays(last.date, 1));
    const warnings = [];
    let deadline = null;
    let isLate = false;
    if (relax) {
      if (urgent) deadline = calendar.addWorkingDays(returnDate, Number(cfg('urgent_late_days')));
      if (from < td) warnings.push(`Đơn tạo hộ cho thời gian đã qua (từ ${fmtD(from)}); Phòng HCTH chịu trách nhiệm về căn cứ ghi nhận.`);
    } else if (urgent) {
      if (!type.allow_urgent) throw badRequest(`Loại “${type.name}” không áp dụng hình thức nghỉ đột xuất / nộp sau`);
      const lateDays = Number(cfg('urgent_late_days'));
      deadline = calendar.addWorkingDays(returnDate, lateDays);
      if (td > deadline) {
        throw badRequest(`Đã quá hạn hoàn thiện đơn nghỉ đột xuất: chậm nhất ${lateDays} ngày làm việc kể từ ngày trở lại làm việc (${fmtD(returnDate)}), hạn chót ${fmtD(deadline)}. `
          + 'Theo Hướng dẫn chấm điểm (QĐ 09/QĐ-BQLDA-HCTH, Điều 4 khoản 1.a(ii)), trường hợp này bị xác định là NGHỈ VIỆC KHÔNG PHÉP. Đề nghị liên hệ Phòng Hành chính - Tổng hợp.');
      }
      warnings.push(`Nghỉ đột xuất: phải thông báo ngay cho Phụ trách phòng và Phòng HCTH; hoàn thiện đơn và giấy tờ chứng minh chậm nhất ngày ${fmtD(deadline)}.`);
    } else {
      if (from < td) throw badRequest('Ngày bắt đầu đã qua. Nếu nghỉ đột xuất do sự kiện bất khả kháng (ốm đau, tai nạn, thiên tai…), hãy chọn “Nghỉ đột xuất” để nộp bổ sung đơn.');
      if (type.advance_days > 0) {
        const earliest = calendar.addWorkingDays(td, type.advance_days);
        if (from < earliest) {
          const msg = `Loại “${type.name}” phải nộp đơn trước ít nhất ${type.advance_days} ngày làm việc; nộp hôm nay thì chỉ đăng ký đúng hạn từ ngày ${fmtD(earliest)}.`;
          if (type.late_policy === 'warn') { isLate = true; warnings.push(`${msg} Đơn được ghi nhận là NỘP MUỘN; người duyệt xem xét.`); }
          else throw badRequest(`${msg} Nếu nghỉ đột xuất do sự kiện bất khả kháng, hãy chọn “Nghỉ đột xuất”.`);
        }
      }
    }

    // Số đơn tối đa mỗi tháng theo loại
    if (type.max_per_month) {
      const month = from.slice(0, 7);
      const n = db.value(`SELECT COUNT(*) FROM to_requests WHERE user_id = ? AND type_id = ? AND deleted_at IS NULL AND status IN ('pending','approved')
                          AND substr(from_date, 1, 7) = ? AND id <> ?`, userId, type.id, month, excludeId || 0) || 0;
      if (n >= type.max_per_month) {
        const msg = `Loại “${type.name}” tối đa ${type.max_per_month} đơn mỗi tháng; tháng ${month.slice(5, 7)}/${month.slice(0, 4)} đã có ${n} đơn (chờ duyệt hoặc đã duyệt).`;
        if (relax) warnings.push(msg); else throw badRequest(msg);
      }
    }

    // Trùng đơn khác (chờ duyệt / đã duyệt): theo buổi; nghỉ theo giờ so theo khung giờ
    const others = db.all(`SELECT d.date, d.part, d.from_time, d.to_time, r.id, r.status, r.type_name FROM to_request_days d JOIN to_requests r ON r.id = d.request_id
                           WHERE r.user_id = ? AND r.deleted_at IS NULL AND r.status IN ('pending','approved')
                             AND d.date BETWEEN ? AND ? AND r.id <> ?`, userId, from, to, excludeId || 0);
    for (const x of days) {
      for (const o of others) {
        if (o.date !== x.date) continue;
        const [a1, a2] = spanOf(x); const [b1, b2] = spanOf(o);
        if (overlap(a1, a2, b1, b2) > 0) {
          const what = o.from_time ? `từ ${o.from_time} đến ${o.to_time}` : PARTS[o.part].toLowerCase();
          throw conflict(`Trùng thời gian với đơn #${o.id}, ${o.type_name} (${STATUS[o.status]}) ngày ${fmtD(x.date)} ${what}`);
        }
      }
    }

    // Quỹ phép: phân bổ theo thứ tự trừ cấu hình (phép tồn còn hạn, phép năm, nghỉ bù) hoặc chỉ nghỉ bù
    let allocation = null;
    const fundMode = FUND_MODES[type.fund_mode] ? type.fund_mode : (type.deduct_annual ? 'pool' : 'none');
    if (fundMode !== 'none') {
      allocation = allocate(userId, days, { excludeId, mode: fundMode });
      if (!allocation.ok) throw badRequest(allocation.message);
    }

    // Giấy tờ đính kèm
    const fileCount = (input.file_ids || []).length;
    if (type.require_attachment && !fileCount && !hasFiles) {
      if (urgent || relax) warnings.push(`Loại “${type.name}” cần giấy tờ chứng minh; bổ sung tệp đính kèm${deadline ? ` trước ngày ${fmtD(deadline)}` : ''}.`);
      else throw badRequest(`Loại “${type.name}” cần đính kèm giấy tờ liên quan (VD: giấy đăng ký kết hôn, giấy báo tử, giấy chứng nhận nghỉ việc hưởng BHXH…)`);
    }

    const approver = resolveApprover(userId, type, total);
    const perYear = {};
    for (const x of days) { const y = x.date.slice(0, 4); perYear[y] = rd((perYear[y] || 0) + x.portion); }
    return {
      type, from, to, fromPart, toPart, days, total, returnDate, deadline, urgent, approver, warnings, perYear, isLate, fundMode,
      unit: hourly ? 'hour' : 'day', fromTime: hourly ? input.from_time : null, toTime: hourly ? input.to_time : null, hours: span ? span.hours : null, span,
      allocation: allocation ? allocation.allocations : [],
    };
  }

  /** Ghi lịch sử; onBehalf = người ủy quyền khi duyệt theo ủy quyền (hiển thị “B (thay mặt A)”). */
  function hist(requestId, userId, action, text, onBehalf = null) {
    db.run('INSERT INTO to_history (request_id, user_id, action, text, created_at, on_behalf_of) VALUES (?, ?, ?, ?, ?, ?)', requestId, userId, action, text, now(), onBehalf || null);
  }
  /** Thông báo người duyệt đơn + người đang được người duyệt ủy quyền. */
  function notifyApprover(x, approverId, title, body, actorId, type = 'timeoff.submit') {
    if (!approverId) return;
    const base = { body: body || null, link: `/timeoff/${x.id}`, entity: 'timeoff_request', entityId: x.id, actorId, type };
    ctx.notify.send([approverId], { ...base, title });
    const ds = delegatesOf(approverId).filter((d) => d !== x.user_id);
    if (ds.length) ctx.notify.send(ds, { ...base, title: `${title} (thay mặt ${nameOf(approverId)}, theo ủy quyền)` });
  }
  function saveDays(requestId, userId, days) {
    db.run('DELETE FROM to_request_days WHERE request_id = ?', requestId);
    for (const d of days) {
      db.run('INSERT INTO to_request_days (request_id, user_id, date, part, portion, from_time, to_time, hours) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        requestId, userId, d.date, d.part, d.portion, d.from_time || null, d.to_time || null, d.hours ?? null);
    }
  }
  const describe = (r) => (r.unit === 'hour'
    ? `${r.type_name}: ${fmtD(r.from_date)} từ ${r.from_time} đến ${r.to_time}, ${fmtH(r.hours)} (${fmtN(r.days)} ngày)`
    : `${r.type_name}: ${fmtD(r.from_date)}${r.from_part !== 'full' ? ` (${PARTS[r.from_part].toLowerCase()})` : ''}`
      + `${r.to_date !== r.from_date || r.to_part !== r.from_part ? ` – ${fmtD(r.to_date)}${r.to_part !== 'full' ? ` (${PARTS[r.to_part].toLowerCase()})` : ''}` : ''}, ${fmtN(r.days)} ngày`);

  /** Tổng hợp nghỉ/vắng đã duyệt trong khoảng [from, to] — dùng cho module Đánh giá KPI. */
  function leaveSummary(userId, from, to) {
    const rows = db.all(`SELECT r.type_code, r.counts_as_working, SUM(d.portion) AS days FROM to_request_days d
                         JOIN to_requests r ON r.id = d.request_id
                         WHERE r.user_id = ? AND r.status = 'approved' AND r.deleted_at IS NULL AND d.date BETWEEN ? AND ?
                         GROUP BY r.type_code, r.counts_as_working`, userId, from, to);
    const byType = {};
    let nonWorkingDays = 0; let businessDays = 0;
    for (const r of rows) {
      byType[r.type_code] = rd((byType[r.type_code] || 0) + r.days);
      if (r.counts_as_working) businessDays += r.days; else nonWorkingDays += r.days;
    }
    const calendarWorkingDays = validDate(from) && validDate(to) && from <= to ? calendar.workingDaysBetween(from, to) : 0;
    nonWorkingDays = rd(nonWorkingDays); businessDays = rd(businessDays);
    return { byType, nonWorkingDays, businessDays, calendarWorkingDays, actualWorkingDays: rd(Math.max(0, calendarWorkingDays - nonWorkingDays)) };
  }

  return {
    PERM, PARTS, STATUS, RULES, KINDS, LEVEL_NAME, FUNDS, FUND_MODES, LEDGER_KINDS, SETTING_DEFAULTS, fmtD, fmtN, fmtH, round2, rd,
    get, getType, userRow, nameOf, hrIds, canManage, canViewAll, canOverridePeriod, canView, canDecide, visibleWhere, isActive, activeUserIds,
    entitlement, balance, resolveApprover, plan, hist, saveDays, describe, leaveSummary, validDate, holidaySet, nextDay, addMonths,
    principalsOf, delegatesOf, canActFor, isDelegateFor, decideMode, notifyApprover, carryExpiry, parseExpiry,
    cfg, hpd, workWindow, hourlySpan, accrualMode, fullAnnual, targetAnnual, syncAnnualLedger, runAccrual, annualCap,
    fundOrder, allocate, saveAllocations, allocationsOf, allocationText, ledgerForRequest, ensureAllocations, ledger,
    compBalance, upsertCompGrant, revokeCompGrant, logExpirations, lockedSheet, lockedMonths, assertPeriod,
  };
}

module.exports = { makeService, PERM, PARTS, STATUS, RULES, KINDS, FUNDS, FUND_MODES, LEDGER_KINDS, SETTING_DEFAULTS, fmtD, fmtN, round2, rd, forbidden, notFound, parseExpiry, DL_SCOPE };
