'use strict';
/**
 * Bộ công cụ trường dữ liệu mở rộng — dùng chung cho Đề xuất (requests) và Quy trình (workflow):
 *  - Đọc số tiền bằng chữ (tiếng Việt)                         : moneyWords(n)
 *  - Công thức an toàn (không dùng eval)                        : parseFormula, formulaRefs, evalFormula, computeFormulas
 *  - Làm sạch HTML của trình soạn thảo có định dạng (danh sách trắng): sanitizeHtml, htmlToText
 *  - Trường bảng (cột tự định nghĩa, dòng tổng, nhập từ Excel) : normColumns, cleanTable, tableTotals, parseTableFile
 *  - Trường "Từ bảng dữ liệu"                                   : cleanTableRef (dùng ctx.tablesService khi có)
 *  - Điều kiện kết hợp AND/OR theo nhóm                         : normCondTree, evalCondTree, condTreeText
 *  - Chuyển giá trị giữa hai kiểu trường (chuyển loại, chuyển tiếp): convertValue
 */
const { badRequest, unaccent } = require('../../core/http');

// =====================================================================================================================
// Số tiền bằng chữ
// =====================================================================================================================
const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
const UNITS = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'];

function readTriple(n, full) {
  const h = Math.floor(n / 100); const t = Math.floor((n % 100) / 10); const u = n % 10;
  const out = [];
  if (full || h > 0) out.push(DIGITS[h], 'trăm');
  if (t === 0) {
    if (u > 0) { if (full || h > 0) out.push('linh'); out.push(DIGITS[u]); }
  } else if (t === 1) {
    out.push('mười');
    if (u === 5) out.push('lăm'); else if (u > 0) out.push(DIGITS[u]);
  } else {
    out.push(DIGITS[t], 'mươi');
    if (u === 1) out.push('mốt'); else if (u === 4) out.push('tư'); else if (u === 5) out.push('lăm'); else if (u > 0) out.push(DIGITS[u]);
  }
  return out.join(' ');
}
/** Đọc số nguyên bằng chữ (không viết hoa, không đơn vị). */
function numberWords(n) {
  n = Math.round(Number(n));
  if (!Number.isFinite(n)) return '';
  if (n === 0) return 'không';
  const neg = n < 0; n = Math.abs(n);
  if (n >= 1e18) return String(n);
  const groups = [];
  while (n > 0) { groups.push(n % 1000); n = Math.floor(n / 1000); }
  const parts = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (!g) continue;
    const full = i < groups.length - 1; // nhóm không đứng đầu → đọc đủ "không trăm", "linh"
    parts.push(`${readTriple(g, full)}${UNITS[i] ? ` ${UNITS[i]}` : ''}`);
  }
  return `${neg ? 'âm ' : ''}${parts.join(' ')}`.replace(/\s+/g, ' ').trim();
}
/** "Năm mươi triệu đồng" — viết hoa chữ đầu. */
function moneyWords(n, unit = 'đồng') {
  if (n === null || n === undefined || n === '' || !Number.isFinite(Number(n))) return '';
  const s = numberWords(n);
  return `${s.charAt(0).toUpperCase()}${s.slice(1)}${unit ? ` ${unit}` : ''}`;
}

// =====================================================================================================================
// Số kiểu Việt Nam
// =====================================================================================================================
/** "1.234,5" → 1234.5; "12,5" → 12.5; "1.500" → 1500; "1.5" → 1.5. */
function parseViNumber(v) {
  if (typeof v === 'number') return v;
  let s = String(v ?? '').replace(/\s|đồng|đ|vnd|m2|m²/gi, '').trim();
  if (!s) return NaN;
  const hasDot = s.includes('.'); const hasComma = s.includes(',');
  if (hasDot && hasComma) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (hasComma) {
    s = (s.match(/,/g).length > 1) ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (hasDot && (s.match(/\./g).length > 1 || /^-?\d{1,3}\.\d{3}$/.test(s))) {
    s = s.replace(/\./g, '');
  }
  return Number(s);
}
const parseMoney = (v) => {
  if (typeof v === 'number') return Math.round(v);
  const s = String(v ?? '').replace(/\s|đồng|đ|vnd/gi, '').replace(/[,.]\d{1,2}$/, '').replace(/[^\d-]/g, '');
  return s ? Number(s) : NaN;
};
const fmtNum = (n, d = 2) => (n === null || n === undefined || n === '' ? '' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: d }));
const fmtMoney = (n) => (n === null || n === undefined || n === '' ? '' : `${Number(n).toLocaleString('vi-VN')} đồng`);

