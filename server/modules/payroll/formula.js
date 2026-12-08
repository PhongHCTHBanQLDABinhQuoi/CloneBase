'use strict';
/**
 * Bộ phân tích & tính công thức cho cột tính toán của bảng lương.
 * TỰ VIẾT, KHÔNG dùng eval / new Function / vm: chuỗi công thức chỉ được tách thành từ tố,
 * dựng cây cú pháp bằng phân tích đệ quy xuống và tính trên cây.
 *
 * Cú pháp hỗ trợ:
 *   - Số: 12, 1.5, .5, 8% (= 0,08)
 *   - Mã cột / mã hằng số của mẫu: LUONG_CB, HSL… (không phân biệt hoa thường)
 *   - Phép toán: + - * / (chấp nhận cả − × ÷), dấu âm/dương một ngôi, ngoặc ( )
 *   - So sánh (kết quả 1 = đúng, 0 = sai): =, <>, <, >, <=, >= (chấp nhận cả ==, !=, ≠, ≤, ≥)
 *     Thứ tự ưu tiên như Excel: so sánh thấp nhất, rồi cộng trừ, rồi nhân chia, rồi dấu một ngôi.
 *   - Hàm: ROUND(x[, n]) làm tròn (n âm: làm tròn hàng chục/trăm/nghìn), ROUNDUP, ROUNDDOWN,
 *          MIN(a, b, …), MAX(a, b, …), SUM(a, b, …), ABS(x),
 *          IF(điều_kiện, giá_trị_đúng[, giá_trị_sai]) — chỉ tính nhánh được chọn,
 *          AND(a, b, …), OR(a, b, …) — tính tắt (dừng sớm), NOT(x),
 *          THUE_TNCN(thu_nhập_tính_thuế) — thuế TNCN tháng theo biểu lũy tiến từng phần cấu hình được.
 *     Tên tiếng Việt: LAMTRON, LAMTRONLEN, LAMTRONXUONG, NEU, VA, HOAC, KHONG, TONG.
 *   - Dấu phân cách đối số: dấu phẩy hoặc chấm phẩy.
 *   - Tên đứng trước dấu "(" là hàm; không có ngoặc là mã cột/hằng số (vì vậy một cột có thể đặt mã THUE_TNCN
 *     mà vẫn gọi được hàm THUE_TNCN(...)). Các tên ROUND, ROUNDUP, ROUNDDOWN, MIN, MAX, ABS, LAMTRON…, IF, AND, OR, NOT
 *     không được dùng làm mã.
 */

const MAX_LEN = 500;
const MAX_TOKENS = 300;
const MAX_DEPTH = 40;

const FUNCS = {
  ROUND: { min: 1, max: 2 },
  ROUNDUP: { min: 1, max: 2 },
  ROUNDDOWN: { min: 1, max: 2 },
  MIN: { min: 1, max: 30 },
  MAX: { min: 1, max: 30 },
  SUM: { min: 1, max: 30 },
  ABS: { min: 1, max: 1 },
  IF: { min: 2, max: 3 },
  AND: { min: 1, max: 30 },
  OR: { min: 1, max: 30 },
  NOT: { min: 1, max: 1 },
  THUE_TNCN: { min: 1, max: 1 },
};
const ALIAS = {
  LAMTRON: 'ROUND', LAMTRONLEN: 'ROUNDUP', LAMTRONXUONG: 'ROUNDDOWN',
  NEU: 'IF', VA: 'AND', HOAC: 'OR', KHONG: 'NOT', TONG: 'SUM',
};
/** Tên không được dùng làm mã cột/hằng số (giữ tương thích: các hàm cũ + hàm logic ngắn). */
const RESERVED = new Set(['ROUND', 'ROUNDUP', 'ROUNDDOWN', 'MIN', 'MAX', 'ABS', 'LAMTRON', 'LAMTRONLEN', 'LAMTRONXUONG', 'IF', 'AND', 'OR', 'NOT']);

