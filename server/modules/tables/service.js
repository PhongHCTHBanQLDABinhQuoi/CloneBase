'use strict';
/**
 * Dịch vụ module BẢNG DỮ LIỆU: bảng, cột, quyền (Quản lý / Biên tập / Xem gán cho người hoặc phòng), chuẩn hóa giá trị ô,
 * tính cột công thức, truy vấn bản ghi có lọc nhiều điều kiện, sắp xếp, tìm kiếm, phân trang; nhật ký sửa từng bản ghi.
 *
 * Lưu trữ: mỗi bản ghi là một dòng tbl_records, giá trị ô trong JSON `data` với khóa "c<id cột>";
 * `sdata` giữ dạng không dấu, chữ thường của các ô văn bản (lọc "chứa", sắp xếp tiếng Việt), `search_text` dùng cho ô tìm.
 */
const { badRequest, forbidden, notFound, now, unaccent } = require('../../core/http');
const F = require('./formula');

const PERM = { create: 'tables.create', manageAll: 'tables.manage_all', forms: 'tables.public_forms' };
const TYPES = {
  text: 'Văn bản', longtext: 'Văn bản dài', number: 'Số', currency: 'Tiền', date: 'Ngày', select: 'Chọn một',
  multiselect: 'Chọn nhiều', checkbox: 'Ô đánh dấu', user: 'Người dùng', file: 'Tệp', formula: 'Công thức', link: 'Liên kết bảng khác',
};
const ROLES = { manager: 'Quản lý', editor: 'Biên tập', viewer: 'Xem' };
const RANK = { viewer: 1, editor: 2, manager: 3 };
const CHOICE_COLORS = ['blue', 'green', 'orange', 'red', 'violet', 'cyan', 'gray'];
/** Chữ thay cho nhãn bản ghi liên kết khi người xem không có quyền xem bảng nguồn. */
const NO_VIEW = '(không có quyền xem)';
const LIMITS = { columns: 100, records: 40000, choices: 100, links: 100, files: 10, text: 1000, longtext: 20000 };
const FORMULA_SOURCES = new Set(['number', 'currency', 'formula', 'checkbox', 'date']);
const PUBLIC_FORM_TYPES = new Set(['text', 'longtext', 'number', 'currency', 'date', 'select', 'multiselect', 'checkbox', 'file']);
const SYS_COLS = {
  _seq: { name: 'Số thứ tự', type: 'number' }, _created_at: { name: 'Ngày tạo', type: 'date' },
  _updated_at: { name: 'Ngày cập nhật', type: 'date' }, _created_by: { name: 'Người tạo', type: 'user' },
};

const key = (id) => `c${id}`;
const parseJson = (s, def) => { if (s === null || s === undefined || s === '') return def; if (typeof s !== 'string') return s; try { return JSON.parse(s); } catch { return def; } };
const isEmpty = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
const likeEsc = (s) => String(s).replace(/[\\%_]/g, (c) => `\\${c}`);
// eslint-disable-next-line no-control-regex
const stripCtl = (s, keepNl) => String(s).replace(keepNl ? /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g, keepNl ? '' : ' ');

/**
 * Đọc số kiểu Việt Nam/Excel: "1.234.567", "1,5", "1.234,5", "2,500,000", "(150)".
 * intHint: cột không có phần thập phân (tiền đồng) → "1.500" hiểu là 1500.
 */
function parseNumber(v, { intHint = false } = {}) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  if (typeof v === 'boolean') return v ? 1 : 0;
  let s = String(v).trim().replace(/\s+/g, '').replace(/(VNĐ|VND|đồng|đ|₫)$/i, '');
  if (!s) return NaN;
  const neg = /^\(.*\)$/.test(s);
  if (neg) s = s.slice(1, -1);
  const lastDot = s.lastIndexOf('.'); const lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, '');
  } else if (lastComma >= 0) {
    s = /^-?\d{1,3}(,\d{3}){2,}$/.test(s) || (intHint && /^-?[1-9]\d{0,2},\d{3}$/.test(s)) ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (lastDot >= 0 && (/^-?\d{1,3}(\.\d{3}){2,}$/.test(s) || (intHint && /^-?[1-9]\d{0,2}\.\d{3}$/.test(s)))) {
    s = s.replace(/\./g, '');
  }
  if (!/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(s)) return NaN;
  const n = Number(s);
  return neg ? -n : n;
}

/** Đọc ngày: YYYY-MM-DD[ HH:MM[:SS]], DD/MM/YYYY[ HH:MM], số ngày Excel (khi lenient). */
function parseDate(v, withTime, lenient) {
  if (v === null || v === undefined || v === '') return null;
  let y; let m; let d; let hh = 0; let mi = 0;
  if (typeof v === 'number' || (lenient && /^\d{4,5}(\.\d+)?$/.test(String(v).trim()))) {
    const n = Number(v);
    if (!lenient || n < 1 || n > 2958465) return undefined;
    const dt = new Date(Math.round((n - 25569) * 86400000));
    y = dt.getUTCFullYear(); m = dt.getUTCMonth() + 1; d = dt.getUTCDate(); hh = dt.getUTCHours(); mi = dt.getUTCMinutes();
  } else {
    const s = String(v).trim();
    let mt = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(s);
    if (mt) { y = +mt[1]; m = +mt[2]; d = +mt[3]; hh = +(mt[4] || 0); mi = +(mt[5] || 0); } else {
      mt = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?)?$/.exec(s);
      if (!mt) return undefined;
      d = +mt[1]; m = +mt[2]; y = +mt[3]; hh = +(mt[4] || 0); mi = +(mt[5] || 0);
    }
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (y < 1900 || y > 2200 || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d || hh > 23 || mi > 59) return undefined;
  const p = (n) => String(n).padStart(2, '0');
  const ymd = `${y}-${p(m)}-${p(d)}`;
  return withTime ? `${ymd} ${p(hh)}:${p(mi)}` : ymd;
}
const dayNumber = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 : null; };
const TRUE_RE = /^(1|true|x|có|co|yes|đúng|dung|v|✓|checked|on)$/i;