// =====================================================================================================================
// Công thức: + - * / % ^, ngoặc, so sánh (> >= < <= = !=), hàm ROUND MIN MAX ABS SUM COUNT CEIL FLOOR IF AVG
// Tham chiếu: mã trường (số, số tiền, công thức) hoặc bang.cot (tổng cột của trường bảng)
// =====================================================================================================================
const FUNCS = {
  round: { min: 1, max: 2 }, min: { min: 1, max: 30 }, max: { min: 1, max: 30 }, abs: { min: 1, max: 1 }, sum: { min: 1, max: 30 },
  count: { min: 1, max: 1 }, ceil: { min: 1, max: 1 }, floor: { min: 1, max: 1 }, if: { min: 3, max: 3 }, avg: { min: 1, max: 30 },
};
function tokenize(src) {
  const s = String(src || '');
  if (s.length > 500) throw new Error('Công thức tối đa 500 ký tự');
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      const m = /^(\d+(\.\d+)?|\.\d+)/.exec(s.slice(i));
      if (!m) throw new Error(`Số không hợp lệ tại vị trí ${i + 1}`);
      out.push({ t: 'num', v: Number(m[0]) }); i += m[0].length; continue;
    }
    if (/[a-zA-Z_]/.test(c)) {
      const m = /^[a-zA-Z_][a-zA-Z0-9_]*(\.[a-zA-Z_][a-zA-Z0-9_]*)?/.exec(s.slice(i));
      out.push({ t: 'id', v: m[0].toLowerCase() }); i += m[0].length; continue;
    }
    const two = s.slice(i, i + 2);
    if (['>=', '<=', '!=', '<>', '=='].includes(two)) { out.push({ t: 'op', v: two === '<>' ? '!=' : two === '==' ? '=' : two }); i += 2; continue; }
    if ('+-*/%^()<>=,'.includes(c)) { out.push({ t: c === '(' || c === ')' || c === ',' ? c : 'op', v: c }); i++; continue; }
    throw new Error(`Ký tự không hợp lệ “${c}” trong công thức`);
  }
  if (out.length > 300) throw new Error('Công thức quá dài');
  return out;
}
/** Phân tích công thức thành cây (ném Error khi sai cú pháp). */
function parseFormula(src) {
  const toks = tokenize(src);
  if (!toks.length) throw new Error('Công thức trống');
  let p = 0; let depth = 0;
  const peek = () => toks[p]; const next = () => toks[p++];
  const expect = (t) => { const k = next(); if (!k || k.t !== t) throw new Error(`Thiếu “${t}” trong công thức`); return k; };
  const guard = () => { if (++depth > 60) throw new Error('Công thức lồng nhau quá sâu'); };
  function cmp() {
    let a = add();
    const k = peek();
    if (k && k.t === 'op' && ['>', '>=', '<', '<=', '=', '!='].includes(k.v)) { next(); a = { t: 'bin', op: k.v, a, b: add() }; }
    return a;
  }
  function add() {
    let a = mul();
    for (let k = peek(); k && k.t === 'op' && (k.v === '+' || k.v === '-'); k = peek()) { next(); a = { t: 'bin', op: k.v, a, b: mul() }; }
    return a;
  }
  function mul() {
    let a = unary();
    for (let k = peek(); k && k.t === 'op' && ['*', '/', '%'].includes(k.v); k = peek()) { next(); a = { t: 'bin', op: k.v, a, b: unary() }; }
    return a;
  }
  function unary() {
    guard();
    const k = peek();
    if (k && k.t === 'op' && (k.v === '-' || k.v === '+')) { next(); const r = { t: 'un', op: k.v, a: unary() }; depth--; return r; }
    const r = power(); depth--; return r;
  }
  function power() {
    const a = primary();
    const k = peek();
    if (k && k.t === 'op' && k.v === '^') { next(); return { t: 'bin', op: '^', a, b: unary() }; }
    return a;
  }
  function primary() {
    const k = next();
    if (!k) throw new Error('Công thức chưa hoàn chỉnh');
    if (k.t === 'num') return { t: 'num', v: k.v };
    if (k.t === '(') { guard(); const e = cmp(); expect(')'); depth--; return e; }
    if (k.t === 'id') {
      if (peek() && peek().t === '(') {
        const fn = FUNCS[k.v];
        if (!fn) throw new Error(`Hàm “${k.v.toUpperCase()}” không được hỗ trợ`);
        next(); guard();
        const args = [];
        if (!(peek() && peek().t === ')')) {
          args.push(cmp());
          while (peek() && peek().t === ',') { next(); args.push(cmp()); }
        }
        expect(')'); depth--;
        if (args.length < fn.min || args.length > fn.max) throw new Error(`Hàm ${k.v.toUpperCase()} cần ${fn.min === fn.max ? fn.min : `${fn.min}–${fn.max}`} tham số`);
        return { t: 'fn', n: k.v, args };
      }
      const [key, col] = k.v.split('.');
      return { t: 'ref', k: key, c: col || null };
    }
    throw new Error(`Không mong đợi “${k.v}” trong công thức`);
  }
  const tree = cmp();
  if (p < toks.length) throw new Error(`Thừa “${toks[p].v}” trong công thức`);
  return tree;
}
function formulaRefs(tree, out = []) {
  if (!tree) return out;
  if (tree.t === 'ref') out.push(tree.c ? `${tree.k}.${tree.c}` : tree.k);
  if (tree.a) formulaRefs(tree.a, out);
  if (tree.b) formulaRefs(tree.b, out);
  if (tree.args) tree.args.forEach((x) => formulaRefs(x, out));
  return out;
}
/** Tính giá trị cây công thức. lookup(key, col) → số hoặc null; rows(key) → mảng dòng bảng (cho COUNT). */
function evalFormula(tree, lookup, rows = () => null) {
  const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? 0 : Number(v));
  const ev = (n) => {
    switch (n.t) {
      case 'num': return n.v;
      case 'ref': return num(lookup(n.k, n.c));
      case 'un': return n.op === '-' ? -ev(n.a) : ev(n.a);
      case 'bin': {
        const a = ev(n.a); const b = ev(n.b);
        switch (n.op) {
          case '+': return a + b; case '-': return a - b; case '*': return a * b;
          case '/': return b === 0 ? NaN : a / b; case '%': return b === 0 ? NaN : a % b; case '^': return a ** b;
          case '>': return a > b ? 1 : 0; case '>=': return a >= b ? 1 : 0; case '<': return a < b ? 1 : 0; case '<=': return a <= b ? 1 : 0;
          case '=': return a === b ? 1 : 0; case '!=': return a !== b ? 1 : 0; default: return NaN;
        }
      }
      case 'fn': {
        if (n.n === 'if') return ev(n.args[0]) ? ev(n.args[1]) : ev(n.args[2]);
        if (n.n === 'count') { const a = n.args[0]; const r = a.t === 'ref' ? rows(a.k) : null; return Array.isArray(r) ? r.length : 0; }
        const vals = n.args.map(ev);
        switch (n.n) {
          case 'round': { const d = Math.max(0, Math.min(10, Math.round(vals[1] || 0))); const m = 10 ** d; return Math.round(vals[0] * m) / m; }
          case 'min': return Math.min(...vals); case 'max': return Math.max(...vals); case 'abs': return Math.abs(vals[0]);
          case 'sum': return vals.reduce((x, y) => x + y, 0); case 'avg': return vals.reduce((x, y) => x + y, 0) / vals.length;
          case 'ceil': return Math.ceil(vals[0]); case 'floor': return Math.floor(vals[0]);
          default: return NaN;
        }
      }
      default: return NaN;
    }
  };
  const v = ev(tree);
  return Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : null;
}