class FormulaError extends Error {}

const OPS = {
  '+': '+', '-': '-', '−': '-', '–': '-', '*': '*', '×': '*', '/': '/', '÷': '/',
  '(': '(', ')': ')', ',': ',', ';': ',',
  '=': '=', '<': '<', '>': '>', '≤': '<=', '≥': '>=', '≠': '<>',
};
const CMP = new Set(['=', '<>', '<', '>', '<=', '>=']);

function tokenize(src) {
  const s = String(src ?? '');
  if (s.length > MAX_LEN) throw new FormulaError(`Công thức quá dài (tối đa ${MAX_LEN} ký tự)`);
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === ' ') { i++; continue; }
    if ((c >= '0' && c <= '9') || c === '.') {
      let j = i;
      while (j < s.length && ((s[j] >= '0' && s[j] <= '9') || s[j] === '.')) j++;
      const txt = s.slice(i, j);
      if (!/^(\d+(\.\d*)?|\.\d+)$/.test(txt)) throw new FormulaError(`Số không hợp lệ "${txt}" ở vị trí ${i + 1}`);
      let v = Number(txt);
      if (s[j] === '%') { v /= 100; j++; }
      out.push({ t: 'num', v, pos: i });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < s.length && /[A-Za-z0-9_]/.test(s[j])) j++;
      out.push({ t: 'id', v: s.slice(i, j).toUpperCase(), pos: i });
      i = j;
      continue;
    }
    // Toán tử so sánh hai ký tự
    const two = s.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '<>' || two === '!=' || two === '==') {
      out.push({ t: 'op', v: two === '!=' ? '<>' : two === '==' ? '=' : two, pos: i });
      i += 2;
      continue;
    }
    const op = OPS[c];
    if (!op) throw new FormulaError(`Ký tự không hợp lệ "${c}" ở vị trí ${i + 1}`);
    out.push({ t: 'op', v: op, pos: i });
    i++;
  }
  if (out.length > MAX_TOKENS) throw new FormulaError('Công thức quá phức tạp');
  return out;
}

/** Phân tích chuỗi công thức thành cây cú pháp. Ném FormulaError nếu sai cú pháp. */
function parse(src) {
  const toks = tokenize(src);
  if (!toks.length) throw new FormulaError('Công thức trống');
  let p = 0;
  let depth = 0;
  const peek = () => toks[p];
  const isOp = (v) => toks[p] && toks[p].t === 'op' && toks[p].v === v;
  const isCmp = () => toks[p] && toks[p].t === 'op' && CMP.has(toks[p].v);
  const where = () => (toks[p] ? `ở vị trí ${toks[p].pos + 1}` : 'ở cuối công thức');
  const enter = () => { if (++depth > MAX_DEPTH) throw new FormulaError('Công thức lồng quá sâu'); };
  const leave = () => { depth--; };

  function expr() {
    enter();
    let a = additive();
    while (isCmp()) {
      const op = toks[p++].v;
      a = { k: 'cmp', op, a, b: additive() };
    }
    leave();
    return a;
  }
  function additive() {
    let a = term();
    while (isOp('+') || isOp('-')) {
      const op = toks[p++].v;
      a = { k: 'bin', op, a, b: term() };
    }
    return a;
  }
  function term() {
    let a = unary();
    while (isOp('*') || isOp('/')) {
      const op = toks[p++].v;
      a = { k: 'bin', op, a, b: unary() };
    }
    return a;
  }
  function unary() {
    if (isOp('-') || isOp('+')) {
      const op = toks[p++].v;
      enter();
      const a = unary();
      leave();
      return op === '-' ? { k: 'neg', a } : a;
    }
    return primary();
  }
  function primary() {
    const t = peek();
    if (!t) throw new FormulaError('Công thức chưa kết thúc (thiếu số hạng ở cuối)');
    if (t.t === 'num') { p++; return { k: 'num', v: t.v }; }
    if (t.t === 'id') {
      p++;
      if (isOp('(')) {
        const name = ALIAS[t.v] || t.v;
        const fn = FUNCS[name];
        if (!fn) throw new FormulaError(`Hàm không được hỗ trợ: ${t.v}`);
        p++;
        const args = [];
        if (!isOp(')')) {
          args.push(expr());
          while (isOp(',')) { p++; args.push(expr()); }
        }
        if (!isOp(')')) throw new FormulaError(`Thiếu dấu ")" của hàm ${t.v} ${where()}`);
        p++;
        if (args.length < fn.min || args.length > fn.max) {
          throw new FormulaError(`Hàm ${t.v} cần ${fn.min === fn.max ? fn.min : `${fn.min} đến ${fn.max}`} đối số`);
        }
        return { k: 'fn', name, args };
      }
      if (RESERVED.has(t.v)) throw new FormulaError(`${t.v} là tên hàm, cần có ngoặc: ${t.v}(…)`);
      return { k: 'ref', code: t.v };
    }
    if (t.t === 'op' && t.v === '(') {
      p++;
      const a = expr();
      if (!isOp(')')) throw new FormulaError(`Thiếu dấu ")" ${where()}`);
      p++;
      return a;
    }
    throw new FormulaError(`Không mong đợi "${t.v}" ${where()}`);
  }

  const ast = expr();
  if (p < toks.length) throw new FormulaError(`Thừa "${toks[p].v}" ${where()}`);
  return ast;
}

