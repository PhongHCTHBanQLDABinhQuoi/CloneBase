'use strict';
/**
 * Nghiệp vụ dùng chung của module Tài sản công: hằng số, phạm vi xem, sinh mã, tính hao mòn,
 * lịch sử tài sản, nạp dữ liệu có kèm tên danh mục.
 */
const { badRequest, now, today, unaccent } = require('../../core/http');
const diaDanh = require('../../lib/dia-danh');

const PERM = { manage: 'assets.manage', viewAll: 'assets.view_all' };

const STATUS = {
  in_use: 'Đang sử dụng', unused: 'Chưa sử dụng', broken: 'Hỏng', repairing: 'Đang sửa chữa',
  pending_disposal: 'Chờ thanh lý', disposed: 'Đã thanh lý', lost: 'Mất',
};
/** Tình trạng còn theo dõi trên sổ (chưa ghi giảm). */
const ON_BOOK = ['in_use', 'unused', 'broken', 'repairing', 'pending_disposal'];
const KIND = { fixed: 'Tài sản cố định', tool: 'Công cụ, dụng cụ' };
const MOVE_TYPE = {
  allocate: 'Cấp phát, bàn giao', revoke: 'Thu hồi', transfer: 'Điều chuyển',
  repair: 'Sửa chữa, bảo dưỡng', dispose: 'Thanh lý', report: 'Báo hỏng, mất',
};
const MOVE_PREFIX = { allocate: 'BG', revoke: 'TH', transfer: 'DC', repair: 'SC', dispose: 'TL', report: 'BH' };
const MOVE_STATUS = { pending: 'Chờ xác nhận', in_progress: 'Đang thực hiện', done: 'Hoàn thành', rejected: 'Từ chối', cancelled: 'Đã hủy' };
const AUDIT_RESULT = { pending: 'Chưa kiểm', found: 'Có', missing: 'Không có', broken: 'Hỏng', surplus: 'Thừa' };
const FIRST_YEAR_RULES = {
  full: 'Năm đưa vào sử dụng tính đủ hao mòn cả năm',
  months: 'Năm đưa vào sử dụng (và năm ghi giảm) tính theo số tháng sử dụng',
  next_year: 'Năm đưa vào sử dụng chưa tính, bắt đầu tính từ năm sau',
};
const DEFAULTS = {
  code_pattern: '{prefix}-{yyyy}-{seq:4}',
  first_year_rule: 'full',
  fixed_threshold: 10000000,
  maintenance_remind_days: 7,
  store_location_id: null,
  qr_base_url: '',
  place_name: 'Bình Quới',
};