const NUMERIC = ['number', 'money', 'int', 'float', 'currency', 'formula'];
const MONEYISH = ['money', 'currency'];

/** Tổng các cột số / tiền của một trường bảng. */
function tableTotals(f, rows) {
  const out = {};
  for (const c of f.columns || []) {
    if (!['number', 'money'].includes(c.type)) continue;
    out[c.key] = (Array.isArray(rows) ? rows : []).reduce((a, r) => a + (Number.isFinite(Number(r && r[c.key])) && r[c.key] !== null && r[c.key] !== '' ? Number(r[c.key]) : 0), 0);
    out[c.key] = Math.round(out[c.key] * 1e6) / 1e6;
  }
  return out;
}

/** Kiểm tra công thức khi thiết kế: tham chiếu phải là trường số / tiền / công thức / cột số của bảng; không vòng lặp. */
function checkFormulas(fields) {
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const deps = new Map();
  for (const f of fields) {
    if (f.type !== 'formula') continue;
    let tree;
    try { tree = parseFormula(f.formula); } catch (e) { throw badRequest(`Công thức của trường “${f.label}”: ${e.message}`); }
    const refs = formulaRefs(tree);
    for (const r of refs) {
      const [k, c] = r.split('.');
      const g = byKey.get(k);
      if (!g) throw badRequest(`Công thức của trường “${f.label}” tham chiếu mã “${k}” không có trong biểu mẫu`);
      if (g.type === 'table') {
        if (c && !(g.columns || []).some((x) => x.key === c && ['number', 'money'].includes(x.type))) throw badRequest(`Công thức của trường “${f.label}”: bảng “${g.label}” không có cột số “${c}”`);
      } else if (!NUMERIC.includes(g.type)) throw badRequest(`Công thức của trường “${f.label}”: “${g.label}” không phải trường số / số tiền`);
      if (k === f.key) throw badRequest(`Công thức của trường “${f.label}” không được tham chiếu chính nó`);
    }
    deps.set(f.key, refs.map((r) => r.split('.')[0]).filter((k) => (byKey.get(k) || {}).type === 'formula'));
  }
  const state = new Map();
  const visit = (k, path) => {
    if (state.get(k) === 2) return;
    if (state.get(k) === 1) throw badRequest(`Các công thức tham chiếu vòng tròn: ${[...path, k].map((x) => (byKey.get(x) || {}).label || x).join(' đến ')}`);
    state.set(k, 1);
    for (const d of deps.get(k) || []) visit(d, [...path, k]);
    state.set(k, 2);
  };
  for (const k of deps.keys()) visit(k, []);
}

/** Tính mọi trường công thức (theo thứ tự phụ thuộc) và ghi vào data. Trả về data. */
function computeFormulas(fields, data) {
  const list = (fields || []).filter((f) => f.type === 'formula');
  if (!list.length) return data;
  const byKey = new Map((fields || []).map((f) => [f.key, f]));
  const lookup = (k, c) => {
    const f = byKey.get(k);
    if (!f) return null;
    if (f.type === 'table') {
      const t = tableTotals(f, data[k]);
      if (c) return t[c] ?? null;
      return Object.values(t).reduce((a, b) => a + b, 0);
    }
    return data[k];
  };
  const rows = (k) => (Array.isArray(data[k]) ? data[k] : null);
  // Lặp tối đa n lượt để công thức phụ thuộc công thức khác được tính đúng (đã chặn vòng tròn khi thiết kế)
  for (let pass = 0; pass < list.length; pass++) {
    let changed = false;
    for (const f of list) {
      let v = null;
      try { v = evalFormula(parseFormula(f.formula), lookup, rows); } catch { v = null; }
      if (v !== null && f.format === 'money') v = Math.round(v);
      if (v !== null && f.decimals !== undefined && f.format !== 'money') { const m = 10 ** f.decimals; v = Math.round(v * m) / m; }
      if (data[f.key] !== v) { data[f.key] = v; changed = true; }
    }
    if (!changed) break;
  }
  return data;
}