/** Tập mã được tham chiếu trong cây cú pháp. */
function refs(ast, out = new Set()) {
  if (!ast) return out;
  if (ast.k === 'ref') out.add(ast.code);
  else if (ast.k === 'neg') refs(ast.a, out);
  else if (ast.k === 'bin' || ast.k === 'cmp') { refs(ast.a, out); refs(ast.b, out); }
  else if (ast.k === 'fn') ast.args.forEach((x) => refs(x, out));
  return out;
}
/** Cây cú pháp có gọi hàm name không. */
function usesFn(ast, name) {
  if (!ast) return false;
  if (ast.k === 'fn') return ast.name === name || ast.args.some((x) => usesFn(x, name));
  if (ast.k === 'neg') return usesFn(ast.a, name);
  if (ast.k === 'bin' || ast.k === 'cmp') return usesFn(ast.a, name) || usesFn(ast.b, name);
  return false;
}

/** Làm sạch sai số dấu phẩy động (0.1 + 0.2). */
const clean = (x) => (Number.isFinite(x) ? Number(Number(x).toPrecision(15)) : x);

function roundTo(x, n, mode) {
  const digits = Math.max(-12, Math.min(10, Math.trunc(n || 0)));
  const f = 10 ** digits;
  const sign = x < 0 ? -1 : 1;
  const ax = clean(Math.abs(x) * f);
  let r;
  if (mode === 'up') r = Math.ceil(ax);
  else if (mode === 'down') r = Math.floor(ax);
  else r = Math.round(ax); // nửa lên (làm tròn xa số 0 như Excel vì đang tính trên trị tuyệt đối)
  return clean((sign * r) / f);
}

/**
 * Thuế theo biểu lũy tiến từng phần.
 * brackets: [{ to: ngưỡng trên của bậc (null = không giới hạn), rate: thuế suất (0,05 = 5%) }] theo thứ tự tăng dần.
 * Trả về số thuế (chưa làm tròn). Thu nhập tính thuế ≤ 0 → 0.
 */
function progressiveTax(income, brackets) {
  const x = Number(income);
  if (!Number.isFinite(x) || x <= 0) return 0;
  let tax = 0;
  let lower = 0;
  for (const b of brackets || []) {
    const upper = b.to === null || b.to === undefined || b.to === '' ? Infinity : Number(b.to);
    const rate = Number(b.rate) || 0;
    if (x <= lower) break;
    tax += (Math.min(x, upper) - lower) * rate;
    lower = upper;
    if (upper === Infinity) break;
  }
  return clean(tax);
}