const pad = (n, w = 2) => String(n).padStart(w, '0');
/** Định dạng tiền: 1.234.567 đ */
function fmtMoney(n) {
  if (n === null || n === undefined || n === '') return '';
  const v = Math.round(Number(n) || 0);
  return `${v < 0 ? '-' : ''}${String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} đ`;
}
const fmtDate = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
function addMonths(dateStr, n) {
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number);
  const dt = new Date(y, m - 1 + Number(n), 1);
  const last = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(Math.min(d, last))}`;
}
/** Ngày người dùng nhập: YYYY-MM-DD, DD/MM/YYYY, D/M/YYYY, MM/YYYY, YYYY. */
function parseDateLoose(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  m = s.match(/^(\d{1,2})[/.-](\d{4})$/);
  if (m) return `${m[2]}-${pad(m[1])}-01`;
  m = s.match(/^(\d{4})$/);
  if (m) return `${m[1]}-01-01`;
  return undefined; // không hợp lệ
}
/** Số tiền: "20.000.000", "20,000,000", "20000000 đ" → 20000000 */
function parseMoney(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : undefined;
  const s = String(v).replace(/vnđ|vnd|[đĐ\s]/gi, '');
  if (!s) return null;
  if (/^-?\d+$/.test(s)) return Number(s);
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ''));
  // Có phần lẻ: "1.234.567,50" / "1,234,567.50" / "1234,5" → làm tròn đồng
  let m = s.match(/^(-?\d{1,3}(?:([.,])\d{3})*)([.,])(\d{1,2})$/);
  if (m && m[2] && m[2] !== m[3]) return Math.round(Number(`${m[1].replace(/[.,]/g, '')}.${m[4]}`));
  m = s.match(/^(-?\d+)[.,](\d{1,2})$/);
  if (m) return Math.round(Number(`${m[1]}.${m[2]}`));
  return undefined;
}

/**
 * Lấy mã tài sản từ nội dung quét/nhập: chấp nhận mã thuần, liên kết .../#/assets/code/<mã>
 * hoặc .../#/assets/<id>.
 */
function parseCodeInput(s) {
  const str = String(s || '').trim();
  if (!str) return {};
  for (const tok of str.split(/\s+/)) {
    const m = tok.match(/\/assets\/code\/([^/?#\s]+)/);
    if (m) { try { return { code: decodeURIComponent(m[1]) }; } catch { return { code: m[1] }; } }
    const m2 = tok.match(/#\/assets\/(\d+)(?:$|[/?])/);
    if (m2) return { id: Number(m2[1]) };
  }
  return { code: str.split(/\s+/)[0] };
}

const ASSET_SELECT = `SELECT a.*, c.name AS category_name, c.code AS category_code, c.depreciation_rate AS cat_rate,
    c.useful_life_years AS cat_life, c.maintenance_months AS cat_maint,
    d.name AS department_name, u.full_name AS holder_name, l.name AS location_name, s.name AS source_name
  FROM ast_assets a
  LEFT JOIN ast_categories c ON c.id = a.category_id
  LEFT JOIN departments d ON d.id = a.department_id
  LEFT JOIN users u ON u.id = a.holder_id
  LEFT JOIN ast_locations l ON l.id = a.location_id
  LEFT JOIN ast_sources s ON s.id = a.source_id`;

function makeService(ctx) {
  const { db, rbac, settings } = ctx;
  const cfg = (k) => {
    if (k === 'place_name') return diaDanh(settings, settings.get('assets.place_name', ''));
    const v = settings.get(`assets.${k}`, DEFAULTS[k]);
    return v === undefined || v === null || v === '' ? DEFAULTS[k] : v;
  };
  const curYear = () => Number(today().slice(0, 4));

  const getAsset = (id) => db.get('SELECT * FROM ast_assets WHERE id = ? AND deleted_at IS NULL', id);
  const getAssetFull = (id) => db.get(`${ASSET_SELECT} WHERE a.id = ? AND a.deleted_at IS NULL`, id);
  const getCategory = (id) => db.get('SELECT * FROM ast_categories WHERE id = ? AND deleted_at IS NULL', id);
  const getMove = (id) => db.get('SELECT * FROM ast_moves WHERE id = ? AND deleted_at IS NULL', id);
  const getAudit = (id) => db.get('SELECT * FROM ast_audits WHERE id = ? AND deleted_at IS NULL', id);
  const nameOf = (uid) => (uid ? (db.get('SELECT full_name FROM users WHERE id = ?', uid) || {}).full_name || '' : '');
  const deptOf = (uid) => (uid ? (db.get('SELECT department_id FROM users WHERE id = ?', uid) || {}).department_id || null : null);
  const deptName = (id) => (id ? db.value('SELECT name FROM departments WHERE id = ?', id) || '' : '');
  const locName = (id) => (id ? db.value('SELECT name FROM ast_locations WHERE id = ?', id) || '' : '');

  // ------------------------------------------------------------------ Phạm vi xem
  const canManage = (user) => rbac.can(user, PERM.manage);
  /**
   * Phạm vi dữ liệu: { all } — quản lý tài sản / có quyền xem toàn bộ;
   * { deptIds } — trưởng/phó phòng (kể cả khi quyền xem toàn bộ chỉ đến từ vai trò 'manager') chỉ thấy phòng mình quản lý.
   */
  function scopeOf(user) {
    if (!user) return { all: false, deptIds: [] };
    if (user.__astScope) return user.__astScope;
    let s;
    if (canManage(user)) s = { all: true, manage: true };
    else if (rbac.can(user, PERM.viewAll)) {
      const other = db.get(`SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN role_permissions rp ON rp.role_id = r.id
                            WHERE ur.user_id = ? AND r.code <> 'manager' AND rp.perm_code = ? LIMIT 1`, user.id, PERM.viewAll);
      s = other ? { all: true } : { all: false, deptIds: user.managedDeptIds || [] };
    } else s = { all: false, deptIds: user.managedDeptIds || [] };
    if (!s.deptIds) s.deptIds = [];
    try { Object.defineProperty(user, '__astScope', { value: s, enumerable: false, configurable: true }); } catch (_) { /* bỏ qua */ }
    return s;
  }
  const canReport = (user) => { const s = scopeOf(user); return s.all || s.deptIds.length > 0; };

  function visibleWhere(user, alias = 'a') {
    const s = scopeOf(user);
    if (s.all) return { where: '1=1', params: [] };
    let where = `(${alias}.holder_id = ?`;
    const params = [user.id];
    if (s.deptIds.length) { where += ` OR ${alias}.department_id IN (${s.deptIds.map(() => '?').join(',')})`; params.push(...s.deptIds); }
    return { where: `${where})`, params };
  }
  function inOpenAuditTeam(user, assetId) {
    return !!db.get(`SELECT 1 FROM ast_audit_items it JOIN ast_audits au ON au.id = it.audit_id
                     WHERE it.asset_id = ? AND au.deleted_at IS NULL AND (au.leader_id = ? OR au.created_by = ?
                       OR EXISTS (SELECT 1 FROM ast_audit_members m WHERE m.audit_id = au.id AND m.user_id = ?)) LIMIT 1`,
    assetId, user.id, user.id, user.id);
  }
  function canView(user, a) {
    if (!a || !user) return false;
    const s = scopeOf(user);
    if (s.all || a.holder_id === user.id) return true;
    if (a.department_id && s.deptIds.includes(a.department_id)) return true;
    // Người từng giao/nhận/báo hỏng tài sản, thành viên tổ kiểm kê
    if (db.get(`SELECT 1 FROM ast_move_items i JOIN ast_moves m ON m.id = i.move_id WHERE i.asset_id = ? AND m.deleted_at IS NULL
                AND (m.created_by = ? OR m.to_user_id = ? OR m.from_user_id = ? OR m.giver_id = ? OR m.receiver_id = ? OR i.from_holder_id = ?) LIMIT 1`,
    a.id, user.id, user.id, user.id, user.id, user.id, user.id)) return true;
    return inOpenAuditTeam(user, a.id);
  }
  /** Người được báo hỏng/mất: người đang giữ, trưởng phòng sử dụng, quản lý tài sản. */
  function canReportBroken(user, a) {
    if (!a) return false;
    const s = scopeOf(user);
    return s.manage || a.holder_id === user.id || (a.department_id && (user.managedDeptIds || []).includes(a.department_id));
  }
  function canViewMove(user, m) {
    if (!m) return false;
    const s = scopeOf(user);
    if (s.all) return true;
    if ([m.created_by, m.to_user_id, m.from_user_id, m.giver_id, m.receiver_id].includes(user.id)) return true;
    if (s.deptIds.length && (s.deptIds.includes(m.to_dept_id) || s.deptIds.includes(m.from_dept_id))) return true;
    return !!db.get(`SELECT 1 FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id
                     WHERE i.move_id = ? AND (a.holder_id = ? OR i.from_holder_id = ? ${s.deptIds.length ? `OR a.department_id IN (${s.deptIds.map(() => '?').join(',')}) OR i.from_dept_id IN (${s.deptIds.map(() => '?').join(',')})` : ''}) LIMIT 1`,
    m.id, user.id, user.id, ...s.deptIds, ...s.deptIds);
  }
  function auditRole(user, au) {
    if (!au) return null;
    if (canManage(user)) return 'manage';
    if (au.leader_id === user.id || db.get('SELECT 1 FROM ast_audit_members WHERE audit_id = ? AND user_id = ?', au.id, user.id)) return 'team';
    if (scopeOf(user).all) return 'view';
    return null;
  }

  // ------------------------------------------------------------------ Mã tự sinh
  function nextSeq(key) {
    db.run('INSERT INTO ast_counters (key, last) VALUES (?, 1) ON CONFLICT(key) DO UPDATE SET last = last + 1', key);
    return db.value('SELECT last FROM ast_counters WHERE key = ?', key);
  }
  const cleanPrefix = (s) => String(s || 'TS').toUpperCase().replace(/[^A-Z0-9_.-]/g, '') || 'TS';
  /** Mã tài sản theo mẫu cấu hình: {prefix} {yyyy} {yy} {seq} {seq:N} — đếm riêng theo tiền tố + năm. */
  function genAssetCode(cat, dateStr) {
    const pattern = String(cfg('code_pattern') || DEFAULTS.code_pattern);
    const prefix = cleanPrefix(cat.code_prefix || cat.code);
    const year = String(dateStr || today()).slice(0, 4);
    const key = `asset|${prefix}|${/\{yy(yy)?\}/.test(pattern) ? year : ''}`;
    for (let i = 0; i < 1000; i++) {
      const seq = nextSeq(key);
      const code = pattern
        .replace(/\{prefix\}/g, prefix).replace(/\{yyyy\}/g, year).replace(/\{yy\}/g, year.slice(2))
        .replace(/\{seq(?::(\d+))?\}/g, (_, w) => pad(seq, Number(w) || 1));
      if (!db.get('SELECT 1 FROM ast_assets WHERE code = ? AND deleted_at IS NULL', code)) return code;
    }
    throw badRequest('Không sinh được mã tài sản — kiểm tra mẫu mã');
  }
  function genMoveCode(type, dateStr) {
    const year = String(dateStr || today()).slice(0, 4);
    return `${MOVE_PREFIX[type] || 'BB'}-${year}-${pad(nextSeq(`move|${type}|${year}`), 3)}`;
  }
  const genAuditCode = (dateStr) => {
    const year = String(dateStr || today()).slice(0, 4);
    return `KK-${year}-${pad(nextSeq(`audit|${year}`), 2)}`;
  };

  // ------------------------------------------------------------------ Hao mòn (phương pháp đường thẳng)
  /** Đọc hao mòn đã chốt: Map(assetId → Map(year → row)). */
  function loadClosed(assetIds) {
    const map = new Map();
    let rows;
    if (assetIds && assetIds.length && assetIds.length <= 300) {
      rows = db.all(`SELECT asset_id, year, amount, accumulated, remaining, rate FROM ast_depreciation WHERE asset_id IN (${assetIds.map(() => '?').join(',')})`, ...assetIds);
    } else if (assetIds && !assetIds.length) rows = [];
    else rows = db.all('SELECT asset_id, year, amount, accumulated, remaining, rate FROM ast_depreciation');
    for (const r of rows) {
      if (!map.has(r.asset_id)) map.set(r.asset_id, new Map());
      map.get(r.asset_id).set(r.year, r);
    }
    return map;
  }
  const effRate = (a) => {
    const r = a.depreciation_rate !== null && a.depreciation_rate !== undefined ? a.depreciation_rate : a.cat_rate;
    return Number(r) || 0;
  };
  /**
   * Bảng hao mòn của một tài sản đến hết năm toYear.
   * Mức hao mòn năm = Nguyên giá × Tỷ lệ hao mòn (%/năm); lũy kế không vượt nguyên giá; năm đã chốt lấy số đã chốt.
   * Quy tắc năm đầu cấu hình: full | months | next_year.
   */
  function schedule(a, toYear, closedMap, rule = cfg('first_year_rule')) {
    const rate = effRate(a);
    const cost = Math.max(0, Number(a.original_cost) || 0);
    const start = a.in_use_date || a.purchase_date;
    const res = { rate, annual: 0, rows: [], accumulated: 0, remaining: cost, amount_year: 0, accumulated_begin: 0, start_year: null, end_year: null };
    const hasOpening = a.opening_depreciation !== null && a.opening_depreciation !== undefined && a.opening_depreciation !== '';
    if (!(rate > 0) || !cost || !start) {
      if (hasOpening) { res.accumulated = Math.min(cost, Math.max(0, Number(a.opening_depreciation))); res.remaining = cost - res.accumulated; res.accumulated_begin = res.accumulated; }
      return res;
    }
    const annual = Math.round((cost * rate) / 100);
    res.annual = annual;
    const sy = Number(start.slice(0, 4)); const sm = Number(start.slice(5, 7)) || 1;
    const dy = a.decrease_date ? Number(a.decrease_date.slice(0, 4)) : null;
    const dm = a.decrease_date ? Number(a.decrease_date.slice(5, 7)) || 12 : 12;
    res.start_year = sy;
    let acc = 0; let y = sy;
    if (hasOpening && a.opening_year) {
      acc = Math.min(cost, Math.max(0, Number(a.opening_depreciation)));
      y = Math.max(sy, Number(a.opening_year) + 1);
      res.opening = { year: Number(a.opening_year), accumulated: acc };
    }
    const closed = closedMap ? closedMap.get(a.id) : null;
    for (; y <= toYear; y++) {
      if (dy !== null && y > dy) break;
      const c = closed && closed.get(y);
      let amt;
      if (c) { amt = c.amount; acc = c.accumulated; } else {
        const firstM = y === sy ? sm : 1; const lastM = dy !== null && y === dy ? dm : 12;
        const months = Math.max(0, lastM - firstM + 1);
        if (rule === 'months') amt = Math.round((annual * months) / 12);
        else if (rule === 'next_year') amt = y === sy ? 0 : annual;
        else amt = months > 0 ? annual : 0;
        amt = Math.max(0, Math.min(amt, cost - acc));
        acc += amt;
      }
      res.rows.push({ year: y, amount: amt, accumulated: acc, remaining: cost - acc, closed: !!c });
      if (acc >= cost && !res.end_year) res.end_year = y;
    }
    res.accumulated = acc; res.remaining = cost - acc;
    const last = res.rows[res.rows.length - 1];
    res.amount_year = last && last.year === toYear ? last.amount : 0;
    res.accumulated_begin = acc - res.amount_year;
    return res;
  }
  /** Bảng hao mòn đầy đủ (tới khi hết hao mòn, tối thiểu tới năm hiện tại). */
  function fullSchedule(a) {
    const rate = effRate(a);
    const start = a.in_use_date || a.purchase_date;
    const sy = start ? Number(start.slice(0, 4)) : curYear();
    const life = rate > 0 ? Math.ceil(100 / rate) + 1 : 0;
    const to = Math.min(sy + 150, Math.max(curYear(), sy + life));
    const s = schedule(a, to, loadClosed([a.id]));
    // Bỏ các năm sau khi đã hết hao mòn (trừ khi chưa tới năm hiện tại)
    if (s.end_year) s.rows = s.rows.filter((x) => x.year <= Math.max(s.end_year, curYear()));
    return s;
  }
  /** Gắn giá trị hao mòn/giá trị còn lại đến hết năm `year` vào danh sách tài sản. */
  function decorateValues(rows, year = curYear()) {
    const closed = loadClosed(rows.length > 300 ? null : rows.map((r) => r.id));
    const rule = cfg('first_year_rule');
    for (const a of rows) {
      const s = schedule(a, year, closed, rule);
      a.rate = s.rate; a.annual_amount = s.annual; a.accumulated = s.accumulated; a.remaining = s.remaining;
      a.amount_year = s.amount_year; a.accumulated_begin = s.accumulated_begin; a.value_year = year;
    }
    return rows;
  }

  // ------------------------------------------------------------------ Lịch sử, tiện ích
  function hist(assetId, userId, action, text, extra = {}) {
    db.run('INSERT INTO ast_history (asset_id, user_id, action, text, move_id, audit_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      assetId, userId || null, action, String(text || '').slice(0, 1000), extra.moveId || null, extra.auditId || null, now());
  }
  /** Người nhận thông báo nghiệp vụ tài sản: người được cấp đúng quyền assets.manage (không tính quản trị '*'). */
  function managerIds() {
    const ids = rbac.usersWithPerm(PERM.manage, { exact: true });
    return ids.length ? ids : rbac.usersWithPerm(PERM.manage);
  }
  /** Ngày giới hạn "đến hạn bảo dưỡng" = hôm nay + số ngày nhắc trước. */
  function maintenanceLimit() {
    const d = new Date(); d.setDate(d.getDate() + (Number(cfg('maintenance_remind_days')) || 0));
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  const maintMonths = (a) => (a.maintenance_months || a.cat_maint || (a.category_id ? db.value('SELECT maintenance_months FROM ast_categories WHERE id = ?', a.category_id) : null) || null);
  /** Lưu số đã chốt hao mòn cho năm `year` (ghi đè nếu chạy lại). */
  function closeYear(user, year, note) {
    const rows = db.all(`${ASSET_SELECT} WHERE a.deleted_at IS NULL`);
    const closed = loadClosed(null);
    // Chạy lại: bỏ số đã chốt của chính năm này để tính lại
    for (const m of closed.values()) m.delete(year);
    const rule = cfg('first_year_rule');
    const t = now();
    const out = { year, asset_count: 0, total_cost: 0, total_amount: 0, total_accumulated: 0, total_remaining: 0 };
    db.run('DELETE FROM ast_depreciation WHERE year = ?', year);
    db.run('DELETE FROM ast_depreciation_runs WHERE year = ?', year);
    const runId = db.insert('ast_depreciation_runs', { year, rule, note: note || null, run_by: user.id, run_at: t });
    for (const a of rows) {
      const s = schedule(a, year, closed, rule);
      const row = s.rows.find((x) => x.year === year);
      if (!row) continue; // chưa sử dụng / đã ghi giảm trước năm / không tính hao mòn
      db.run(`INSERT INTO ast_depreciation (asset_id, year, run_id, original_cost, rate, amount, accumulated, remaining, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, a.id, year, runId, a.original_cost, s.rate, row.amount, row.accumulated, row.remaining, t);
      out.asset_count++; out.total_cost += a.original_cost || 0; out.total_amount += row.amount;
      out.total_accumulated += row.accumulated; out.total_remaining += row.remaining;
    }
    db.update('ast_depreciation_runs', runId, {
      asset_count: out.asset_count, total_cost: out.total_cost, total_amount: out.total_amount,
      total_accumulated: out.total_accumulated, total_remaining: out.total_remaining,
    });
    return { id: runId, ...out };
  }

  /** Tìm theo mã hoặc tên (không dấu) trong danh mục — dùng khi nhập CSV. */
  function matchLookup(list, value, keys = ['code', 'name']) {
    const v = unaccent(String(value || '').trim());
    if (!v) return null;
    for (const k of keys) { const f = list.find((x) => x[k] && unaccent(x[k]) === v); if (f) return f; }
    return null;
  }

  return {
    PERM, cfg, curYear, getAsset, getAssetFull, getCategory, getMove, getAudit, nameOf, deptOf, deptName, locName,
    canManage, scopeOf, canReport, visibleWhere, canView, canReportBroken, canViewMove, auditRole,
    nextSeq, genAssetCode, genMoveCode, genAuditCode, loadClosed, effRate, schedule, fullSchedule, decorateValues,
    hist, managerIds, maintMonths, maintenanceLimit, closeYear, matchLookup,
  };
}

module.exports = {
  PERM, STATUS, ON_BOOK, KIND, MOVE_TYPE, MOVE_PREFIX, MOVE_STATUS, AUDIT_RESULT, FIRST_YEAR_RULES, DEFAULTS, ASSET_SELECT,
  fmtMoney, fmtDate, addMonths, parseDateLoose, parseMoney, parseCodeInput, makeService,
};