// =====================================================================================================================
// HTML có định dạng: danh sách trắng thẻ / thuộc tính
// =====================================================================================================================
const ALLOWED = new Set(['p', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'sub', 'sup', 'ul', 'ol', 'li', 'h2', 'h3', 'h4',
  'blockquote', 'a', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'div', 'span', 'hr', 'pre', 'code']);
const VOID = new Set(['br', 'hr']);
const DROP_CONTENT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'noscript', 'template', 'svg', 'math', 'textarea', 'select', 'title', 'head', 'xml', 'frameset', 'frame', 'applet', 'base', 'link', 'meta']);
const ENTITY_RE = /^&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,30});/i;
const TAG_RE = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^\s>"'=/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"']+))?)*)\s*(\/?)>/;
const ATTR_RE = /([^\s>"'=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;
const escText = (s) => s.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function decodeEntities(s) {
  return String(s).replace(/&#(\d+);?/g, (_, d) => String.fromCodePoint(Math.min(Number(d), 0x10ffff)))
    .replace(/&#x([0-9a-f]+);?/gi, (_, h) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff)))
    .replace(/&colon;/gi, ':').replace(/&tab;/gi, '\t').replace(/&newline;/gi, '\n').replace(/&amp;/gi, '&');
}
function safeHref(v) {
  const s = decodeEntities(v).replace(/[\u0000- \u007f-\u009f]/g, '').trim();
  if (/^(https?:|mailto:)/i.test(s) || /^#[\w-]*$/.test(s) || /^\/(?!\/)/.test(s)) return s.replace(/"/g, '%22');
  return null;
}
/** Làm sạch HTML: chỉ giữ thẻ / thuộc tính trong danh sách trắng; nội dung script/style bị bỏ hẳn. */
function sanitizeHtml(input, { max = 100000 } = {}) {
  let s = String(input ?? '');
  if (s.length > max * 2) s = s.slice(0, max * 2);
  let out = '';
  const stack = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '<') {
      if (s.startsWith('<!--', i)) { const e = s.indexOf('-->', i + 4); i = e < 0 ? s.length : e + 3; continue; }
      if (/^<[!?]/.test(s.slice(i, i + 2))) { const e = s.indexOf('>', i); i = e < 0 ? s.length : e + 1; continue; }
      const m = TAG_RE.exec(s.slice(i, i + 2000));
      if (!m) { out += '&lt;'; i++; continue; }
      i += m[0].length;
      const closing = !!m[1]; const tag = m[2].toLowerCase();
      if (DROP_CONTENT.has(tag)) {
        if (!closing && !m[4]) {
          const re = new RegExp(`</${tag}\\s*>`, 'i');
          const rest = s.slice(i);
          const mm = re.exec(rest);
          i = mm ? i + mm.index + mm[0].length : s.length;
        }
        continue;
      }
      if (!ALLOWED.has(tag)) continue;
      if (closing) {
        const k = stack.lastIndexOf(tag);
        if (k < 0) continue;
        while (stack.length > k) out += `</${stack.pop()}>`;
        continue;
      }
      let attrs = '';
      if (tag === 'a' || tag === 'td' || tag === 'th' || tag === 'ol') {
        ATTR_RE.lastIndex = 0;
        let a;
        while ((a = ATTR_RE.exec(m[3]))) {
          const name = a[1].toLowerCase(); const val = a[2] ?? a[3] ?? a[4] ?? '';
          if (tag === 'a' && name === 'href') { const h = safeHref(val); if (h) attrs += ` href="${escText(h)}"`; }
          if ((tag === 'td' || tag === 'th') && (name === 'colspan' || name === 'rowspan') && /^\d{1,2}$/.test(val)) attrs += ` ${name}="${val}"`;
          if (tag === 'ol' && name === 'start' && /^\d{1,4}$/.test(val)) attrs += ` start="${val}"`;
        }
        if (tag === 'a') attrs += ' rel="noopener noreferrer" target="_blank"';
      }
      if (VOID.has(tag)) { out += `<${tag}>`; continue; }
      if (stack.length > 100) continue;
      out += `<${tag}${attrs}>`;
      stack.push(tag);
      continue;
    }
    if (c === '>') { out += '&gt;'; i++; continue; }
    if (c === '&') {
      const m = ENTITY_RE.exec(s.slice(i, i + 40));
      if (m) { out += m[0]; i += m[0].length; } else { out += '&amp;'; i++; }
      continue;
    }
    if (c === '"') { out += '&quot;'; i++; continue; }
    out += c; i++;
    if (out.length > max) break;
  }
  while (stack.length) out += `</${stack.pop()}>`;
  return out.trim();
}
/** Chữ thuần từ HTML (in, CSV, tìm kiếm). */
function htmlToText(html) {
  return decodeEntities(String(html || '')
    .replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h\d|tr|blockquote|pre)>/gi, '\n').replace(/<li[^>]*>/gi, '- ')
    .replace(/<\/t[dh]>/gi, '\t').replace(/<[^>]*>/g, ''))
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// =====================================================================================================================
// Trường bảng
// =====================================================================================================================
const COL_TYPES = { text: 'Chữ', number: 'Số', money: 'Số tiền (đồng)', date: 'Ngày', select: 'Danh sách chọn' };
function normColumns(list, label) {
  if (!Array.isArray(list) || !list.length) throw badRequest(`Trường bảng “${label}” cần ít nhất một cột`);
  if (list.length > 20) throw badRequest(`Trường bảng “${label}” tối đa 20 cột`);
  const keys = new Set();
  return list.map((c, i) => {
    c = c || {};
    const lbl = String(c.label || '').trim().slice(0, 100);
    if (!lbl) throw badRequest(`Bảng “${label}”: cột thứ ${i + 1} chưa có tên`);
    let key = String(c.key || '').trim().toLowerCase();
    if (!/^[a-z][a-z0-9_]{0,29}$/.test(key)) {
      key = unaccent(lbl).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || `cot_${i + 1}`;
      if (/^\d/.test(key)) key = `c_${key}`.slice(0, 30);
    }
    if (['stt'].includes(key)) key = `${key}_1`;
    while (keys.has(key)) key = `${key.slice(0, 26)}_${i + 1}`;
    keys.add(key);
    const type = COL_TYPES[c.type] ? c.type : 'text';
    const o = { key, label: lbl, type, required: !!c.required };
    if (['number', 'money'].includes(type)) o.total = c.total === undefined ? true : !!c.total;
    if (type === 'select') {
      const raw = Array.isArray(c.options) ? c.options : String(c.options || '').split(/\r?\n|;/);
      o.options = [...new Set(raw.map((x) => String(x).trim()).filter(Boolean))].slice(0, 100);
      if (!o.options.length) throw badRequest(`Bảng “${label}”, cột “${lbl}” cần ít nhất một lựa chọn`);
    }
    return o;
  });
}
function cleanCell(col, v, where) {
  if (typeof v === 'string') v = v.trim();
  if (v === undefined || v === null || v === '') return null;
  switch (col.type) {
    case 'number': {
      const n = parseViNumber(v);
      if (!Number.isFinite(n)) throw badRequest(`${where}: “${col.label}” phải là số`);
      if (Math.abs(n) > 1e15) throw badRequest(`${where}: “${col.label}” quá lớn`);
      return n;
    }
    case 'money': {
      const n = parseMoney(v);
      if (!Number.isFinite(n)) throw badRequest(`${where}: “${col.label}” phải là số tiền`);
      if (Math.abs(n) > 1e15) throw badRequest(`${where}: “${col.label}” quá lớn`);
      return n;
    }
    case 'date': {
      if (typeof v === 'number' && v > 20000 && v < 80000) {
        const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
        return d.toISOString().slice(0, 10);
      }
      const s = String(v);
      let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
      if (m) return `${m[1]}-${m[2]}-${m[3]}`;
      m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
      if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      throw badRequest(`${where}: “${col.label}” không phải ngày hợp lệ (dd/mm/yyyy)`);
    }
    case 'select': {
      const s = String(v);
      const o = (col.options || []).find((x) => x === s) || (col.options || []).find((x) => unaccent(x) === unaccent(s));
      if (!o) throw badRequest(`${where}: “${col.label}” — lựa chọn “${s}” không hợp lệ`);
      return o;
    }
    default: {
      const s = String(v);
      if (s.length > 2000) throw badRequest(`${where}: “${col.label}” tối đa 2.000 ký tự`);
      return s;
    }
  }
}
/** Làm sạch giá trị trường bảng → mảng dòng { mã cột: giá trị } (bỏ dòng trống). */
function cleanTable(f, v, { draft = false } = {}) {
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = []; } }
  if (!Array.isArray(v)) v = [];
  const max = Math.min(500, Number(f.max_rows) || 200);
  const rows = [];
  for (const raw of v) {
    if (!raw || typeof raw !== 'object') continue;
    const row = {};
    let any = false;
    for (const c of f.columns || []) {
      const cell = cleanCell(c, Array.isArray(raw) ? raw[(f.columns || []).indexOf(c)] : raw[c.key], `${f.label}, dòng ${rows.length + 1}`);
      row[c.key] = cell;
      if (cell !== null) any = true;
    }
    if (!any) continue;
    if (!draft) for (const c of f.columns || []) if (c.required && row[c.key] === null) throw badRequest(`${f.label}, dòng ${rows.length + 1}: cột “${c.label}” là bắt buộc`);
    rows.push(row);
    if (rows.length > max) throw badRequest(`${f.label}: tối đa ${max} dòng`);
  }
  return rows;
}
/** Đọc tệp Excel (.xlsx) hoặc CSV thành các dòng của bảng — ghép cột theo tên hoặc mã cột ở dòng tiêu đề. */
function parseTableFile(buf, name, columns) {
  let matrix;
  if (/\.xlsx$/i.test(name || '') || (buf[0] === 0x50 && buf[1] === 0x4b)) {
    const { readXlsx } = require('../../lib/xlsx');
    let sheets;
    try { sheets = readXlsx(buf); } catch (e) { throw badRequest(`Không đọc được tệp Excel: ${e.message}`); }
    matrix = (sheets.find((s) => (s.rows || []).length) || { rows: [] }).rows;
  } else {
    const text = buf.toString('utf8').replace(/^﻿/, '');
    const first = text.split(/\r?\n/, 1)[0] || '';
    const delim = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
    matrix = [];
    let row = []; let cur = ''; let q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; } else if (ch === '"' && cur === '') q = true;
      else if (ch === delim) { row.push(cur); cur = ''; } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cur); cur = ''; matrix.push(row); row = [];
      } else cur += ch;
    }
    row.push(cur); matrix.push(row);
  }
  matrix = (matrix || []).filter((r) => Array.isArray(r) && r.some((x) => String(x ?? '').trim() !== ''));
  if (!matrix.length) throw badRequest('Tệp không có dữ liệu');
  const norm = (s) => unaccent(String(s ?? '')).replace(/[^a-z0-9]+/g, ' ').trim();
  // Tìm dòng tiêu đề trong 10 dòng đầu: dòng khớp nhiều tên cột nhất
  let headerIdx = 0; let best = -1; let map = [];
  for (let h = 0; h < Math.min(10, matrix.length); h++) {
    const m = matrix[h].map((x) => {
      const n = norm(x);
      const c = columns.find((col) => norm(col.label) === n || col.key === String(x ?? '').trim().toLowerCase());
      return c ? c.key : null;
    });
    const score = m.filter(Boolean).length;
    if (score > best) { best = score; headerIdx = h; map = m; }
  }
  const warnings = [];
  if (best <= 0) {
    // Không có dòng tiêu đề khớp → ghép theo thứ tự cột
    map = columns.map((c) => c.key); headerIdx = -1;
    warnings.push('Không tìm thấy dòng tiêu đề khớp tên cột — dữ liệu được ghép theo thứ tự cột.');
  }
  const missing = columns.filter((c) => !map.includes(c.key)).map((c) => c.label);
  if (missing.length && headerIdx >= 0) warnings.push(`Không có cột: ${missing.join(', ')}`);
  const rows = [];
  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const o = {};
    map.forEach((k, i) => { if (k) o[k] = matrix[r][i] === undefined ? null : matrix[r][i]; });
    const label = norm(Object.values(o)[0]);
    if (/^(tong|tong cong|cong)$/.test(label)) continue; // bỏ dòng tổng trong tệp
    rows.push(o);
  }
  if (rows.length > 500) throw badRequest('Tệp có quá 500 dòng dữ liệu');
  return { rows, warnings };
}