/** Kiểm tra biểu thuế: ngưỡng tăng dần, thuế suất 0–100%, bậc cuối không giới hạn. Trả về thông báo lỗi hoặc null. */
function checkBrackets(brackets) {
  if (!Array.isArray(brackets) || !brackets.length) return 'Biểu thuế cần ít nhất một bậc';
  if (brackets.length > 20) return 'Biểu thuế tối đa 20 bậc';
  let prev = 0;
  for (let i = 0; i < brackets.length; i++) {
    const b = brackets[i] || {};
    const last = i === brackets.length - 1;
    const rate = Number(b.rate);
    if (b.rate === null || b.rate === undefined || b.rate === '' || !Number.isFinite(rate) || rate < 0 || rate > 1) return `Bậc ${i + 1}: thuế suất phải từ 0% đến 100%`;
    if (last) {
      if (b.to !== null && b.to !== undefined && b.to !== '') return 'Bậc cuối cùng không có ngưỡng trên (phần vượt)';
    } else {
      const to = Number(b.to);
      if (b.to === null || b.to === undefined || b.to === '' || !Number.isFinite(to)) return `Bậc ${i + 1}: cần ngưỡng trên`;
      if (to <= prev) return `Bậc ${i + 1}: ngưỡng trên phải lớn hơn bậc trước`;
      prev = to;
    }
  }
  return null;
}

class EvalError extends Error {}

const truthy = (v) => v !== 0;

/**
 * Tính cây cú pháp. get(code) trả về số; env: { tax: biểu thuế tháng cho THUE_TNCN }.
 * Ném EvalError nếu không tính được.
 */
function evaluate(ast, get, env = {}) {
  switch (ast.k) {
    case 'num': return ast.v;
    case 'ref': return get(ast.code);
    case 'neg': return -evaluate(ast.a, get, env);
    case 'bin': {
      const a = evaluate(ast.a, get, env);
      const b = evaluate(ast.b, get, env);
      let r;
      if (ast.op === '+') r = a + b;
      else if (ast.op === '-') r = a - b;
      else if (ast.op === '*') r = a * b;
      else {
        if (b === 0) throw new EvalError('Chia cho 0');
        r = a / b;
      }
      if (!Number.isFinite(r)) throw new EvalError('Kết quả vượt giới hạn');
      return clean(r);
    }
    case 'cmp': {
      const a = clean(evaluate(ast.a, get, env));
      const b = clean(evaluate(ast.b, get, env));
      switch (ast.op) {
        case '=': return a === b ? 1 : 0;
        case '<>': return a !== b ? 1 : 0;
        case '<': return a < b ? 1 : 0;
        case '>': return a > b ? 1 : 0;
        case '<=': return a <= b ? 1 : 0;
        case '>=': return a >= b ? 1 : 0;
        default: throw new EvalError('Phép so sánh không hợp lệ');
      }
    }
    case 'fn': {
      const ev = (x) => evaluate(x, get, env);
      switch (ast.name) {
        case 'IF': return truthy(ev(ast.args[0])) ? ev(ast.args[1]) : (ast.args[2] ? ev(ast.args[2]) : 0);
        case 'AND': { for (const x of ast.args) if (!truthy(ev(x))) return 0; return 1; }
        case 'OR': { for (const x of ast.args) if (truthy(ev(x))) return 1; return 0; }
        case 'NOT': return truthy(ev(ast.args[0])) ? 0 : 1;
        default: break;
      }
      const v = ast.args.map(ev);
      switch (ast.name) {
        case 'ROUND': return roundTo(v[0], v[1], 'half');
        case 'ROUNDUP': return roundTo(v[0], v[1], 'up');
        case 'ROUNDDOWN': return roundTo(v[0], v[1], 'down');
        case 'MIN': return Math.min(...v);
        case 'MAX': return Math.max(...v);
        case 'SUM': return clean(v.reduce((s, x) => s + x, 0));
        case 'ABS': return Math.abs(v[0]);
        case 'THUE_TNCN': {
          if (!env || !Array.isArray(env.tax) || !env.tax.length) throw new EvalError('Chưa cấu hình biểu thuế TNCN');
          return progressiveTax(v[0], env.tax);
        }
        default: throw new EvalError(`Hàm không hỗ trợ ${ast.name}`);
      }
    }
    default: throw new EvalError('Công thức không hợp lệ');
  }
}

