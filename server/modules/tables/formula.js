'use strict';
/**
 * Bộ tính CÔNG THỨC an toàn cho cột "Công thức" của Bảng dữ liệu — KHÔNG dùng eval/Function.
 *
 * Cú pháp (giống bảng tính, viết tiếng Việt không ảnh hưởng):
 *   - Số: 12, 3.5           - Tham chiếu cột: {Tên cột}  (lưu nội bộ dạng {#id} để đổi tên cột không hỏng công thức)
 *   - Toán tử: + - * / %  (% là chia lấy dư), ngoặc ( ), đổi dấu -x
 *   - So sánh (trả 1/0): =  <>  !=  <  >  <=  >=
 *   - Hàm: SUM, AVG, MIN, MAX, ROUND(x[, số chữ số]), ABS, CEIL, FLOOR, IF(điều kiện, đúng, sai), AND, OR, NOT
 * Cột được tham chiếu: Số, Tiền, Ô đánh dấu (1/0), Ngày (tính theo số ngày — hiệu hai ngày là số ngày) và cột Công thức khác
 * (không được tham chiếu vòng).
 * Ô trống: nếu MỌI cột tham chiếu đều trống thì kết quả trống; ngược lại ô trống tính là 0. Chia cho 0: kết quả trống.
 */

const MAX_LEN = 1000;
const MAX_TOKENS = 400;
const MAX_DEPTH = 40;
const FUNCS = {
  SUM: [1, 50], AVG: [1, 50], MIN: [1, 50], MAX: [1, 50], ROUND: [1, 2], ABS: [1, 1], CEIL: [1, 1], FLOOR: [1, 1],
  IF: [3, 3], AND: [1, 20], OR: [1, 20], NOT: [1, 1],
};
const FUNC_ALIASES = { AVERAGE: 'AVG', TONG: 'SUM', TRUNGBINH: 'AVG', NEU: 'IF', CEILING: 'CEIL' };

class FormulaError extends Error {}

function tokenize(src) {
  const s = String(src || '');
  if (s.length > MAX_LEN) throw new FormulaError(`Công thức tối đa ${MAX_LEN} ký tự`);
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      const m = /^(\d+(\.\d+)?|\.\d+)/.exec(s.slice(i));
      if (!m) throw new FormulaError(`Số không hợp lệ tại vị trí ${i + 1}`);
      out.push({ t: 'num', v: Number(m[0]), pos: i });
      i += m[0].length;
      continue;
    }
    if (c === '{') {
      const j = s.indexOf('}', i + 1);
      if (j < 0) throw new FormulaError(`Thiếu dấu "}" đóng tên cột (vị trí ${i + 1})`);
      const name = s.slice(i + 1, j).trim();
      if (!name) throw new FormulaError(`Tên cột trống tại vị trí ${i + 1}`);
      if (name.includes('{')) throw new FormulaError(`Tên cột không được chứa dấu "{" (vị trí ${i + 1})`);
      out.push({ t: 'ref', v: name, pos: i });
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i));
      out.push({ t: 'id', v: m[0].toUpperCase(), pos: i });
      i += m[0].length;
      continue;
    }
    const two = s.slice(i, i + 2);
    if (['<=', '>=', '<>', '!='].includes(two)) { out.push({ t: 'op', v: two === '!=' ? '<>' : two, pos: i }); i += 2; continue; }
    if ('+-*/%()<>=,;'.includes(c)) { out.push({ t: c === ';' ? ',' : (c === '(' || c === ')' || c === ',' ? c : 'op'), v: c === ';' ? ',' : c, pos: i }); i++; continue; }
    throw new FormulaError(`Ký tự không hợp lệ "${c}" tại vị trí ${i + 1}`);
  }
  if (out.length > MAX_TOKENS) throw new FormulaError('Công thức quá dài');
  return out;
}

/**
 * Phân tích công thức thành cây. resolveRef(name) → id cột (ném lỗi nếu không có).
 * Trả về { ast, refs: Set<id> }.
 */
function parse(src, resolveRef) {
  const toks = tokenize(src);
  if (!toks.length) throw new FormulaError('Công thức trống');
  let p = 0;
  const refs = new Set();
  const peek = () => toks[p];
  const at = (tk) => (tk ? `vị trí ${tk.pos + 1}` : 'cuối công thức');
  const expect = (t, v) => {
    const tk = toks[p];
    if (!tk || tk.t !== t || (v !== undefined && tk.v !== v)) throw new FormulaError(`Thiếu "${v || t}" tại ${at(tk)}`);
    p++;
    return tk;
  };
  function primary(depth) {
    if (depth > MAX_DEPTH) throw new FormulaError('Công thức lồng quá sâu');
    const tk = peek();
    if (!tk) throw new FormulaError('Công thức chưa hoàn chỉnh');
    if (tk.t === 'num') { p++; return { t: 'num', v: tk.v }; }
    if (tk.t === 'ref') {
      p++;
      const id = resolveRef(tk.v);
      refs.add(id);
      return { t: 'ref', id };
    }
    if (tk.t === '(') { p++; const e = cmp(depth + 1); expect(')'); return e; }
    if (tk.t === 'op' && (tk.v === '-' || tk.v === '+')) { p++; const a = primary(depth + 1); return tk.v === '-' ? { t: 'neg', a } : a; }
    if (tk.t === 'id') {
      const name = FUNC_ALIASES[tk.v] || tk.v;
      if (!FUNCS[name]) throw new FormulaError(`Hàm "${tk.v}" không được hỗ trợ (dùng: ${Object.keys(FUNCS).join(', ')})`);
      p++;
      expect('(');
      const args = [];
      if (!(peek() && peek().t === ')')) {
        args.push(cmp(depth + 1));
        while (peek() && peek().t === ',') { p++; args.push(cmp(depth + 1)); }
      }
      expect(')');
      const [min, max] = FUNCS[name];
      if (args.length < min || args.length > max) throw new FormulaError(`Hàm ${name} cần ${min === max ? min : `${min} đến ${max}`} đối số`);
      return { t: 'fn', name, args };
    }
    throw new FormulaError(`Không hiểu "${tk.v}" tại ${at(tk)}`);
  }
  function mul(depth) {
    let a = primary(depth);
    while (peek() && peek().t === 'op' && ['*', '/', '%'].includes(peek().v)) { const op = toks[p++].v; a = { t: 'bin', op, a, b: primary(depth) }; }
    return a;
  }
  function add(depth) {
    let a = mul(depth);
    while (peek() && peek().t === 'op' && ['+', '-'].includes(peek().v)) { const op = toks[p++].v; a = { t: 'bin', op, a, b: mul(depth) }; }
    return a;
  }
  function cmp(depth) {
    let a = add(depth);
    while (peek() && peek().t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(peek().v)) { const op = toks[p++].v; a = { t: 'bin', op, a, b: add(depth) }; }
    return a;
  }
  const ast = cmp(0);
  if (p < toks.length) throw new FormulaError(`Thừa "${toks[p].v}" tại ${at(toks[p])}`);
  return { ast, refs };
}