// =====================================================================================================================
// Trường "Từ bảng dữ liệu" (module Bảng dữ liệu — ctx.tablesService, có thể chưa có)
// =====================================================================================================================
function cleanTableRef(f, v, tables) {
  if (v === undefined || v === null || v === '') return null;
  let id; let label;
  if (typeof v === 'object') { id = v.id; label = v.label; } else { id = v; label = null; }
  if (id === undefined || id === null || id === '') return null;
  id = String(id).slice(0, 100);
  label = label === null || label === undefined ? '' : String(label).slice(0, 500);
  if (tables && typeof tables.options === 'function' && f.table_id) {
    let found = null;
    try {
      const tryQ = (q) => { const r = tables.options(f.table_id, q); return Array.isArray(r) ? r : null; };
      const a = tryQ(label) || [];
      found = a.find((x) => String(x.id) === id);
      if (!found) { const b = tryQ('') || []; found = b.find((x) => String(x.id) === id); }
      if (!found && (tryQ('') === null)) found = { id, label }; // dịch vụ trả về bất đồng bộ → chấp nhận giá trị đã chọn
    } catch (e) { throw badRequest(`${f.label}: không tra được bảng dữ liệu (${e.message})`); }
    if (!found) throw badRequest(`${f.label}: giá trị đã chọn không còn trong bảng dữ liệu`);
    return { id: String(found.id), label: String(found.label ?? label).slice(0, 500) };
  }
  return { id, label };
}

