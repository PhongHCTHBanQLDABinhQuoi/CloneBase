'use strict';
/**
 * Dịch vụ dùng chung của module Lương: phân quyền (không cộng quyền '*'), định nghĩa bảng lương của kỳ,
 * tính dòng, tổng theo phòng/toàn Ban, đọc số kiểu Việt Nam, đọc dữ liệu dán từ Excel / CSV.
 */
const { badRequest, forbidden, notFound, now, unaccent } = require('../../core/http');
const F = require('./formula');
const { makeConfig } = require('./config');
const { makeSources } = require('./sources');
const W = require('./words');

const PERM = { manage: 'payroll.manage', approve: 'payroll.approve', viewAll: 'payroll.view_all' };
const STATUS = { draft: 'Nháp', pending: 'Chờ duyệt', approved: 'Đã duyệt', sent: 'Đã gửi phiếu' };
const ADV_STATUS = { pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Không duyệt', cancelled: 'Đã hủy' };
/** Thứ tự nhóm trên phiếu lương; "Đơn vị đóng" là phần cơ quan đóng, không trừ vào lương. */
const GROUP_LABEL = { info: 'Thông tin', income: 'Thu nhập', deduction: 'Khấu trừ', total: 'Tổng', employer: 'Đơn vị đóng (không trừ vào lương)' };
const KIND_LABEL = { number: 'Số', money: 'Tiền', text: 'Văn bản', coef: 'Hệ số' };
const PERIOD_KIND = { monthly: 'Hằng tháng', summary: 'Tổng hợp' };
/**
 * Vai trò của cột (mỗi vai trò tối đa một cột trong mẫu) — dùng cho quyết toán thuế, thu nhập năm, tệp chuyển khoản.
 * Mẫu cũ chưa gán vai trò thì nhận theo mã cột quen thuộc (FALLBACK).
 */
const ROLES = {
  gross: 'Tổng thu nhập',
  taxable: 'Thu nhập chịu thuế',
  insurance: 'Bảo hiểm bắt buộc người lao động đóng',
  family: 'Giảm trừ gia cảnh',
  npt: 'Số người phụ thuộc',
  assessable: 'Thu nhập tính thuế',
  tax: 'Thuế TNCN đã khấu trừ',
  net: 'Thực lĩnh (số tiền chuyển khoản)',
};
const ROLE_FALLBACK = {
  gross: ['TONG_THU_NHAP'], taxable: ['TN_CHIU_THUE', 'THU_NHAP_CHIU_THUE'], insurance: ['BH_BAT_BUOC'],
  family: ['GIAM_TRU_GC', 'GIAM_TRU_GIA_CANH'], npt: ['SO_NPT'], assessable: ['TN_TINH_THUE', 'THU_NHAP_TINH_THUE'],
  tax: ['THUE', 'THUE_TNCN'], net: ['THUC_LINH'],
};
const MAX_ABS = 1e13;

/**
 * Quyền lương kiểm tra TRỰC TIẾP trên tập quyền của người dùng — tài khoản quản trị hệ thống (quyền '*')
 * KHÔNG tự động có quyền xem số liệu lương.
 */
const has = (user, perm) => !!user && !!user.perms && user.perms.has(perm);
const canManage = (u) => has(u, PERM.manage);
const canApprove = (u) => has(u, PERM.approve);
const canViewAll = (u) => has(u, PERM.viewAll);
/** Được đọc bảng lương toàn Ban (lập, duyệt hoặc xem toàn bộ). */
const canRead = (u) => canManage(u) || canApprove(u) || canViewAll(u);

/** Middleware: cần ít nhất một trong các quyền (không tính '*'). */
const need = (...perms) => (req, res, next) => {
  if (perms.some((p) => has(req.user, p))) return next();
  next(forbidden('Bạn không có quyền truy cập dữ liệu lương'));
};

const normName = (s) => unaccent(String(s || '')).replace(/[^a-z0-9]/g, '');
const monthLabel = (p) => `${String(p.month).padStart(2, '0')}/${p.year}`;
const clean = (x) => (Number.isFinite(x) ? Number(Number(x).toPrecision(15)) : x);

/**
 * Đọc số kiểu Việt Nam / Excel: "12.500.000", "12,500,000", "2,34", "(1.000)", "8%", "1 250 000 đ", "-".
 * kind 'money': một dấu phân cách đi kèm đúng 3 chữ số được hiểu là phân cách hàng nghìn ("12.500" = 12500).
 * kind 'number' / 'coef': một dấu phân cách duy nhất là dấu thập phân ("2,34" = 2.34).
 */
function parseNumber(raw, kind = 'number') {
  if (raw === null || raw === undefined) return { value: null };
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return { error: 'Số không hợp lệ' };
    if (Math.abs(raw) > MAX_ABS) return { error: 'Số quá lớn' };
    return { value: raw };
  }
  let s = String(raw).trim();
  if (!s) return { value: null };
  if (/^[-–]+$/.test(s)) return { value: 0 }; // định dạng kế toán hiển thị số 0 là "-"
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  s = s.replace(/[\s  ']/g, '').replace(/(vnđ|vnd|đồng|dong|đ|₫)$/i, '');
  if (s.startsWith('-') || s.startsWith('−')) { neg = !neg; s = s.slice(1); } else if (s.startsWith('+')) s = s.slice(1);
  let pct = false;
  if (s.endsWith('%')) { pct = true; s = s.slice(0, -1); }
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return { error: `"${String(raw).slice(0, 40)}" không phải là số` };
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  let norm;
  if (lastDot >= 0 && lastComma >= 0) {
    const dec = lastDot > lastComma ? '.' : ',';
    const th = dec === '.' ? ',' : '.';
    const [intPart, frac, ...rest] = s.split(dec);
    if (rest.length) return { error: `"${raw}" không phải là số` };
    const groups = intPart.split(th);
    if (groups.slice(1).some((g) => g.length !== 3) || frac.includes(th)) return { error: `"${raw}" sai dấu phân cách hàng nghìn` };
    norm = `${groups.join('')}.${frac}`;
  } else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastComma >= 0 ? ',' : '.';
    const parts = s.split(sep);
    if (parts.length > 2) {
      if (parts.slice(1).some((g) => g.length !== 3) || !parts[0]) return { error: `"${raw}" sai dấu phân cách hàng nghìn` };
      norm = parts.join('');
    } else if (kind === 'money' && parts[1].length === 3 && parts[0].length >= 1 && parts[0].length <= 3 && !pct) {
      norm = parts.join('');
    } else {
      norm = `${parts[0] || '0'}.${parts[1]}`;
    }
  } else norm = s;
  let v = Number(norm);
  if (!Number.isFinite(v)) return { error: `"${raw}" không phải là số` };
  if (pct) v /= 100;
  if (neg) v = -v;
  if (Math.abs(v) > MAX_ABS) return { error: 'Số quá lớn' };
  return { value: clean(v) };
}

/** Chuẩn hóa giá trị ô theo kiểu cột. Trả về { value } hoặc { error }. */
function parseCell(col, raw) {
  if (col.kind === 'text') {
    const s = raw === null || raw === undefined ? '' : String(raw).trim();
    if (s.length > 500) return { error: `Cột ${col.name}: tối đa 500 ký tự` };
    return { value: s || null };
  }
  const r = parseNumber(raw, col.kind);
  if (r.error) return { error: `Cột ${col.name}: ${r.error}` };
  return r;
}

/** Đọc văn bản tách tab (dán từ Excel) hoặc CSV (dấu phẩy / chấm phẩy), có hỗ trợ ngoặc kép. */
function parseDelimited(text) {
  text = String(text || '').replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/).find((l) => l.trim()) || '';
  const count = (ch) => firstLine.split(ch).length - 1;
  const delim = count('\t') > 0 ? '\t' : (count(';') > count(',') ? ';' : ',');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else { if (c === '\n') line++; field += c; }
      continue;
    }
    if (c === '"' && field === '') { quoted = true; continue; }
    if (c === delim) { row.push(field); field = ''; continue; }
    if (c === '\r') continue;
    if (c === '\n') {
      row.push(field); rows.push({ line: rowLine, cells: row });
      row = []; field = ''; line++; rowLine = line;
      continue;
    }
    field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push({ line: rowLine, cells: row }); }
  return {
    delimiter: delim === '\t' ? 'tab' : delim === ';' ? 'semicolon' : 'comma',
    rows: rows.filter((r) => r.cells.some((x) => String(x).trim() !== '')),
  };
}