// ---------------------------------------------------------------------------------------------
// Định nghĩa bảng lương (cột + hằng số)
// ---------------------------------------------------------------------------------------------
const CODE_RE = /^[A-Z_][A-Z0-9_]{0,29}$/;
const KINDS = ['number', 'money', 'text', 'coef'];
const GROUPS = ['info', 'income', 'deduction', 'employer', 'total'];

/**
 * Kiểm tra & biên dịch định nghĩa: trả về { ok, errors:[{code, field, message}], order:[mã cột công thức theo thứ tự tính], asts }
 * columns: [{code, name, kind, grp, formula, source}] ; constants: [{code, name, value}]
 * Cột có `source` (lấy dữ liệu hệ thống) được coi như cột nhập (giá trị nằm trong dữ liệu dòng), không có công thức.
 */
function compile(columns, constants, { normName } = {}) {
  const errors = [];
  const asts = Object.create(null);
  const colByCode = new Map();
  const constByCode = new Map();
  const seen = new Map();
  const seenNames = new Map();
  const nn = normName || ((s) => String(s || '').trim().toLowerCase());

  const addErr = (code, message, field = 'code') => errors.push({ code, field, message });

  for (const c of constants || []) {
    const code = String(c.code || '').trim().toUpperCase();
    if (!CODE_RE.test(code)) { addErr(code, `Mã hằng số "${c.code || ''}" không hợp lệ (chữ không dấu, số, gạch dưới; bắt đầu bằng chữ; tối đa 30 ký tự)`); continue; }
    if (RESERVED.has(code)) { addErr(code, `Mã "${code}" trùng tên hàm`); continue; }
    if (seen.has(code)) { addErr(code, `Mã "${code}" bị trùng`); continue; }
    if (!Number.isFinite(Number(c.value)) || c.value === null || c.value === '') addErr(code, `Hằng số ${code} phải có giá trị số`, 'value');
    seen.set(code, 'const');
    constByCode.set(code, c);
  }
  for (const c of columns || []) {
    const code = String(c.code || '').trim().toUpperCase();
    if (!CODE_RE.test(code)) { addErr(code, `Mã cột "${c.code || ''}" không hợp lệ (chữ không dấu, số, gạch dưới; bắt đầu bằng chữ; tối đa 30 ký tự)`); continue; }
    if (RESERVED.has(code)) { addErr(code, `Mã "${code}" trùng tên hàm`); continue; }
    if (seen.has(code)) { addErr(code, `Mã "${code}" bị trùng`); continue; }
    if (!String(c.name || '').trim()) addErr(code, `Cột ${code} chưa có tên`, 'name');
    const n = nn(c.name);
    if (n && seenNames.has(n)) addErr(code, `Tên cột "${c.name}" bị trùng với cột ${seenNames.get(n)}`, 'name');
    else if (n) seenNames.set(n, code);
    if (!KINDS.includes(c.kind)) addErr(code, `Kiểu dữ liệu của cột ${code} không hợp lệ`, 'kind');
    if (!GROUPS.includes(c.grp)) addErr(code, `Nhóm của cột ${code} không hợp lệ`, 'grp');
    seen.set(code, 'col');
    colByCode.set(code, c);
  }

  const deps = Object.create(null);
  for (const [code, c] of colByCode) {
    const f = String(c.formula || '').trim();
    if (!f) continue;
    if (c.source) { addErr(code, `Cột ${code} lấy dữ liệu hệ thống nên không có công thức`, 'formula'); continue; }
    if (c.kind === 'text') { addErr(code, `Cột văn bản ${code} không thể có công thức`, 'formula'); continue; }
    try {
      const ast = parse(f);
      const used = [...refs(ast)];
      for (const r of used) {
        if (!seen.has(r)) throw new FormulaError(`Không có cột hoặc hằng số mã "${r}"`);
        const rc = colByCode.get(r);
        if (rc && rc.kind === 'text') throw new FormulaError(`Không dùng được cột văn bản "${r}" trong công thức`);
      }
      asts[code] = ast;
      deps[code] = used.filter((r) => colByCode.has(r));
    } catch (e) {
      if (!(e instanceof FormulaError)) throw e;
      addErr(code, `Công thức cột ${code}: ${e.message}`, 'formula');
    }
  }

  // Sắp thứ tự tính & phát hiện vòng lặp tham chiếu (DFS 3 màu)
  const order = [];
  const state = Object.create(null);
  const cycles = new Set();
  function visit(code, stack) {
    if (state[code] === 2) return;
    if (state[code] === 1) {
      const loop = stack.slice(stack.indexOf(code)).concat(code);
      const key = [...new Set(loop)].sort().join(',');
      if (!cycles.has(key)) {
        cycles.add(key);
        addErr(code, `Vòng lặp tham chiếu giữa các cột: ${loop.join(' > ')}`, 'formula');
      }
      return;
    }
    state[code] = 1;
    stack.push(code);
    for (const d of deps[code] || []) if (asts[d] || deps[d]) visit(d, stack);
    stack.pop();
    state[code] = 2;
    order.push(code);
  }
  for (const code of Object.keys(asts)) visit(code, []);
  const cyclic = new Set();
  for (const key of cycles) key.split(',').forEach((c) => cyclic.add(c));

  return { ok: !errors.length, errors, order: order.filter((c) => !cyclic.has(c)), cyclic: [...cyclic], asts, colByCode, constByCode };
}