// =====================================================================================================================
// Điều kiện kết hợp AND/OR theo nhóm
//  { match: 'all'|'any', groups: [{ match: 'all'|'any', items: [item] }] }
//  item: { kind:'field', field, op, value } | { kind:'expr', expr, op, value } | { kind:'dept', op:'in'|'not_in', ids }
//        | { kind:'tag', op:'has'|'not_has', value }
// =====================================================================================================================
const OPS = { '>': 'lớn hơn', '>=': 'từ', '<': 'nhỏ hơn', '<=': 'không quá', '=': 'bằng', '!=': 'khác', contains: 'có chứa' };
function normCondTree(tree, fields, { where = 'Điều kiện', kinds = ['field', 'expr', 'dept'], deptExists = () => true } = {}) {
  if (!tree || typeof tree !== 'object') return null;
  const groups = Array.isArray(tree.groups) ? tree.groups : [];
  const out = { match: tree.match === 'any' ? 'any' : 'all', groups: [] };
  if (groups.length > 10) throw badRequest(`${where}: tối đa 10 nhóm điều kiện`);
  for (const g of groups) {
    const items = [];
    for (const it of (Array.isArray(g && g.items) ? g.items : []).slice(0, 20)) {
      const kind = it && it.kind ? String(it.kind) : (it && it.expr ? 'expr' : 'field');
      if (!kinds.includes(kind)) throw badRequest(`${where}: loại điều kiện không hợp lệ`);
      if (kind === 'dept') {
        const ids = [...new Set((Array.isArray(it.ids) ? it.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].filter(deptExists);
        if (!ids.length) throw badRequest(`${where}: điều kiện theo phòng/tổ cần chọn ít nhất một phòng/tổ`);
        items.push({ kind, op: it.op === 'not_in' ? 'not_in' : 'in', ids });
        continue;
      }
      if (kind === 'tag') {
        const v = String(it.value || '').trim().slice(0, 40);
        if (!v) throw badRequest(`${where}: điều kiện theo nhãn cần nhập nhãn`);
        items.push({ kind, op: it.op === 'not_has' ? 'not_has' : 'has', value: v });
        continue;
      }
      const op = String(it.op || '');
      if (!OPS[op]) throw badRequest(`${where}: phép so sánh không hợp lệ`);
      if (kind === 'expr') {
        try { const t = parseFormula(it.expr); for (const r of formulaRefs(t)) { const k = r.split('.')[0]; if (!fields.some((f) => f.key === k)) throw new Error(`mã “${k}” không có trong biểu mẫu`); } } catch (e) { throw badRequest(`${where}: công thức điều kiện — ${e.message}`); }
        const n = parseViNumber(it.value);
        if (!Number.isFinite(n)) throw badRequest(`${where}: giá trị so sánh của công thức phải là số`);
        items.push({ kind, expr: String(it.expr).slice(0, 500), op: op === 'contains' ? '=' : op, value: n });
        continue;
      }
      const f = fields.find((x) => x.key === it.field);
      if (!f) throw badRequest(`${where}: trường “${it.field}” không có trong biểu mẫu`);
      let value = it.value;
      if (NUMERIC.includes(f.type)) {
        value = MONEYISH.includes(f.type) || (f.type === 'formula' && f.format === 'money') ? parseMoney(value) : parseViNumber(value);
        if (!Number.isFinite(value)) throw badRequest(`${where}: giá trị so sánh với “${f.label}” phải là số`);
        if (op === 'contains') throw badRequest(`${where}: “có chứa” chỉ dùng cho trường chữ`);
      } else if (f.type === 'checkbox') {
        if (!['=', '!='].includes(op)) throw badRequest(`${where}: “${f.label}” chỉ so sánh bằng / khác`);
        value = value === true || value === 1 || value === '1' || value === 'true';
      } else if (['select', 'select_multi', 'text', 'textarea', 'table_ref', 'user', 'date'].includes(f.type)) {
        value = String(value ?? '').trim().slice(0, 200);
        if (f.type === 'select' && !['contains'].includes(op) && !(f.options || []).includes(value)) throw badRequest(`${where}: giá trị “${value}” không có trong danh sách chọn của “${f.label}”`);
        if (['>', '>=', '<', '<='].includes(op) && f.type !== 'date') throw badRequest(`${where}: “${f.label}” chỉ so sánh bằng / khác / có chứa`);
      } else throw badRequest(`${where}: không đặt điều kiện được theo trường “${f.label}” (kiểu ${f.type})`);
      items.push({ kind: 'field', field: f.key, op, value });
    }
    if (items.length) out.groups.push({ match: g.match === 'any' ? 'any' : 'all', items });
  }
  return out.groups.length ? out : null;
}
/** env: { fields, data, deptMatch(ids)→bool, tags:[...] } */
function evalCondTree(tree, env) {
  if (!tree || !Array.isArray(tree.groups) || !tree.groups.length) return true;
  const fields = env.fields || []; const data = env.data || {};
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const cmp = (a, op, b) => {
    switch (op) {
      case '>': return a > b; case '>=': return a >= b; case '<': return a < b; case '<=': return a <= b;
      case '=': return a === b; case '!=': return a !== b; default: return false;
    }
  };
  const evalItem = (it) => {
    if (it.kind === 'dept') { const inside = env.deptMatch ? !!env.deptMatch(it.ids) : false; return it.op === 'not_in' ? !inside : inside; }
    if (it.kind === 'tag') { const has = (env.tags || []).some((t) => unaccent(t) === unaccent(it.value)); return it.op === 'not_has' ? !has : has; }
    if (it.kind === 'expr') {
      let v = null;
      try {
        const lookup = (k, c) => {
          const f = byKey.get(k);
          if (f && f.type === 'table') { const t = tableTotals(f, data[k]); return c ? t[c] : Object.values(t).reduce((x, y) => x + y, 0); }
          return data[k];
        };
        v = evalFormula(parseFormula(it.expr), lookup, (k) => (Array.isArray(data[k]) ? data[k] : null));
      } catch { v = null; }
      return cmp(v === null ? 0 : v, it.op, Number(it.value));
    }
    const f = byKey.get(it.field);
    if (!f) return true; // trường đã bị xóa → bỏ qua điều kiện
    const v = data[it.field];
    if (NUMERIC.includes(f.type)) {
      const a = v === null || v === undefined || v === '' ? 0 : Number(v);
      return Number.isFinite(a) && cmp(a, it.op, Number(it.value));
    }
    if (f.type === 'checkbox') return it.op === '=' ? !!v === !!it.value : !!v !== !!it.value;
    let a = v;
    if (f.type === 'table_ref') a = v && typeof v === 'object' ? v.label : '';
    if (Array.isArray(a)) {
      const has = a.map((x) => unaccent(String(x))).includes(unaccent(String(it.value)));
      return it.op === '!=' ? !has : (it.op === '=' || it.op === 'contains') ? has : false;
    }
    a = a === null || a === undefined ? '' : String(a);
    if (it.op === 'contains') return unaccent(a).includes(unaccent(String(it.value)));
    if (f.type === 'date' && ['>', '>=', '<', '<='].includes(it.op)) return !!a && cmp(a, it.op, String(it.value));
    return it.op === '=' ? unaccent(a) === unaccent(String(it.value)) : unaccent(a) !== unaccent(String(it.value));
  };
  const evalGroup = (g) => (g.match === 'any' ? g.items.some(evalItem) : g.items.every(evalItem));
  return tree.match === 'any' ? tree.groups.some(evalGroup) : tree.groups.every(evalGroup);
}
function condTreeText(tree, fields, { deptName = (id) => `#${id}` } = {}) {
  if (!tree || !tree.groups || !tree.groups.length) return '';
  const byKey = new Map((fields || []).map((f) => [f.key, f]));
  const itemText = (it) => {
    if (it.kind === 'dept') return `người lập ${it.op === 'not_in' ? 'không thuộc' : 'thuộc'} ${it.ids.map(deptName).join(', ')}`;
    if (it.kind === 'tag') return `${it.op === 'not_has' ? 'không có' : 'có'} nhãn “${it.value}”`;
    if (it.kind === 'expr') return `${it.expr} ${OPS[it.op] || it.op} ${fmtNum(it.value)}`;
    const f = byKey.get(it.field);
    if (!f) return '';
    let v = it.value;
    if (MONEYISH.includes(f.type) || (f.type === 'formula' && f.format === 'money')) v = fmtMoney(v);
    else if (NUMERIC.includes(f.type)) v = fmtNum(v, 4);
    else if (f.type === 'checkbox') v = v ? 'Có' : 'Không';
    else v = `“${v}”`;
    return `${f.label} ${OPS[it.op] || it.op} ${v}`;
  };
  const g = tree.groups.map((x) => {
    const t = x.items.map(itemText).filter(Boolean).join(x.match === 'any' ? ' hoặc ' : ' và ');
    return tree.groups.length > 1 && x.items.length > 1 ? `(${t})` : t;
  });
  return g.join(tree.match === 'any' ? ' hoặc ' : ' và ');
}

// =====================================================================================================================
// Chuyển giá trị giữa hai kiểu trường (chuyển loại đề xuất, chuyển tiếp phiếu)
// =====================================================================================================================
const groupOf = (t) => {
  if (['text', 'textarea', 'richtext'].includes(t)) return 'text';
  if (NUMERIC.includes(t)) return 'num';
  return t;
};
/** Trả về giá trị đã chuyển (thô, cần làm sạch lại theo trường đích) hoặc undefined nếu không chuyển được. */
function convertValue(src, dst, v, userName = (id) => `#${id}`) {
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return undefined;
  if (['title', 'formula'].includes(dst.type)) return undefined;
  const gs = groupOf(src.type); const gd = groupOf(dst.type);
  if (dst.type === 'richtext') return gs === 'text' ? (src.type === 'richtext' ? v : String(v).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/\n/g, '<br>')) : undefined;
  if (gd === 'text') {
    if (src.type === 'richtext') return htmlToText(v).slice(0, dst.type === 'text' ? 1000 : 20000);
    if (gs === 'text') return String(v).slice(0, dst.type === 'text' ? 1000 : 20000);
    if (src.type === 'user') return userName(v);
    if (src.type === 'users') return (Array.isArray(v) ? v : [v]).map(userName).join(', ');
    if (src.type === 'table_ref') return v && v.label ? v.label : undefined;
    if (gs === 'num') return MONEYISH.includes(src.type) ? fmtMoney(v) : fmtNum(v, 4);
    if (['select', 'date', 'datetime'].includes(src.type)) return String(v);
    if (src.type === 'select_multi') return (Array.isArray(v) ? v : [v]).join('; ');
    return undefined;
  }
  if (gd === 'num') return gs === 'num' && Number.isFinite(Number(v)) ? Number(v) : (gs === 'text' && Number.isFinite(parseViNumber(v)) ? parseViNumber(v) : undefined);
  if (dst.type === 'select') { const s = Array.isArray(v) ? v[0] : String(v); return (dst.options || []).find((o) => unaccent(o) === unaccent(s)); }
  if (dst.type === 'select_multi') { const arr = (Array.isArray(v) ? v : [v]).map((x) => unaccent(String(x))); const o = (dst.options || []).filter((x) => arr.includes(unaccent(x))); return o.length ? o : undefined; }
  if (dst.type === 'date') return ['date', 'datetime'].includes(src.type) ? String(v).slice(0, 10) : undefined;
  if (dst.type === 'datetime') return src.type === 'datetime' ? v : (src.type === 'date' ? `${v} 00:00:00` : undefined);
  if (dst.type === 'checkbox') return src.type === 'checkbox' ? !!v : undefined;
  if (dst.type === 'user') return src.type === 'user' ? v : (src.type === 'users' && v.length ? v[0] : undefined);
  if (dst.type === 'users') return src.type === 'users' ? v : (src.type === 'user' ? [v] : undefined);
  if (dst.type === 'table') {
    if (src.type !== 'table') return undefined;
    // ghép cột cùng mã hoặc cùng tên
    const rows = (Array.isArray(v) ? v : []).map((r) => {
      const o = {};
      for (const dc of dst.columns || []) {
        const sc = (src.columns || []).find((c) => c.key === dc.key) || (src.columns || []).find((c) => unaccent(c.label) === unaccent(dc.label));
        o[dc.key] = sc ? r[sc.key] : null;
      }
      return o;
    });
    return rows.length ? rows : undefined;
  }
  if (dst.type === 'table_ref') return src.type === 'table_ref' && src.table_id === dst.table_id ? v : undefined;
  if (dst.type === 'files' || dst.type === 'file') return ['files', 'file'].includes(src.type) ? v : undefined;
  return undefined;
}

module.exports = {
  numberWords, moneyWords, parseViNumber, parseMoney, fmtNum, fmtMoney,
  parseFormula, formulaRefs, evalFormula, checkFormulas, computeFormulas, NUMERIC, MONEYISH,
  sanitizeHtml, htmlToText,
  COL_TYPES, normColumns, cleanTable, tableTotals, parseTableFile, cleanTableRef,
  OPS, normCondTree, evalCondTree, condTreeText, convertValue,
};