const ID_HEADERS = ['tendangnhap', 'taikhoan', 'username', 'user', 'tendn', 'login', 'matk', 'tentaikhoan'];
const NAME_HEADERS = ['hovaten', 'hoten', 'fullname', 'hotennhanvien', 'hovatennhanvien'];
const IGNORE_HEADERS = ['stt', 'tt', 'sott', 'phong', 'phongban', 'donvi', 'chucdanh', 'chucvu'];

function makeService(ctx) {
  const { db } = ctx;
  const config = makeConfig(ctx);
  const sources = makeSources(ctx, config);

  // ---------------------------------------------------------------- Mẫu bảng lương
  const getTemplate = (id) => db.get('SELECT * FROM pr_templates WHERE id = ? AND deleted_at IS NULL', id);
  const templateColumns = (tid) => db.all('SELECT * FROM pr_columns WHERE template_id = ? AND deleted_at IS NULL ORDER BY sort_order, id', tid);
  const templateConstants = (tid) => db.all('SELECT * FROM pr_constants WHERE template_id = ? AND deleted_at IS NULL ORDER BY sort_order, id', tid);
  const colOut = (c) => ({
    code: c.code, name: c.name, kind: c.kind, grp: c.grp, formula: c.formula || null, source: c.source || null, role: c.role || null,
    show_on_slip: c.show_on_slip ? 1 : 0, note: c.note || null,
  });
  const constOut = (c) => ({ code: c.code, name: c.name, value: Number(c.value), source: c.source || null, note: c.note || null });
  /** Ảnh chụp định nghĩa của mẫu (dùng khi lập kỳ lương). */
  function snapshotTemplate(tid) {
    return { columns: templateColumns(tid).map(colOut), constants: templateConstants(tid).map(constOut) };
  }

  /** Kiểm tra bổ sung ngoài công thức: nguồn dữ liệu, vai trò. Trả về [{code, field, message}]. */
  function checkExtras(def) {
    const errors = [];
    const roles = new Map();
    for (const c of def.columns) {
      if (c.source) {
        if (!sources.validSource(c.source)) errors.push({ code: c.code, field: 'source', message: `Cột ${c.code}: nguồn dữ liệu "${c.source}" không hợp lệ` });
        else if (c.kind === 'text') errors.push({ code: c.code, field: 'source', message: `Cột văn bản ${c.code} không lấy dữ liệu hệ thống được` });
        if (c.source.startsWith('sum:') && c.source.slice(4) === c.code) errors.push({ code: c.code, field: 'source', message: `Cột ${c.code}: mã cột cần cộng là mã cột của kỳ nguồn` });
      }
      if (c.role) {
        if (!ROLES[c.role]) errors.push({ code: c.code, field: 'role', message: `Cột ${c.code}: vai trò không hợp lệ` });
        else if (roles.has(c.role)) errors.push({ code: c.code, field: 'role', message: `Vai trò "${ROLES[c.role]}" đã gán cho cột ${roles.get(c.role)}` });
        else roles.set(c.role, c.code);
        if (c.kind === 'text') errors.push({ code: c.code, field: 'role', message: `Cột văn bản ${c.code} không gán vai trò được` });
      }
    }
    for (const c of def.constants) {
      if (c.source && !sources.validSource(c.source, { forConstant: true })) errors.push({ code: c.code, field: 'source', message: `Hằng số ${c.code}: liên kết cấu hình không hợp lệ` });
    }
    return errors;
  }
  /** Hằng số liên kết cấu hình lấy giá trị theo ngày (khi tạo/kiểm tra mẫu, khi lập kỳ). */
  function applyConfigConstants(def, date) {
    const res = config.resolve(date);
    for (const c of def.constants) {
      if (!c.source || !c.source.startsWith('cfg.')) continue;
      const v = res.values[c.source.slice(4)];
      if (v !== null && v !== undefined) c.value = v;
    }
    def.tax = res.tax;
    def.cfg_date = date;
    return def;
  }

  // ---------------------------------------------------------------- Kỳ lương
  const getPeriod = (id) => db.get(`SELECT p.*, t.name AS template_name FROM pr_periods p LEFT JOIN pr_templates t ON t.id = p.template_id
                                    WHERE p.id = ? AND p.deleted_at IS NULL`, id);
  function loadPeriod(id) {
    const p = getPeriod(id);
    if (!p) throw notFound('Không tìm thấy kỳ lương');
    return p;
  }
  const periodDate = (p) => `${p.year}-${String(p.month).padStart(2, '0')}-01`;
  function defOf(p) {
    let d = {};
    try { d = JSON.parse(p.def_json || '{}'); } catch { d = {}; }
    return {
      columns: Array.isArray(d.columns) ? d.columns : [], constants: Array.isArray(d.constants) ? d.constants : [],
      tax: d.tax && Array.isArray(d.tax.brackets) ? d.tax : null, cfg_date: d.cfg_date || null,
    };
  }
  function compileDef(def) {
    return F.compile(def.columns, def.constants, { normName });
  }
  /** Môi trường tính công thức: biểu thuế của kỳ (kỳ cũ chưa chụp biểu thuế thì lấy theo cấu hình tại tháng của kỳ). */
  function envOf(p, def = defOf(p)) {
    if (def.tax && Array.isArray(def.tax.brackets)) return { tax: def.tax.brackets };
    const r = config.resolve(periodDate(p));
    return { tax: r.tax ? r.tax.brackets : null };
  }

  const parseJson = (s) => { try { return JSON.parse(s || '{}') || {}; } catch { return {}; } };
  function rowOut(r) {
    return {
      id: r.id, user_id: r.user_id, username: r.username, full_name: r.full_name, title: r.title,
      department_id: r.department_id, department_name: r.department_name,
      data: parseJson(r.data), calc: parseJson(r.calc), errors: parseJson(r.errors), warnings: parseJson(r.warnings),
    };
  }
  function periodRows(pid) {
    return db.all(`SELECT r.* FROM pr_rows r LEFT JOIN departments d ON d.id = r.department_id LEFT JOIN users u ON u.id = r.user_id
                   WHERE r.period_id = ? AND r.deleted_at IS NULL
                   ORDER BY COALESCE(d.sort_order, 9999), COALESCE(r.department_name, 'zzz'), COALESCE(r.department_id, 0),
                            COALESCE(u.sort_order, 100), r.full_name`, pid).map(rowOut);
  }
  const valueOf = (def, row, code) => {
    const col = def.columns.find((c) => c.code === code);
    if (!col) return null;
    return col.formula ? row.calc[code] ?? null : row.data[code] ?? null;
  };
  /** Mã cột giữ vai trò role trong định nghĩa (hoặc mã quen thuộc với mẫu cũ). */
  function roleCode(def, role) {
    const c = def.columns.find((x) => x.role === role);
    if (c) return c.code;
    for (const code of ROLE_FALLBACK[role] || []) {
      const x = def.columns.find((y) => y.code === code && y.kind !== 'text' && !def.columns.some((z) => z.role === role));
      if (x) return x.code;
    }
    return null;
  }
  const roleValue = (def, row, role) => { const code = roleCode(def, role); return code ? valueOf(def, row, code) : null; };

  /** Tính lại một dòng (theo định nghĩa đã biên dịch) và lưu. */
  function recomputeRow(compiled, rowId, data, env = {}) {
    const { calc, errors } = F.computeRow(compiled, data, env);
    db.run('UPDATE pr_rows SET data = ?, calc = ?, errors = ?, updated_at = ? WHERE id = ?',
      JSON.stringify(data), JSON.stringify(calc), Object.keys(errors).length ? JSON.stringify(errors) : null, now(), rowId);
    return { calc, errors };
  }
  function recomputeAll(p) {
    const def = defOf(p);
    const compiled = compileDef(def);
    if (!compiled.ok) throw badRequest(compiled.errors[0].message);
    const env = envOf(p, def);
    db.tx(() => {
      for (const r of db.all('SELECT id, data FROM pr_rows WHERE period_id = ? AND deleted_at IS NULL', p.id)) {
        recomputeRow(compiled, r.id, parseJson(r.data), env);
      }
    });
  }

  /** Tổng các cột số/tiền theo phòng và toàn Ban. */
  function totals(def, rows) {
    const codes = def.columns.filter((c) => c.kind === 'money' || c.kind === 'number').map((c) => c.code);
    const depts = new Map();
    const all = { count: 0, sums: {} };
    for (const r of rows) {
      const key = r.department_id || 0;
      if (!depts.has(key)) depts.set(key, { department_id: r.department_id || null, department_name: r.department_name || 'Chưa xếp phòng', count: 0, sums: {} });
      const d = depts.get(key);
      d.count++; all.count++;
      for (const code of codes) {
        const v = valueOf(def, r, code);
        if (typeof v !== 'number') continue;
        d.sums[code] = clean((d.sums[code] || 0) + v);
        all.sums[code] = clean((all.sums[code] || 0) + v);
      }
    }
    return { departments: [...depts.values()], all };
  }

  /** Thêm người vào kỳ lương (chụp lại họ tên, chức danh, phòng tại thời điểm thêm). */
  function addRows(p, userIds, compiled, env = envOf(p)) {
    let added = 0;
    const t = now();
    for (const uid of [...new Set(userIds.map(Number).filter(Boolean))]) {
      if (db.get('SELECT 1 FROM pr_rows WHERE period_id = ? AND user_id = ? AND deleted_at IS NULL', p.id, uid)) continue;
      const u = db.get(`SELECT u.id, u.username, u.full_name, u.title, u.department_id, d.name AS department_name
                        FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE u.id = ? AND u.deleted_at IS NULL`, uid);
      if (!u) continue;
      const { calc, errors } = F.computeRow(compiled, {}, env);
      db.insert('pr_rows', {
        period_id: p.id, user_id: u.id, username: u.username, full_name: u.full_name, title: u.title || null,
        department_id: u.department_id || null, department_name: u.department_name || null,
        data: '{}', calc: JSON.stringify(calc), errors: Object.keys(errors).length ? JSON.stringify(errors) : null,
        created_at: t, updated_at: t,
      });
      added++;
    }
    return added;
  }
  const activeStaffIds = () => db.all(`SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND lower(username) <> 'admin'
                                       ORDER BY sort_order, full_name`).map((r) => r.id);

  function log(pid, userId, action, text) {
    db.run('INSERT INTO pr_logs (period_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)', pid, userId, action, String(text || '').slice(0, 1000), now());
  }

  /** Kỳ có dùng dữ liệu hệ thống không (cột có nguồn hoặc hằng số liên kết cấu hình). */
  const hasSources = (def) => def.columns.some((c) => c.source) || def.constants.some((c) => c.source);

  /**
   * CẬP NHẬT DỮ LIỆU NGUỒN cho kỳ (chỉ khi nháp): hằng số liên kết cấu hình, biểu thuế, cột hệ thống; tính lại toàn bộ.
   * Ô cột hệ thống: nguồn có giá trị thì ghi đè; nguồn không có thì giữ giá trị đang có (có thể nhập tay) và đánh dấu thiếu nếu ô trống.
   */
  async function syncPeriod(p, actor) {
    const def = defOf(p);
    const rows = db.all('SELECT id, user_id, full_name, data FROM pr_rows WHERE period_id = ? AND deleted_at IS NULL', p.id);
    const r = await sources.collect(p, def, rows);
    // Ghi lại hằng số + biểu thuế của kỳ
    for (const c of def.constants) if (c.code in r.constants) c.value = r.constants[c.code];
    if (r.tax) def.tax = r.tax;
    def.cfg_date = r.cfgDate;
    const compiled = compileDef(def);
    if (!compiled.ok) throw badRequest(compiled.errors[0].message);
    const env = { tax: def.tax ? def.tax.brackets : null };
    const sysCols = def.columns.filter((c) => c.source);
    let missingRows = 0;
    const t = now();
    db.tx(() => {
      // Kỳ đang nháp: lấy (lại) toàn bộ thông tin từ bảng tham chiếu rồi tính
      const cur = db.get('SELECT status FROM pr_periods WHERE id = ? AND deleted_at IS NULL', p.id);
      if (!cur || cur.status !== 'draft') throw badRequest('Kỳ lương không còn ở trạng thái nháp');
      for (const row of rows) {
        const data = parseJson(row.data);
        const vals = r.values.get(row.user_id) || {};
        const rw = r.rowWarn.get(row.user_id) || {};
        const warnings = {};
        for (const c of sysCols) {
          const v = vals[c.code];
          if (v !== null && v !== undefined) data[c.code] = v;
          const empty = data[c.code] === null || data[c.code] === undefined || data[c.code] === '';
          if (empty && rw[c.code]) warnings[c.code] = rw[c.code];
          else if (empty && !r.wholeMissing.has(c.code) && c.code in vals) warnings[c.code] = `Thiếu dữ liệu: ${c.name}`;
        }
        if (Object.keys(warnings).length) missingRows++;
        const { calc, errors } = F.computeRow(compiled, data, env);
        db.run('UPDATE pr_rows SET data = ?, calc = ?, errors = ?, warnings = ?, updated_at = ? WHERE id = ?',
          JSON.stringify(data), JSON.stringify(calc), Object.keys(errors).length ? JSON.stringify(errors) : null,
          Object.keys(warnings).length ? JSON.stringify(warnings) : null, t, row.id);
      }
      // Gắn các khoản ứng lương vào kỳ này để không trừ hai lần
      if (r.advClaim) {
        db.run('UPDATE pr_advances SET deducted_period_id = NULL WHERE deducted_period_id = ?', p.id);
        for (const id of r.advClaim) db.run('UPDATE pr_advances SET deducted_period_id = ? WHERE id = ?', p.id, id);
      }
      const sync = { at: t, by: actor ? actor.id : null, by_name: actor ? actor.full_name : null, warnings: r.warnings, missing_rows: missingRows, used: r.used };
      db.run('UPDATE pr_periods SET def_json = ?, sync_json = ?, updated_at = ? WHERE id = ?', JSON.stringify(def), JSON.stringify(sync), t, p.id);
    });
    return { rows: rows.length, missing_rows: missingRows, warnings: r.warnings };
  }
  const syncInfo = (p) => { const s = parseJson(p.sync_json); return s && s.at ? s : null; };
  const sourceIds = (p) => { try { const a = JSON.parse(p.sources_json || '[]'); return Array.isArray(a) ? a.map(Number).filter(Boolean) : []; } catch { return []; } };

  const org = () => ({
    name: ctx.settings.get('org.name', 'Ban Quản lý dự án đầu tư xây dựng phường Bình Quới'),
    parent: ctx.settings.get('org.parent', 'Ủy ban nhân dân phường Bình Quới'),
  });

  /** Phiếu lương của một người trong kỳ: chỉ các cột "hiện trên phiếu". Không chứa dữ liệu của người khác. */
  function slipFor(p, row) {
    const def = defOf(p);
    const groups = Object.keys(GROUP_LABEL).map((grp) => ({
      grp, label: GROUP_LABEL[grp],
      items: def.columns.filter((c) => c.grp === grp && c.show_on_slip).map((c) => ({
        code: c.code, name: c.name, kind: c.kind, value: valueOf(def, row, c.code), error: row.errors[c.code] || null,
      })),
    })).filter((g) => g.items.length);
    const netCode = roleCode(def, 'net');
    const net = netCode ? valueOf(def, row, netCode) : null;
    return {
      period: { id: p.id, name: p.name, month: p.month, year: p.year, status: p.status, sent_at: p.sent_at, kind: p.kind || 'monthly' },
      person: { user_id: row.user_id, username: row.username, full_name: row.full_name, title: row.title, department_name: row.department_name },
      groups,
      net: typeof net === 'number' ? { code: netCode, name: (def.columns.find((c) => c.code === netCode) || {}).name, value: net, words: W.soTienBangChu(net) } : null,
      org: org(),
    };
  }

  // ---------------------------------------------------------------- Tài khoản ngân hàng (trường nhạy cảm của Hồ sơ)
  /**
   * Số tài khoản, ngân hàng của danh sách người. Ưu tiên hàm của ctx.hrmService (nếu nhóm Hồ sơ cung cấp),
   * nếu không có thì đọc trực tiếp bảng hrm_profiles (cột bank_account, bank_name). Người gọi phải tự kiểm quyền payroll.manage.
   */
  function bankAccounts(userIds) {
    const out = new Map();
    const ids = [...new Set(userIds.map(Number).filter(Boolean))];
    if (!ids.length) return out;
    const hs = ctx.hrmService;
    const norm = (x) => ({ bank_account: x && x.bank_account ? String(x.bank_account).trim() : '', bank_name: x && x.bank_name ? String(x.bank_name).trim() : '' });
    try {
      if (hs && typeof hs.bankAccounts === 'function') {
        const r = hs.bankAccounts(ids);
        if (r instanceof Map) { for (const [k, v] of r) out.set(Number(k), norm(v)); return out; }
        if (Array.isArray(r)) { for (const v of r) if (v && v.user_id) out.set(Number(v.user_id), norm(v)); return out; }
        if (r && typeof r === 'object') { for (const [k, v] of Object.entries(r)) out.set(Number(k), norm(v)); return out; }
      }
      if (hs && typeof hs.bankInfo === 'function') {
        for (const id of ids) out.set(id, norm(hs.bankInfo(id)));
        return out;
      }
    } catch { out.clear(); }
    const cols = new Set(sources.tableCols('hrm_profiles').map((c) => c.name));
    if (!cols.has('bank_account')) return out;
    const nameCol = cols.has('bank_name') ? ', bank_name' : '';
    for (let i = 0; i < ids.length; i += 400) {
      const chunk = ids.slice(i, i + 400);
      for (const r of db.all(`SELECT user_id, bank_account${nameCol} FROM hrm_profiles WHERE user_id IN (${chunk.map(() => '?').join(',')})`, ...chunk)) out.set(r.user_id, norm(r));
    }
    return out;
  }
  /** Mã số thuế, số CCCD (cho bảng kê quyết toán). Cùng nguyên tắc như bankAccounts. */
  function taxIds(userIds) {
    const out = new Map();
    const ids = [...new Set(userIds.map(Number).filter(Boolean))];
    const cols = new Set(sources.tableCols('hrm_profiles').map((c) => c.name));
    if (!ids.length || !cols.has('tax_code')) return out;
    const idCol = cols.has('id_number') ? ', id_number' : '';
    for (let i = 0; i < ids.length; i += 400) {
      const chunk = ids.slice(i, i + 400);
      for (const r of db.all(`SELECT user_id, tax_code${idCol} FROM hrm_profiles WHERE user_id IN (${chunk.map(() => '?').join(',')})`, ...chunk)) {
        out.set(r.user_id, { tax_code: r.tax_code ? String(r.tax_code).trim() : '', id_number: r.id_number ? String(r.id_number).trim() : '' });
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- Nhập dữ liệu
  /**
   * Phân tích dữ liệu dán/CSV cho kỳ lương. Trả về bản xem trước; KHÔNG ghi CSDL.
   */
  function analyzeImport(p, text) {
    if (!String(text || '').trim()) throw badRequest('Chưa có dữ liệu để nhập');
    if (String(text).length > 3 * 1024 * 1024) throw badRequest('Dữ liệu quá lớn (tối đa 3 MB)');
    const def = defOf(p);
    const { delimiter, rows } = parseDelimited(text);
    if (rows.length < 2) throw badRequest('Cần ít nhất 2 dòng: dòng tiêu đề và một dòng dữ liệu');
    if (rows.length > 3001) throw badRequest('Tối đa 3.000 dòng mỗi lần nhập');
    const byKey = new Map();
    for (const c of def.columns) {
      byKey.set(normName(c.code), c);
      byKey.set(normName(c.name), c);
    }
    const head = rows[0].cells;
    const headers = head.map((h, index) => {
      const n = normName(h);
      if (!n) return { index, text: h, status: 'ignored' };
      if (ID_HEADERS.includes(n)) return { index, text: h, status: 'username' };
      if (NAME_HEADERS.includes(n)) return { index, text: h, status: 'fullname' };
      const col = byKey.get(n);
      if (col) return { index, text: h, status: col.formula ? 'formula' : 'column', code: col.code, name: col.name };
      if (IGNORE_HEADERS.includes(n)) return { index, text: h, status: 'ignored' };
      return { index, text: h, status: 'unknown' };
    });
    const idIdx = headers.findIndex((h) => h.status === 'username');
    if (idIdx < 0) throw badRequest('Dòng tiêu đề phải có cột "Tên đăng nhập" để khớp người');
    const nameIdx = headers.findIndex((h) => h.status === 'fullname');
    const seenCodes = new Set();
    for (const h of headers) {
      if (h.status !== 'column') continue;
      if (seenCodes.has(h.code)) { h.status = 'duplicate'; continue; }
      seenCodes.add(h.code);
    }
    const mapped = headers.filter((h) => h.status === 'column');
    if (!mapped.length) throw badRequest('Không nhận diện được cột dữ liệu nào. Tiêu đề cột phải trùng mã hoặc tên cột của mẫu bảng lương.');

    const users = new Map(db.all('SELECT id, username, full_name, status FROM users WHERE deleted_at IS NULL').map((u) => [u.username.toLowerCase(), u]));
    const inPeriod = new Set(db.all('SELECT user_id FROM pr_rows WHERE period_id = ? AND deleted_at IS NULL', p.id).map((r) => r.user_id));
    const seenUsers = new Map();
    const out = [];
    for (const r of rows.slice(1)) {
      const errors = [];
      const warnings = [];
      const username = String(r.cells[idIdx] || '').trim();
      const u = username ? users.get(username.toLowerCase()) : null;
      if (!username) errors.push('Thiếu tên đăng nhập');
      else if (!u) errors.push(`Không có tài khoản "${username.slice(0, 50)}"`);
      else if (u.status !== 'active') errors.push('Tài khoản đã ngừng hoạt động');
      if (u && seenUsers.has(u.id)) errors.push(`Trùng người với dòng ${seenUsers.get(u.id)}`);
      if (u && !seenUsers.has(u.id)) seenUsers.set(u.id, r.line);
      if (u && nameIdx >= 0) {
        const given = String(r.cells[nameIdx] || '').trim();
        if (given && normName(given) !== normName(u.full_name)) warnings.push(`Họ tên "${given.slice(0, 60)}" khác hồ sơ "${u.full_name}"`);
      }
      const values = {};
      for (const h of mapped) {
        const col = def.columns.find((c) => c.code === h.code);
        const res = parseCell(col, r.cells[h.index]);
        if (res.error) errors.push(res.error); else values[h.code] = res.value;
      }
      if (r.cells.length > head.length && r.cells.slice(head.length).some((x) => String(x).trim())) warnings.push('Dòng có nhiều ô hơn dòng tiêu đề, phần thừa bị bỏ qua');
      out.push({
        line: r.line, username, user_id: u ? u.id : null, full_name: u ? u.full_name : null,
        in_period: u ? inPeriod.has(u.id) : false, values, errors, warnings,
      });
    }
    const valid = out.filter((x) => !x.errors.length);
    return {
      delimiter, headers, rows: out, columns: mapped.map((h) => h.code),
      valid: valid.length, invalid: out.length - valid.length, new_people: valid.filter((x) => !x.in_period).length,
    };
  }

  return {
    config, sources,
    getTemplate, templateColumns, templateConstants, snapshotTemplate, colOut, constOut, checkExtras, applyConfigConstants,
    getPeriod, loadPeriod, periodDate, defOf, compileDef, envOf, periodRows, rowOut, valueOf, roleCode, roleValue,
    recomputeRow, recomputeAll, totals, addRows, activeStaffIds, log, hasSources, syncPeriod, syncInfo, sourceIds,
    org, slipFor, bankAccounts, taxIds, analyzeImport, parseJson,
  };
}

module.exports = {
  PERM, STATUS, ADV_STATUS, GROUP_LABEL, KIND_LABEL, PERIOD_KIND, ROLES,
  has, canManage, canApprove, canViewAll, canRead, need, normName, monthLabel,
  parseNumber, parseCell, parseDelimited, makeService,
};
