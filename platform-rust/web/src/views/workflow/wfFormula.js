/**
 * Công thức của trường quy trình — bản soi của `crates/platform-web/src/workflow/kit.rs`
 * (cùng ngữ pháp, cùng quy tắc tính) để xem trước khi gõ và báo lỗi lúc thiết kế.
 * Máy chủ vẫn là nơi tính giá trị lưu; không dùng eval.
 */
const ARITY = { round: [1, 2], min: [1, 30], max: [1, 30], sum: [1, 30], avg: [1, 30], abs: [1, 1], count: [1, 1], ceil: [1, 1], floor: [1, 1], if: [3, 3] };

function tokenize(src) {
  if (src.length > 500) throw new Error('Công thức tối đa 500 ký tự');
  const re = /\s*(?:(\d+(?:\.\d+)?|\.\d+)|([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)?)|(>=|<=|!=|<>|==|[-+*/%^<>=(),])|(\S))/y;
  const out = [];
  let m;
  while (re.lastIndex < src.length && (m = re.exec(src))) {
    if (m[1] !== undefined) out.push({ num: Number(m[1]) });
    else if (m[2]) out.push({ id: m[2].toLowerCase() });
    else if (m[3]) out.push({ op: m[3] === '==' ? '=' : m[3] === '<>' ? '!=' : m[3] });
    else throw new Error(`Ký tự không hợp lệ “${m[4]}” trong công thức`);
  }
  if (out.length > 300) throw new Error('Công thức quá dài');
  return out;
}

export function parseFormula(expr) {
  const t = tokenize(String(expr || ''));
  if (!t.length) throw new Error('Công thức trống');
  let p = 0;
  let depth = 0;
  const op = () => t[p]?.op;
  const expect = (o) => {
    if (op() !== o) throw new Error(`Thiếu “${o}” trong công thức`);
    p += 1;
  };
  const deeper = () => {
    depth += 1;
    if (depth > 60) throw new Error('Công thức lồng nhau quá sâu');
  };
  const level = (ops, next, repeat) => () => {
    let a = next();
    while (ops.includes(op())) {
      const o = t[p++].op;
      a = { op: o, a, b: next() };
      if (!repeat) break;
    }
    return a;
  };
  function primary() {
    const k = t[p++];
    if (!k) throw new Error('Công thức chưa hoàn chỉnh');
    if (k.num !== undefined) return { num: k.num };
    if (k.op === '(') {
      deeper();
      const e = cmp();
      expect(')');
      depth -= 1;
      return e;
    }
    if (!k.id) throw new Error('Công thức không hợp lệ');
    if (op() !== '(') {
      const [ref, col] = k.id.split('.');
      return { ref, col };
    }
    const arity = ARITY[k.id];
    if (!arity) throw new Error(`Hàm “${k.id.toUpperCase()}” không được hỗ trợ`);
    p += 1;
    deeper();
    const args = [];
    if (op() !== ')') {
      args.push(cmp());
      while (op() === ',') {
        p += 1;
        args.push(cmp());
      }
    }
    expect(')');
    depth -= 1;
    const [min, max] = arity;
    if (args.length < min || args.length > max) throw new Error(`Hàm ${k.id.toUpperCase()} cần ${min === max ? min : `${min}–${max}`} tham số`);
    return { fn: k.id, args };
  }
  function unary() {
    deeper();
    let r;
    if (op() === '-' || op() === '+') {
      const o = t[p++].op;
      const a = unary();
      r = o === '-' ? { neg: a } : a;
    } else {
      r = primary();
      if (op() === '^') {
        p += 1;
        r = { op: '^', a: r, b: unary() };
      }
    }
    depth -= 1;
    return r;
  }
  const mul = level(['*', '/', '%'], unary, true);
  const add = level(['+', '-'], mul, true);
  const cmp = level(['>', '>=', '<', '<=', '=', '!='], add, false);
  const tree = cmp();
  if (p < t.length) throw new Error('Công thức thừa ký hiệu');
  return tree;
}