function makeService(ctx) {
  const { db, rbac } = ctx;
  const T = () => now();
  const astCache = new Map();

  // ---------------------------------------------------------------- Bảng, cột
  const getTable = (id) => (id ? db.get('SELECT * FROM tbl_tables WHERE id = ? AND deleted_at IS NULL', id) : null);
  function decodeCol(c) {
    if (!c) return c;
    return { ...c, required: !!c.required, is_primary: !!c.is_primary, hidden: !!c.hidden, options: parseJson(c.options, {}) || {} };
  }
  const columnsOf = (tid) => db.all('SELECT * FROM tbl_columns WHERE table_id = ? AND deleted_at IS NULL ORDER BY sort_order, id', tid).map(decodeCol);
  const getCol = (tid, cid) => decodeCol(db.get('SELECT * FROM tbl_columns WHERE id = ? AND table_id = ? AND deleted_at IS NULL', cid, tid));
  const primaryCol = (cols) => cols.find((c) => c.is_primary) || cols[0];
  const recordCount = (tid) => db.value('SELECT COUNT(*) FROM tbl_records WHERE table_id = ? AND deleted_at IS NULL', tid) || 0;
  const userName = (id) => (id ? (db.get('SELECT full_name FROM users WHERE id = ?', id) || {}).full_name || `#${id}` : '');

  // ---------------------------------------------------------------- Quyền
  function deptChain(user) {
    if (!user || !user.department_id) return [];
    const tree = rbac.deptTree();
    const byId = new Map(tree.map((d) => [d.id, d]));
    const out = [];
    let d = byId.get(user.department_id); let guard = 0;
    while (d && guard++ < 50) { out.push(d.id); d = d.parent_id ? byId.get(d.parent_id) : null; }
    return out;
  }
  /** Vai trò của người dùng trên bảng: 'manager' | 'editor' | 'viewer' | null. */
  function roleOf(user, t) {
    if (!user || !t) return null;
    if (user.perms && user.perms.has(PERM.manageAll)) return 'manager';
    if (t.owner_id === user.id) return 'manager';
    const depts = deptChain(user);
    const rows = db.all(`SELECT role FROM tbl_members WHERE table_id = ? AND ((kind = 'user' AND ref_id = ?)
      ${depts.length ? `OR (kind = 'dept' AND ref_id IN (${depts.map(() => '?').join(',')}))` : ''})`, t.id, user.id, ...depts);
    let best = null;
    for (const r of rows) if (RANK[r.role] && (!best || RANK[r.role] > RANK[best])) best = r.role;
    return best;
  }
  const canView = (user, t) => !!roleOf(user, t);
  const canEdit = (user, t) => ['manager', 'editor'].includes(roleOf(user, t));
  const canManage = (user, t) => roleOf(user, t) === 'manager';
  function visibleWhere(user, alias = 't') {
    if (user.perms && user.perms.has(PERM.manageAll)) return { where: '1=1', params: [] };
    const depts = deptChain(user);
    return {
      where: `(${alias}.owner_id = ? OR EXISTS (SELECT 1 FROM tbl_members m WHERE m.table_id = ${alias}.id AND ((m.kind = 'user' AND m.ref_id = ?)
        ${depts.length ? `OR (m.kind = 'dept' AND m.ref_id IN (${depts.map(() => '?').join(',')}))` : ''})))`,
      params: [user.id, user.id, ...depts],
    };
  }
  function managerIds(t) {
    const ids = new Set();
    if (t.owner_id) ids.add(t.owner_id);
    for (const m of db.all(`SELECT kind, ref_id FROM tbl_members WHERE table_id = ? AND role = 'manager'`, t.id)) {
      if (m.kind === 'user') ids.add(m.ref_id);
      else {
        const all = rbac.withDescendants([m.ref_id]);
        for (const u of db.all(`SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND department_id IN (${[...all].map(() => '?').join(',')})`, ...all)) ids.add(u.id);
      }
    }
    return [...ids].filter((id) => db.get(`SELECT 1 FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL`, id));
  }

  // ---------------------------------------------------------------- Chuẩn hóa tùy chọn cột
  function normChoices(list) {
    const out = []; const seen = new Set();
    for (const c of (Array.isArray(list) ? list : []).slice(0, LIMITS.choices)) {
      const label = stripCtl(typeof c === 'object' && c ? c.label : c).trim().slice(0, 120);
      if (!label) continue;
      const k = unaccent(label);
      if (seen.has(k)) throw badRequest(`Lựa chọn "${label}" bị trùng`);
      seen.add(k);
      const color = typeof c === 'object' && c && CHOICE_COLORS.includes(c.color) ? c.color : CHOICE_COLORS[out.length % CHOICE_COLORS.length];
      out.push({ label, color });
    }
    return out;
  }
  /** Ném lỗi nếu thêm cạnh formula → refs tạo vòng. */
  function assertNoCycle(cols, colId, refs) {
    const graph = new Map();
    for (const c of cols) if (c.type === 'formula' && c.id !== colId) graph.set(c.id, (c.options.refs || []).map(Number));
    graph.set(colId, refs.map(Number));
    const seen = new Set(); const stack = new Set();
    const visit = (id) => {
      if (stack.has(id)) throw badRequest('Công thức tham chiếu vòng (cột tự tham chiếu lại chính nó qua cột khác)');
      if (seen.has(id) || !graph.has(id)) return;
      stack.add(id);
      for (const r of graph.get(id)) visit(r);
      stack.delete(id); seen.add(id);
    };
    visit(colId);
  }
  /** Biên dịch công thức người dùng nhập ({Tên cột}) cho cột colId (null nếu đang tạo cột). */
  function compileUserFormula(cols, src, colId = null) {
    const text = String(src || '').trim();
    if (!text) throw badRequest('Cần nhập công thức');
    const byName = new Map(cols.filter((c) => c.id !== colId).map((c) => [unaccent(c.name).trim(), c]));
    try {
      const r = F.toInternal(text, (name) => {
        const c = byName.get(unaccent(name).trim());
        if (!c) throw new F.FormulaError(`Không có cột "${name}"`);
        if (!FORMULA_SOURCES.has(c.type)) throw new F.FormulaError(`Cột "${c.name}" (${TYPES[c.type]}) không dùng được trong công thức; chỉ dùng cột Số, Tiền, Ngày, Ô đánh dấu, Công thức`);
        return c.id;
      });
      if (colId) assertNoCycle(cols, colId, r.refs);
      return r;
    } catch (e) {
      if (e instanceof F.FormulaError) throw badRequest(`Công thức sai: ${e.message}`);
      throw e;
    }
  }
  function normOptions(user, table, cols, type, raw, colId = null, current = null) {
    const o = raw && typeof raw === 'object' ? raw : {};
    const dec = (def) => { const n = Number(o.decimals); return Number.isInteger(n) && n >= 0 && n <= 6 ? n : def; };
    switch (type) {
      case 'number': return { decimals: dec(2) };
      case 'currency': return { decimals: dec(0), unit: String(o.unit || 'đồng').slice(0, 20) };
      case 'date': return { with_time: !!o.with_time };
      case 'select': case 'multiselect': return { choices: normChoices(o.choices) };
      case 'user': return { multi: !!o.multi };
      case 'file': return { max_files: Math.min(LIMITS.files, Math.max(1, Number(o.max_files) || 5)) };
      case 'formula': {
        const r = compileUserFormula(cols, o.formula !== undefined ? o.formula : o.expr_display, colId);
        return { expr: r.expr, refs: r.refs, decimals: dec(2) };
      }
      case 'link': {
        const tid = Number(o.table_id || (current && current.options.table_id));
        const lt = getTable(tid);
        if (!lt) throw badRequest('Cần chọn bảng liên kết');
        if (current && current.options.table_id && current.options.table_id !== tid) throw badRequest('Không đổi được bảng liên kết của cột đã tạo; hãy tạo cột mới');
        if (!canView(user, lt)) throw forbidden('Bạn không có quyền xem bảng được liên kết');
        const lcols = columnsOf(tid);
        const lookups = [...new Set((Array.isArray(o.lookup_cols) ? o.lookup_cols : []).map(Number))]
          .filter((id) => lcols.some((c) => c.id === id && !c.is_primary && c.type !== 'link' && c.type !== 'file')).slice(0, 5);
        return { table_id: tid, multi: o.multi === undefined ? true : !!o.multi, lookup_cols: lookups };
      }
      default: return {};
    }
  }

  // ---------------------------------------------------------------- Giá trị ô
  const activeUser = (id) => db.get(`SELECT id, full_name FROM users WHERE id = ? AND deleted_at IS NULL`, id);
  let userIndex = null; let userIndexAt = 0;
  function lookupUserText(s) {
    if (!userIndex || Date.now() - userIndexAt > 30000) {
      userIndex = { byUser: new Map(), byName: new Map() };
      for (const u of db.all(`SELECT id, username, full_name FROM users WHERE deleted_at IS NULL`)) {
        userIndex.byUser.set(String(u.username).toLowerCase(), u.id);
        const k = unaccent(u.full_name).replace(/\s+/g, ' ').trim();
        userIndex.byName.set(k, userIndex.byName.has(k) ? -1 : u.id);
      }
      userIndexAt = Date.now();
    }
    const x = String(s).trim();
    if (/^\d+$/.test(x) && activeUser(Number(x))) return Number(x);
    const a = userIndex.byUser.get(x.toLowerCase());
    if (a) return a;
    const b = userIndex.byName.get(unaccent(x).replace(/\s+/g, ' ').trim());
    return b && b > 0 ? b : null;
  }
  const splitList = (v) => (Array.isArray(v) ? v : String(v).split(/[;\n]|,(?!\d)/)).map((x) => (typeof x === 'string' ? x.trim() : x)).filter((x) => x !== '' && x !== null && x !== undefined);

  /**
   * Chuẩn hóa giá trị một ô. opts: { lenient (nhập Excel, tự động hóa: đọc tên người, ngày Excel), addChoice(col, label) }.
   * Trả về giá trị lưu (null = trống). Ném badRequest khi sai.
   */
  function cleanValue(col, v, opts = {}) {
    const label = `"${col.name}"`;
    if (col.type === 'formula') return undefined;
    if (v === undefined) return undefined;
    if (v === null || v === '' || (Array.isArray(v) && !v.length)) return col.type === 'checkbox' ? 0 : null;
    switch (col.type) {
      case 'text': { const s = stripCtl(v, false).trim(); if (s.length > LIMITS.text) throw badRequest(`${label} tối đa ${LIMITS.text} ký tự`); return s || null; }
      case 'longtext': { const s = stripCtl(v, true).replace(/\r\n?/g, '\n').trim(); if (s.length > LIMITS.longtext) throw badRequest(`${label} tối đa ${LIMITS.longtext} ký tự`); return s || null; }
      case 'number': case 'currency': {
        const d = col.options.decimals ?? (col.type === 'currency' ? 0 : 2);
        const n = parseNumber(v, { intHint: d === 0 });
        if (!Number.isFinite(n)) throw badRequest(`${label} phải là số`);
        if (Math.abs(n) > 1e15) throw badRequest(`${label} vượt quá giới hạn`);
        const f = 10 ** d;
        return Math.round(n * f) / f;
      }
      case 'date': {
        const d = parseDate(v, !!col.options.with_time, !!opts.lenient);
        if (d === undefined) throw badRequest(`${label} không phải ngày hợp lệ (dạng ngày/tháng/năm)`);
        return d;
      }
      case 'checkbox': return v === true || v === 1 || TRUE_RE.test(String(v).trim()) ? 1 : 0;
      case 'select': case 'multiselect': {
        const choices = col.options.choices || [];
        const find = (x) => {
          const s = stripCtl(x, false).trim();
          if (!s) return null;
          const c = choices.find((ch) => unaccent(ch.label) === unaccent(s));
          if (c) return c.label;
          if (opts.addChoice) return opts.addChoice(col, s.slice(0, 120));
          throw badRequest(`${label}: "${s.slice(0, 60)}" không có trong danh sách lựa chọn`);
        };
        if (col.type === 'select') { const one = Array.isArray(v) ? v[0] : v; return find(one); }
        const out = [];
        for (const x of splitList(v)) { const l = find(x); if (l && !out.includes(l)) out.push(l); }
        return out.length ? out : null;
      }
      case 'user': {
        const list = col.options.multi ? splitList(v) : [Array.isArray(v) ? v[0] : v];
        const out = [];
        for (const x of list) {
          let id = typeof x === 'number' ? x : (/^\d+$/.test(String(x).trim()) ? Number(x) : null);
          if (id === null && opts.lenient) id = lookupUserText(x);
          if (!id || !activeUser(id)) throw badRequest(`${label}: không tìm thấy người dùng "${String(x).slice(0, 60)}"`);
          if (!out.includes(id)) out.push(id);
        }
        if (!out.length) return null;
        return col.options.multi ? out.slice(0, 50) : out[0];
      }
      case 'link': {
        const tid = col.options.table_id;
        const list = splitList(v);
        const out = [];
        for (const x of list) {
          let id = typeof x === 'number' ? x : (/^\d+$/.test(String(x).trim()) ? Number(x) : null);
          if (id === null && opts.lenient) {
            const r = db.get(`SELECT id FROM tbl_records WHERE table_id = ? AND deleted_at IS NULL AND lower(label) = lower(?) LIMIT 1`, tid, String(x).trim());
            id = r ? r.id : null;
          } else if (typeof x === 'object' && x && x.id) id = Number(x.id);
          if (!id || !db.get('SELECT 1 FROM tbl_records WHERE id = ? AND table_id = ? AND deleted_at IS NULL', id, tid)) {
            throw badRequest(`${label}: bản ghi liên kết "${String(typeof x === 'object' ? x.id : x).slice(0, 60)}" không tồn tại`);
          }
          if (!out.includes(id)) out.push(id);
        }
        if (!col.options.multi && out.length > 1) throw badRequest(`${label} chỉ liên kết một bản ghi`);
        if (out.length > LIMITS.links) throw badRequest(`${label} tối đa ${LIMITS.links} bản ghi liên kết`);
        return out.length ? out : null;
      }
      case 'file': {
        const ids = [...new Set((Array.isArray(v) ? v : [v]).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
        if (ids.length > (col.options.max_files || LIMITS.files)) throw badRequest(`${label} tối đa ${col.options.max_files || LIMITS.files} tệp`);
        return ids.length ? ids : null;
      }
      default: return null;
    }
  }

  /** Tính lại các cột công thức của một bản ghi (theo thứ tự phụ thuộc). */
  function computeFormulas(cols, data) {
    const formulas = cols.filter((c) => c.type === 'formula' && c.options.expr);
    if (!formulas.length) return data;
    const byId = new Map(cols.map((c) => [c.id, c]));
    const done = new Set();
    const getVal = (id) => {
      const c = byId.get(id);
      if (!c) return null;
      if (c.type === 'formula' && !done.has(id)) compute(c);
      const v = data[key(id)];
      if (c.type === 'checkbox') return v ? 1 : 0;
      if (c.type === 'date') return dayNumber(v);
      return typeof v === 'number' ? v : null;
    };
    const visiting = new Set();
    function compute(c) {
      if (done.has(c.id) || visiting.has(c.id)) return;
      visiting.add(c.id);
      let ast = astCache.get(c.options.expr);
      if (!ast) {
        try { ast = F.compileInternal(c.options.expr).ast; } catch { ast = null; }
        if (astCache.size > 2000) astCache.clear();
        astCache.set(c.options.expr, ast);
      }
      let v = ast ? F.evaluate(ast, getVal) : null;
      if (v !== null) { const f = 10 ** (c.options.decimals ?? 2); v = Math.round(v * f) / f; }
      if (v === null) delete data[key(c.id)]; else data[key(c.id)] = v;
      visiting.delete(c.id); done.add(c.id);
    }
    formulas.forEach(compute);
    return data;
  }

  // ---------------------------------------------------------------- Định dạng hiển thị dạng chữ (xuất Excel, lịch sử, tìm kiếm)
  const fmtNum = (n, d) => (typeof n === 'number' ? n.toLocaleString('vi-VN', { maximumFractionDigits: d ?? 6 }) : '');
  const fmtDate = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}${s.length > 10 ? ` ${s.slice(11, 16)}` : ''}` : '');
  function linkLabels(tid, ids) {
    if (!ids || !ids.length) return new Map();
    return new Map(db.all(`SELECT id, label, seq FROM tbl_records WHERE table_id = ? AND id IN (${ids.map(() => '?').join(',')})`, tid, ...ids)
      .map((r) => [r.id, r.label || `Bản ghi ${r.seq}`]));
  }
  function textOf(col, v, { forSearch = false } = {}) {
    if (isEmpty(v)) return '';
    switch (col.type) {
      case 'number': case 'currency': case 'formula': return forSearch ? String(v) : fmtNum(v, col.options.decimals);
      case 'date': return forSearch ? `${v} ${fmtDate(v)}` : fmtDate(v);
      case 'checkbox': return v ? 'Có' : '';
      case 'multiselect': return (Array.isArray(v) ? v : [v]).join('; ');
      case 'user': return (Array.isArray(v) ? v : [v]).map(userName).join('; ');
      case 'link': { const m = linkLabels(col.options.table_id, Array.isArray(v) ? v : [v]); return (Array.isArray(v) ? v : [v]).map((id) => m.get(id) || `#${id}`).join('; '); }
      case 'file': {
        const ids = Array.isArray(v) ? v : [v];
        return db.all(`SELECT original_name FROM files WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids).map((f) => f.original_name).join('; ');
      }
      default: return String(v);
    }
  }
  /**
   * Cột liên kết mà người xem KHÔNG xem được bảng nguồn (cùng phép thử với decorate: bảng nguồn đã xóa cũng tính là ẩn).
   * Nhãn bản ghi nguồn của các cột này không được hiện ở ô, ở lịch sử và không được dùng để so khớp tìm kiếm.
   * user = null (dịch vụ nội bộ) → không ẩn theo quyền.
   */
  function hiddenLinkIds(user, cols) {
    const out = new Set();
    for (const c of cols) {
      if (c.type !== 'link') continue;
      const lt = getTable(c.options.table_id);
      if (!lt || (user && !canView(user, lt))) out.add(c.id);
    }
    return out;
  }
  /** Lịch sử bản ghi: thay nhãn bản ghi nguồn (f/t) của cột liên kết bị ẩn bằng chuỗi trung tính. Xét cả cột đã xóa. */
  function maskHistory(user, tableId, rows) {
    const hidden = hiddenLinkIds(user, db.all(`SELECT * FROM tbl_columns WHERE table_id = ? AND type = 'link'`, tableId).map(decodeCol));
    if (!hidden.size) return rows;
    for (const h of rows) {
      if (!Array.isArray(h.changes)) continue;
      h.changes = h.changes.map((ch) => (ch && hidden.has(ch.c) ? { ...ch, f: ch.f ? NO_VIEW : ch.f, t: ch.t ? NO_VIEW : ch.t } : ch));
    }
    return rows;
  }
  /**
   * Điều kiện SQL so khớp MỘT từ khóa (mẫu LIKE) trên bản ghi `r`. Trả { sql, n }: n tham số, tất cả là cùng mẫu LIKE.
   * Không có cột liên kết bị ẩn → so trên search_text như thường. Có → từ khóa còn phải khớp ở ít nhất một cột được xem
   * (search_text chứa cả nhãn bản ghi nguồn nên không dùng một mình được).
   */
  function searchWordSql(cols, hidden) {
    const base = `r.search_text LIKE ? ESCAPE '\\'`;
    if (!hidden || !hidden.size) return { sql: base, n: 1 };
    const ex = [];
    for (const c of cols) {
      if (hidden.has(c.id)) continue;
      const d = `json_extract(r.data, '$.${key(c.id)}')`;
      if (['text', 'longtext', 'select', 'multiselect', 'user', 'link'].includes(c.type)) ex.push(`json_extract(r.sdata, '$.${key(c.id)}')`);
      else if (['number', 'currency', 'formula'].includes(c.type)) ex.push(`CAST(${d} AS TEXT)`);
      else if (c.type === 'date') ex.push(`(${d} || ' ' || substr(${d}, 9, 2) || '/' || substr(${d}, 6, 2) || '/' || substr(${d}, 1, 4) || ' ' || substr(${d}, 12, 5))`);
    }
    if (!ex.length) return { sql: '0', n: 0 };
    return { sql: `(${base} AND (${ex.map((x) => `${x} LIKE ? ESCAPE '\\'`).join(' OR ')}))`, n: 1 + ex.length };
  }
  /** Dựng sdata (văn bản không dấu theo cột), search_text, label. */
  function indexOf(cols, data) {
    const sdata = {}; const parts = [];
    for (const c of cols) {
      const v = data[key(c.id)];
      if (isEmpty(v)) continue;
      if (['text', 'longtext', 'select', 'multiselect', 'user', 'link'].includes(c.type)) {
        const t = textOf(c, v);
        sdata[key(c.id)] = unaccent(t).slice(0, 2000);
        parts.push(t.slice(0, 500));
      } else if (['number', 'currency', 'date', 'formula'].includes(c.type)) parts.push(textOf(c, v, { forSearch: true }));
    }
    const p = primaryCol(cols);
    const label = p && !isEmpty(data[key(p.id)]) ? String(data[key(p.id)]).slice(0, 500) : null;
    return { sdata, search_text: unaccent(parts.join(' ')).slice(0, 6000), label };
  }

  // ---------------------------------------------------------------- Ghi bản ghi
  /**
   * Chuẩn hóa dữ liệu nhập (khóa "c<id>", "<id>" hoặc tên cột khi lenient) thành data mới.
   * current: bản ghi hiện có (sửa), partial: chỉ kiểm bắt buộc với cột có trong input.
   */
  function prepare(user, table, cols, input, { current = null, partial = false, lenient = false, addChoice = null, skipRequired = null } = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw badRequest('Dữ liệu bản ghi không hợp lệ');
    const byName = lenient ? new Map(cols.map((c) => [unaccent(c.name).trim(), c])) : null;
    const data = current ? { ...parseJson(current.data, {}) } : {};
    const touched = new Set();
    for (const [k, raw] of Object.entries(input)) {
      let col = null;
      const m = /^c?(\d+)$/.exec(k);
      if (m) col = cols.find((c) => c.id === Number(m[1]));
      else if (byName) col = byName.get(unaccent(k).trim());
      if (!col || col.type === 'formula') continue;
      const v = cleanValue(col, raw, { lenient, addChoice });
      if (v === undefined) continue;
      touched.add(col.id);
      if (col.type === 'file') {
        const before = new Set((parseJson(current && current.data, {})[key(col.id)] || []).map(Number));
        for (const fid of v || []) {
          if (before.has(fid)) continue;
          const f = db.get('SELECT * FROM files WHERE id = ? AND deleted_at IS NULL', fid);
          const ok = f && ((f.entity === null && user && f.uploaded_by === user.id) || (current && f.entity === 'tables_record' && f.entity_id === current.id));
          if (!ok) throw badRequest(`"${col.name}": tệp #${fid} không hợp lệ (tệp phải do bạn vừa tải lên)`);
        }
      }
      if (v === null || (col.type === 'checkbox' && !v)) delete data[key(col.id)]; else data[key(col.id)] = v;
    }
    for (const c of cols) {
      if (!c.required || c.type === 'formula' || c.type === 'checkbox') continue;
      if (partial && !touched.has(c.id)) continue;
      if (skipRequired && skipRequired.has(c.id)) continue;
      if (isEmpty(data[key(c.id)])) throw badRequest(`"${c.name}" là bắt buộc`);
    }
    computeFormulas(cols, data);
    return { data, touched };
  }
  function syncFiles(user, cols, rid, before, after) {
    for (const c of cols.filter((x) => x.type === 'file')) {
      const a = new Set((before[key(c.id)] || []).map(Number));
      const b = new Set((after[key(c.id)] || []).map(Number));
      const added = [...b].filter((x) => !a.has(x));
      const removed = [...a].filter((x) => !b.has(x));
      if (added.length && user) {
        db.run(`UPDATE files SET entity = 'tables_record', entity_id = ? WHERE entity IS NULL AND uploaded_by = ? AND deleted_at IS NULL
                AND id IN (${added.map(() => '?').join(',')})`, rid, user.id, ...added);
      }
      if (removed.length) {
        db.run(`UPDATE files SET deleted_at = ?, deleted_by = ? WHERE entity = 'tables_record' AND entity_id = ? AND id IN (${removed.map(() => '?').join(',')})`,
          T(), user ? user.id : null, rid, ...removed);
      }
    }
  }
  function diff(cols, before, after) {
    const out = [];
    for (const c of cols) {
      if (c.type === 'formula') continue;
      const a = before[key(c.id)]; const b = after[key(c.id)];
      if (JSON.stringify(a ?? null) === JSON.stringify(b ?? null)) continue;
      out.push({ c: c.id, n: c.name, f: textOf(c, a).slice(0, 300), t: textOf(c, b).slice(0, 300) });
    }
    return out;
  }
  function hist(rid, tid, userId, action, changes = null, note = null) {
    db.run('INSERT INTO tbl_record_history (record_id, table_id, user_id, action, changes, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      rid, tid, userId || null, action, changes ? JSON.stringify(changes).slice(0, 60000) : null, note ? String(note).slice(0, 500) : null, T());
  }
  function assertCapacity(tid, adding = 1) {
    const n = recordCount(tid);
    if (n + adding > LIMITS.records) throw badRequest(`Bảng đã đạt giới hạn ${LIMITS.records.toLocaleString('vi-VN')} bản ghi${adding > 1 ? ` (đang có ${n.toLocaleString('vi-VN')}, thêm ${adding.toLocaleString('vi-VN')})` : ''}`);
  }
  /** Thêm bản ghi (data đã prepare). Trả về id. Không kiểm quyền (nơi gọi kiểm). */
  function insertRecord(user, table, cols, data, { source = 'app', formId = null, note = null } = {}) {
    const t = T();
    const seq = (db.value('SELECT MAX(seq) FROM tbl_records WHERE table_id = ?', table.id) || 0) + 1;
    const idx = indexOf(cols, data);
    const id = db.insert('tbl_records', {
      table_id: table.id, seq, data: JSON.stringify(data), sdata: JSON.stringify(idx.sdata), search_text: idx.search_text, label: idx.label,
      source, form_id: formId, created_by: user ? user.id : null, updated_by: user ? user.id : null, created_at: t, updated_at: t,
    });
    syncFiles(user, cols, id, {}, data);
    hist(id, table.id, user ? user.id : null, 'create', null, note);
    db.run('UPDATE tbl_tables SET updated_at = ? WHERE id = ?', t, table.id);
    return id;
  }
  function updateRecord(user, table, cols, rec, data) {
    const before = parseJson(rec.data, {});
    const changes = diff(cols, before, data);
    if (!changes.length) return changes;
    const idx = indexOf(cols, data);
    const t = T();
    db.run('UPDATE tbl_records SET data = ?, sdata = ?, search_text = ?, label = ?, updated_by = ?, updated_at = ? WHERE id = ?',
      JSON.stringify(data), JSON.stringify(idx.sdata), idx.search_text, idx.label, user ? user.id : null, t, rec.id);
    syncFiles(user, cols, rec.id, before, data);
    hist(rec.id, table.id, user ? user.id : null, 'update', changes);
    db.run('UPDATE tbl_tables SET updated_at = ? WHERE id = ?', t, table.id);
    return changes;
  }
  /** Tính lại công thức, chỉ mục cho mọi bản ghi của bảng (sau khi đổi cột). */
  function reindexAll(tid, mutate = null) {
    const cols = columnsOf(tid);
    db.tx(() => {
      for (const r of db.all('SELECT id, data FROM tbl_records WHERE table_id = ?', tid)) {
        const data = parseJson(r.data, {});
        if (mutate) mutate(data);
        computeFormulas(cols, data);
        const idx = indexOf(cols, data);
        db.run('UPDATE tbl_records SET data = ?, sdata = ?, search_text = ?, label = ? WHERE id = ?', JSON.stringify(data), JSON.stringify(idx.sdata), idx.search_text, idx.label, r.id);
      }
    });
  }
  const getRecordRow = (tid, rid) => db.get('SELECT * FROM tbl_records WHERE id = ? AND table_id = ?', rid, tid);

  // ---------------------------------------------------------------- Truy vấn bản ghi
  function colExpr(col, which = 'data') { return `json_extract(r.${which}, '$.${key(col.id)}')`; }
  function filterSql(f, colsById, user) {
    if (!f || typeof f !== 'object') return null;
    const op = String(f.op || '');
    let val = f.value;
    const sys = SYS_COLS[f.col];
    let col = null;
    if (!sys) { const m = /^c?(\d+)$/.exec(String(f.col || '')); col = m ? colsById.get(Number(m[1])) : null; if (!col) return null; }
    const type = sys ? sys.type : col.type;
    const ex = sys ? ({ _seq: 'r.seq', _created_at: 'r.created_at', _updated_at: 'r.updated_at', _created_by: 'r.created_by' })[f.col] : colExpr(col);
    const empty = `COALESCE(${ex}, '') IN ('', '[]')`;
    if (op === 'empty') return { sql: type === 'checkbox' ? `COALESCE(${ex}, 0) = 0` : empty, params: [] };
    if (op === 'not_empty') return { sql: type === 'checkbox' ? `${ex} = 1` : `NOT (${empty})`, params: [] };
    const numVal = () => { const n = parseNumber(val); if (!Number.isFinite(n)) throw badRequest('Giá trị lọc phải là số'); return n; };
    const dateVal = () => { const d = parseDate(val, false, false); if (!d) throw badRequest('Giá trị lọc phải là ngày hợp lệ'); return d; };
    const arr = (multi) => (multi ? `EXISTS (SELECT 1 FROM json_each(r.data, '$.${key(col.id)}') je WHERE je.value = ?)` : `${ex} = ?`);
    switch (type) {
      case 'text': case 'longtext': {
        const s = unaccent(String(val ?? '').trim());
        if (!s) return null;
        const sx = colExpr(col, 'sdata');
        if (op === 'contains') return { sql: `${sx} LIKE ? ESCAPE '\\'`, params: [`%${likeEsc(s)}%`] };
        if (op === 'not_contains') return { sql: `COALESCE(${sx}, '') NOT LIKE ? ESCAPE '\\'`, params: [`%${likeEsc(s)}%`] };
        if (op === 'eq') return { sql: `${sx} = ?`, params: [s] };
        if (op === 'neq') return { sql: `COALESCE(${sx}, '') <> ?`, params: [s] };
        if (op === 'starts') return { sql: `${sx} LIKE ? ESCAPE '\\'`, params: [`${likeEsc(s)}%`] };
        return null;
      }
      case 'number': case 'currency': case 'formula': {
        const map = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };
        if (!map[op]) return null;
        if (val === '' || val === null || val === undefined) return null;
        if (op === 'neq') return { sql: `(${ex} IS NULL OR ${ex} <> ?)`, params: [numVal()] };
        return { sql: `${ex} ${map[op]} ?`, params: [numVal()] };
      }
      case 'date': {
        const map = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };
        if (op === 'today') return { sql: `substr(${ex}, 1, 10) = ?`, params: [now().slice(0, 10)] };
        if (op === 'overdue') return { sql: `substr(${ex}, 1, 10) < ?`, params: [now().slice(0, 10)] };
        if (op === 'between') {
          const a = parseDate(f.value, false, false); const b = parseDate(f.value2, false, false);
          if (!a || !b) throw badRequest('Khoảng ngày lọc không hợp lệ');
          return { sql: `substr(${ex}, 1, 10) BETWEEN ? AND ?`, params: [a, b] };
        }
        if (!map[op] || !val) return null;
        return { sql: `substr(${ex}, 1, 10) ${map[op]} ?`, params: [dateVal()] };
      }
      case 'checkbox':
        if (op === 'checked') return { sql: `${ex} = 1`, params: [] };
        if (op === 'unchecked') return { sql: `COALESCE(${ex}, 0) = 0`, params: [] };
        return null;
      case 'select':
        if (!val) return null;
        if (op === 'eq') return { sql: `${ex} = ?`, params: [String(val)] };
        if (op === 'neq') return { sql: `COALESCE(${ex}, '') <> ?`, params: [String(val)] };
        if (op === 'in') { const list = splitList(val).map(String).slice(0, 50); if (!list.length) return null; return { sql: `${ex} IN (${list.map(() => '?').join(',')})`, params: list }; }
        return null;
      case 'multiselect':
        if (!val) return null;
        if (op === 'has') return { sql: arr(true), params: [String(val)] };
        if (op === 'not_has') return { sql: `NOT ${arr(true)}`, params: [String(val)] };
        return null;
      case 'user': {
        const id = val === 'me' ? user.id : Number(val);
        if (!Number.isInteger(id) || id < 1) return null;
        const multi = !sys && col.options.multi;
        if (op === 'eq' || op === 'has') return { sql: sys ? `${ex} = ?` : arr(multi), params: [id] };
        if (op === 'neq' || op === 'not_has') return { sql: sys ? `COALESCE(${ex}, 0) <> ?` : `NOT (${arr(multi)})`, params: [id] };
        return null;
      }
      case 'link': {
        const id = Number(val);
        if (!Number.isInteger(id)) return null;
        if (op === 'has') return { sql: arr(true), params: [id] };
        if (op === 'not_has') return { sql: `NOT ${arr(true)}`, params: [id] };
        return null;
      }
      default: return null;
    }
  }
  function sortSql(s, colsById) {
    const dir = String(s.dir || '').toLowerCase() === 'desc' ? 'DESC' : 'ASC';
    const sysMap = { _seq: 'r.seq', _created_at: 'r.created_at', _updated_at: 'r.updated_at', _created_by: '(SELECT u.full_name FROM users u WHERE u.id = r.created_by)' };
    if (sysMap[s.col]) return { sql: `${sysMap[s.col]} ${dir}`, params: [] };
    const m = /^c?(\d+)$/.exec(String(s.col || ''));
    const col = m ? colsById.get(Number(m[1])) : null;
    if (!col) return null;
    let ex; const params = [];
    switch (col.type) {
      case 'text': case 'longtext': ex = colExpr(col, 'sdata'); break;
      case 'select': {
        const ch = (col.options.choices || []).slice(0, LIMITS.choices);
        ex = ch.length ? `CASE ${colExpr(col)} ${ch.map(() => 'WHEN ? THEN ?').join(' ')} ELSE NULL END` : colExpr(col);
        ch.forEach((c, i) => params.push(c.label, i));
        break;
      }
      case 'multiselect': case 'link': case 'file': ex = `json_extract(r.data, '$.${key(col.id)}[0]')`; if (col.type !== 'multiselect') ex = `json_array_length(r.data, '$.${key(col.id)}')`; break;
      case 'user': ex = `(SELECT u.full_name FROM users u WHERE u.id = ${col.options.multi ? `json_extract(r.data, '$.${key(col.id)}[0]')` : colExpr(col)})`; break;
      default: ex = colExpr(col);
    }
    return { sql: `(${ex} IS NULL) ASC, ${ex} ${dir}`, params: [...params, ...params] };
  }
  /** Truy vấn bản ghi. q, filters[], match 'all'|'any', sort[], trash. Trả về { where, params, order, orderParams }. */
  function buildQuery(table, cols, user, { q = '', filters = [], match = 'all', sort = [], trash = false } = {}) {
    const colsById = new Map(cols.map((c) => [c.id, c]));
    const where = ['r.table_id = ?', trash ? 'r.deleted_at IS NOT NULL' : 'r.deleted_at IS NULL'];
    const params = [table.id];
    const qs = unaccent(String(q || '').trim()).slice(0, 200);
    if (qs) {
      // Người xem có cột liên kết bị ẩn: không so khớp trên nhãn bản ghi nguồn (xem searchWordSql).
      const word = searchWordSql(cols, hiddenLinkIds(user, cols));
      for (const w of qs.split(/\s+/).slice(0, 8)) { where.push(word.sql); for (let i = 0; i < word.n; i++) params.push(`%${likeEsc(w)}%`); }
    }
    const conds = []; const cparams = [];
    for (const f of (Array.isArray(filters) ? filters : []).slice(0, 30)) {
      const c = filterSql(f, colsById, user);
      if (c) { conds.push(c.sql); cparams.push(...c.params); }
    }
    if (conds.length) { where.push(`(${conds.join(match === 'any' ? ' OR ' : ' AND ')})`); params.push(...cparams); }
    const orders = []; const orderParams = [];
    for (const s of (Array.isArray(sort) ? sort : []).slice(0, 3)) { const o = sortSql(s, colsById); if (o) { orders.push(o.sql); orderParams.push(...o.params); } }
    orders.push(trash ? 'r.deleted_at DESC' : 'r.id DESC');
    return { where: where.join(' AND '), params, order: orders.join(', '), orderParams };
  }
  /** Bổ sung hiển thị: nhãn liên kết (có kiểm quyền xem bảng liên kết), thông tin tệp. */
  function decorate(user, cols, rows) {
    const linkCols = cols.filter((c) => c.type === 'link');
    const fileCols = cols.filter((c) => c.type === 'file');
    const recs = rows.map((r) => ({
      id: r.id, seq: r.seq, label: r.label, data: parseJson(r.data, {}), source: r.source, form_id: r.form_id,
      created_by: r.created_by, created_at: r.created_at, updated_by: r.updated_by, updated_at: r.updated_at, deleted_at: r.deleted_at || undefined,
    }));
    const links = {};
    for (const c of linkCols) {
      const lt = getTable(c.options.table_id);
      const ok = !!lt && (!user || canView(user, lt));
      const ids = [...new Set(recs.flatMap((r) => r.data[key(c.id)] || []))];
      const lcols = ok && lt ? columnsOf(lt.id) : [];
      const lookups = lcols.filter((x) => (c.options.lookup_cols || []).includes(x.id));
      const map = new Map();
      if (ids.length) {
        for (let i = 0; i < ids.length; i += 500) {
          const part = ids.slice(i, i + 500);
          for (const x of db.all(`SELECT id, seq, label, data, deleted_at FROM tbl_records WHERE table_id = ? AND id IN (${part.map(() => '?').join(',')})`, c.options.table_id, ...part)) {
            if (!ok) { map.set(x.id, { id: x.id, hidden: true }); continue; }
            const d = parseJson(x.data, {});
            map.set(x.id, {
              id: x.id, label: x.label || `Bản ghi ${x.seq}`, deleted: !!x.deleted_at,
              lookups: lookups.map((lc) => ({ name: lc.name, text: textOf(lc, d[key(lc.id)]) })).filter((l) => l.text),
            });
          }
        }
      }
      links[c.id] = map;
    }
    const fileIds = [...new Set(recs.flatMap((r) => fileCols.flatMap((c) => r.data[key(c.id)] || [])))];
    const fmap = new Map();
    for (let i = 0; i < fileIds.length; i += 500) {
      const part = fileIds.slice(i, i + 500);
      for (const f of db.all(`SELECT id, original_name, size, mime FROM files WHERE deleted_at IS NULL AND id IN (${part.map(() => '?').join(',')})`, ...part)) fmap.set(f.id, f);
    }
    for (const r of recs) {
      if (linkCols.length) { r.links = {}; for (const c of linkCols) r.links[key(c.id)] = (r.data[key(c.id)] || []).map((id) => links[c.id].get(id) || { id, missing: true }); }
      if (fileCols.length) { r.files = {}; for (const c of fileCols) r.files[key(c.id)] = (r.data[key(c.id)] || []).map((id) => fmap.get(id)).filter(Boolean); }
    }
    return recs;
  }

  // ---------------------------------------------------------------- Dịch vụ cho module khác (ctx.tablesService)
  const publicApi = {
    TYPES,
    /** Danh sách bảng (lọc theo quyền xem nếu truyền user). */
    list(user = null) {
      let rows;
      if (user) {
        const v = visibleWhere(user);
        rows = db.all(`SELECT t.id, t.name, t.description, t.owner_id FROM tbl_tables t WHERE t.deleted_at IS NULL AND ${v.where} ORDER BY t.name`, ...v.params);
      } else rows = db.all('SELECT t.id, t.name, t.description, t.owner_id FROM tbl_tables t WHERE t.deleted_at IS NULL ORDER BY t.name');
      return rows.map((t) => ({ ...t, record_count: recordCount(t.id) }));
    },
    /** Chọn bản ghi: [{ id, label }] theo nhãn (cột Tên); kiểm quyền xem khi truyền user. */
    options(tableId, q = '', user = null, { limit = 100 } = {}) {
      const t = getTable(Number(tableId));
      if (!t) return [];
      if (user && !canView(user, t)) return [];
      const lim = Math.min(500, Math.max(1, Number(limit) || 100));
      const qs = unaccent(String(q || '').trim()).slice(0, 200);
      const p = primaryCol(columnsOf(t.id));
      const params = [t.id];
      let where = 'r.table_id = ? AND r.deleted_at IS NULL';
      if (qs) {
        if (/^\d+$/.test(qs)) { where += ` AND (r.id = ? OR r.seq = ? OR json_extract(r.sdata, '$.${key(p.id)}') LIKE ? ESCAPE '\\')`; params.push(Number(qs), Number(qs), `%${likeEsc(qs)}%`); } else { where += ` AND json_extract(r.sdata, '$.${key(p.id)}') LIKE ? ESCAPE '\\'`; params.push(`%${likeEsc(qs)}%`); }
      }
      return db.all(`SELECT r.id, r.seq, r.label FROM tbl_records r WHERE ${where} ORDER BY json_extract(r.sdata, '$.${key(p.id)}'), r.id LIMIT ${lim}`, ...params)
        .map((r) => ({ id: r.id, label: r.label || `Bản ghi ${r.seq}` }));
    },
    /** Đọc một bản ghi (không kiểm quyền — nơi gọi kiểm bằng canViewTable). values: { Tên cột: chữ hiển thị }. */
    getRecord(tableId, id) {
      const t = getTable(Number(tableId));
      if (!t) return null;
      const r = db.get('SELECT * FROM tbl_records WHERE id = ? AND table_id = ? AND deleted_at IS NULL', Number(id), t.id);
      if (!r) return null;
      const cols = columnsOf(t.id);
      const data = parseJson(r.data, {});
      const values = {}; const raw = {};
      for (const c of cols) { values[c.name] = textOf(c, data[key(c.id)]); raw[c.name] = data[key(c.id)] ?? null; }
      return { id: r.id, table_id: t.id, table_name: t.name, seq: r.seq, label: r.label || `Bản ghi ${r.seq}`, values, raw, data, source: r.source, created_by: r.created_by, created_at: r.created_at, updated_at: r.updated_at };
    },
    /** Tạo bản ghi: data theo khóa "c<id>", id cột hoặc tên cột. user: người thực hiện (kiểm quyền Biên tập). */
    createRecord(tableId, data, user, { source = 'service', note = null } = {}) {
      const t = getTable(Number(tableId));
      if (!t) throw notFound('Không tìm thấy bảng dữ liệu');
      if (user && !canEdit(user, t)) throw forbidden(`Bạn không có quyền thêm bản ghi vào bảng "${t.name}"`);
      const cols = columnsOf(t.id);
      const id = db.tx(() => {
        assertCapacity(t.id);
        const { data: clean } = prepare(user, t, cols, data || {}, { lenient: true });
        return insertRecord(user, t, cols, clean, { source, note });
      });
      ctx.events.emit('tables.record.created', { id, type: 'tables.record', table_id: t.id, table_name: t.name, title: (getRecordRow(t.id, id) || {}).label || '', actor_id: user ? user.id : null, source });
      return id;
    },
    canViewTable(user, tableId) { return canView(user, getTable(Number(tableId))); },
    canEditTable(user, tableId) { return canEdit(user, getTable(Number(tableId))); },
    columns(tableId) { return columnsOf(Number(tableId)).map((c) => ({ id: c.id, name: c.name, type: c.type, required: c.required, is_primary: c.is_primary, options: c.type === 'select' || c.type === 'multiselect' ? { choices: c.options.choices } : {} })); },
  };

  return {
    PERM, TYPES, ROLES, LIMITS, CHOICE_COLORS, PUBLIC_FORM_TYPES, SYS_COLS, key, parseJson, isEmpty, parseNumber, parseDate,
    getTable, columnsOf, getCol, decodeCol, primaryCol, recordCount, userName, roleOf, canView, canEdit, canManage, visibleWhere, managerIds, deptChain,
    normOptions, compileUserFormula, cleanValue, computeFormulas, textOf, indexOf, prepare, insertRecord, updateRecord, reindexAll, hist, diff,
    assertCapacity, getRecordRow, buildQuery, decorate, syncFiles, fmtDate, publicApi, stripCtl, hiddenLinkIds, maskHistory, searchWordSql, NO_VIEW,
  };
}

module.exports = { makeService, PERM, TYPES, ROLES, LIMITS, PUBLIC_FORM_TYPES, parseNumber, parseDate };