/** Tính giá trị: getVal(id) → number | null. Trả về số hữu hạn hoặc null. */
function evaluate(ast, getVal) {
  let anyValue = false;
  let sawRef = false;
  const num = (v) => (v === null || v === undefined || Number.isNaN(v) ? 0 : v);
  function ev(n) {
    switch (n.t) {
      case 'num': return n.v;
      case 'ref': {
        sawRef = true;
        const v = getVal(n.id);
        if (v !== null && v !== undefined && Number.isFinite(v)) { anyValue = true; return v; }
        return null;
      }
      case 'neg': { const a = ev(n.a); return a === null ? null : -a; }
      case 'bin': {
        const a = ev(n.a); const b = ev(n.b);
        const x = num(a); const y = num(b);
        switch (n.op) {
          case '+': return x + y;
          case '-': return x - y;
          case '*': return x * y;
          case '/': if (y === 0) throw new FormulaError('Chia cho 0'); return x / y;
          case '%': if (y === 0) throw new FormulaError('Chia cho 0'); return x % y;
          case '=': return x === y ? 1 : 0;
          case '<>': return x !== y ? 1 : 0;
          case '<': return x < y ? 1 : 0;
          case '>': return x > y ? 1 : 0;
          case '<=': return x <= y ? 1 : 0;
          case '>=': return x >= y ? 1 : 0;
          default: throw new FormulaError('Toán tử không hợp lệ');
        }
      }
      case 'fn': {
        if (n.name === 'IF') { const c = num(ev(n.args[0])); return c ? ev(n.args[1]) : ev(n.args[2]); }
        const vals = n.args.map(ev);
        const nums = vals.filter((v) => v !== null && v !== undefined);
        switch (n.name) {
          case 'SUM': return nums.reduce((s, v) => s + v, 0);
          case 'AVG': return nums.length ? nums.reduce((s, v) => s + v, 0) / nums.length : null;
          case 'MIN': return nums.length ? Math.min(...nums) : null;
          case 'MAX': return nums.length ? Math.max(...nums) : null;
          case 'ROUND': {
            const d = Math.max(0, Math.min(10, Math.trunc(num(vals[1]))));
            const f = 10 ** d;
            return Math.round(num(vals[0]) * f) / f;
          }
          case 'ABS': return Math.abs(num(vals[0]));
          case 'CEIL': return Math.ceil(num(vals[0]));
          case 'FLOOR': return Math.floor(num(vals[0]));
          case 'AND': return vals.every((v) => num(v) !== 0) ? 1 : 0;
          case 'OR': return vals.some((v) => num(v) !== 0) ? 1 : 0;
          case 'NOT': return num(vals[0]) === 0 ? 1 : 0;
          default: throw new FormulaError('Hàm không hợp lệ');
        }
      }
      default: throw new FormulaError('Công thức không hợp lệ');
    }
  }
  try {
    const r = ev(ast);
    if (sawRef && !anyValue) return null;
    if (r === null || r === undefined || !Number.isFinite(r)) return null;
    return Math.round(r * 1e10) / 1e10;
  } catch (e) {
    if (e instanceof FormulaError) return null;
    throw e;
  }
}

/** Đổi biểu thức nội bộ ({#12}) sang dạng hiển thị ({Tên cột}). */
function toDisplay(expr, nameOf) {
  return String(expr || '').replace(/\{#(\d+)\}/g, (m, id) => `{${nameOf(Number(id)) || `#${id}`}}`);
}

/** Đổi biểu thức người dùng nhập ({Tên cột}) sang dạng nội bộ ({#id}); trả về { expr, refs }. */
function toInternal(src, resolveRef) {
  const { refs } = parse(src, resolveRef);
  const internal = String(src).replace(/\{([^{}]*)\}/g, (m, name) => `{#${resolveRef(name.trim())}}`);
  return { expr: internal, refs: [...refs] };
}

/** Biên dịch biểu thức nội bộ ({#id}). */
function compileInternal(expr) {
  return parse(expr, (name) => {
    const m = /^#(\d+)$/.exec(name);
    if (!m) throw new FormulaError(`Tham chiếu cột không hợp lệ: ${name}`);
    return Number(m[1]);
  });
}

module.exports = { FormulaError, tokenize, parse, evaluate, toDisplay, toInternal, compileInternal, FUNCS };