/**
 * Tính một dòng. compiled: kết quả compile(); input: { mã: giá trị nhập }; env: { tax: biểu thuế tháng }.
 * Trả về { calc: { mãCôngThức: số | null }, errors: { mã: thông báo } }.
 * Ô số để trống được tính là 0 trong công thức.
 */
function computeRow(compiled, input, env = {}) {
  const calc = Object.create(null);
  const errors = {};
  const failed = new Set();
  const get = (code) => {
    if (compiled.constByCode.has(code)) return Number(compiled.constByCode.get(code).value) || 0;
    if (compiled.asts[code]) {
      if (failed.has(code) || !(code in calc)) throw new EvalError(`cột ${code} bị lỗi`);
      return calc[code];
    }
    const v = input ? input[code] : null;
    const n = typeof v === 'number' ? v : Number(v);
    return v === null || v === undefined || v === '' || !Number.isFinite(n) ? 0 : n;
  };
  for (const code of compiled.cyclic) { failed.add(code); calc[code] = null; errors[code] = 'Vòng lặp tham chiếu'; }
  for (const code of compiled.order) {
    try {
      const v = evaluate(compiled.asts[code], get, env);
      if (!Number.isFinite(v)) throw new EvalError('Kết quả không hợp lệ');
      calc[code] = clean(v);
    } catch (e) {
      if (!(e instanceof EvalError)) throw e;
      failed.add(code);
      calc[code] = null;
      errors[code] = /^cột /.test(e.message) ? `Không tính được do ${e.message}` : e.message;
    }
  }
  return { calc, errors };
}

module.exports = {
  parse, tokenize, refs, usesFn, evaluate, compile, computeRow, roundTo, progressiveTax, checkBrackets,
  FormulaError, EvalError, KINDS, GROUPS, CODE_RE, RESERVED, FUNCS, ALIAS,
};