/** Chữ báo lỗi cú pháp, rỗng nếu hợp lệ. */
export function formulaError(expr) {
  try {
    parseFormula(expr);
    return '';
  } catch (e) {
    return e.message;
  }
}

/** Các mã trường mà công thức tham chiếu. */
export function formulaRefs(node, out = []) {
  if (!node) return out;
  if (node.ref) out.push(node.ref);
  for (const n of [node.a, node.b, node.neg, ...(node.args || [])]) formulaRefs(n, out);
  return out;
}

const finite = (v) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : 0;
  return Number.isFinite(n) ? n : 0;
};

function tableTotals(field, rows) {
  const out = {};
  for (const c of field.columns || []) {
    if (c.type !== 'number' && c.type !== 'money') continue;
    out[c.key] = (Array.isArray(rows) ? rows : []).reduce((s, r) => s + (typeof r?.[c.key] === 'number' ? r[c.key] : 0), 0);
  }
  return out;
}

function evaluate(n, byKey, data) {
  const run = (x) => evaluate(x, byKey, data);
  if (n.num !== undefined) return n.num;
  if (n.ref) {
    const f = byKey[n.ref];
    if (f?.type === 'table') {
      const totals = tableTotals(f, data[n.ref]);
      return n.col ? totals[n.col] || 0 : Object.values(totals).reduce((s, v) => s + v, 0);
    }
    return finite(data[n.ref]);
  }
  if (n.neg) return -run(n.neg);
  if (n.fn === 'if') {
    const c = run(n.args[0]);
    return run(n.args[c !== 0 && !Number.isNaN(c) ? 1 : 2]);
  }
  if (n.fn === 'count') return n.args[0].ref && Array.isArray(data[n.args[0].ref]) ? data[n.args[0].ref].length : 0;
  if (n.fn) {
    const v = n.args.map(run);
    const sum = () => v.reduce((s, x) => s + x, 0);
    switch (n.fn) {
      case 'round': {
        const m = 10 ** Math.min(10, Math.max(0, Math.round(v[1] ?? 0)));
        return (Math.sign(v[0]) * Math.round(Math.abs(v[0]) * m)) / m;
      }
      case 'min': return Math.min(...v);
      case 'max': return Math.max(...v);
      case 'abs': return Math.abs(v[0]);
      case 'sum': return sum();
      case 'avg': return sum() / v.length;
      case 'ceil': return Math.ceil(v[0]);
      default: return Math.floor(v[0]);
    }
  }
  const a = run(n.a);
  const b = run(n.b);
  switch (n.op) {
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '/': return b === 0 ? NaN : a / b;
    case '%': return b === 0 ? NaN : a % b;
    case '^': return a ** b;
    case '>': return Number(a > b);
    case '>=': return Number(a >= b);
    case '<': return Number(a < b);
    case '<=': return Number(a <= b);
    case '=': return Number(a === b);
    default: return Number(a !== b);
  }
}

/**
 * Giá trị mọi trường công thức theo dữ liệu đang nhập: `{ mã: số | null }`.
 * Trường phụ thuộc dữ liệu người dùng không được xem (`hidden`) thì bỏ qua — chỉ máy chủ tính được.
 */
export function computeFormulas(fields, data, hidden = []) {
  const byKey = Object.fromEntries((fields || []).map((f) => [f.key, f]));
  const skip = new Set(hidden);
  const work = { ...data };
  const out = {};
  const list = (fields || []).filter((f) => f.type === 'formula');
  for (let pass = 0; pass < list.length; pass += 1) {
    let changed = false;
    for (const f of list) {
      let value = null;
      try {
        const tree = parseFormula(f.formula);
        if (formulaRefs(tree).some((k) => skip.has(k))) continue;
        const raw = evaluate(tree, byKey, work);
        if (Number.isFinite(raw)) {
          const x = Math.round(raw * 1e6) / 1e6;
          const d = f.format === 'money' ? 0 : f.decimals;
          value = Number.isInteger(d) ? Math.round(x * 10 ** d) / 10 ** d : x;
        }
      } catch {
        value = null;
      }
      if (out[f.key] !== value) {
        out[f.key] = value;
        work[f.key] = value;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return out;
}
