// Bộ đánh giá công thức an toàn (không dùng eval / new Function).
// Hỗ trợ: + - * / ( ), số, tham chiếu mã trường, bảng.cột, và các hàm ROUND, MIN, MAX, SUM, AVG, ABS, CEIL, FLOOR, COUNT, IF.

function toNum(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const cleaned = String(v).replace(/,/g, '').replace(/\./g, '').trim();
  const n = Number(String(v).replace(/,/g, '').trim());
  if (Number.isFinite(n)) return n;
  const n2 = Number(cleaned);
  return Number.isFinite(n2) ? n2 : 0;
}

function tokenize(expr) {
  const tokens = [];
  let i = 0;
  const s = String(expr || '');
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(s[i + 1] || ''))) {
      let num = '';
      while (i < s.length && /[0-9.]/.test(s[i])) num += s[i++];
      tokens.push({ t: 'num', v: parseFloat(num) });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < s.length && /[a-zA-Z0-9_.]/.test(s[i])) id += s[i++];
      tokens.push({ t: 'id', v: id });
      continue;
    }
    if (ch === '>' || ch === '<' || ch === '=' || ch === '!') {
      const two = s.slice(i, i + 2);
      if (['>=', '<=', '==', '!=', '<>'].includes(two)) {
        tokens.push({ t: 'op', v: two });
        i += 2;
      } else {
        tokens.push({ t: 'op', v: ch });
        i++;
      }
      continue;
    }
    if ('+-*/(),'.includes(ch)) {
      tokens.push({ t: ch, v: ch });
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      i++;
      let str = '';
      while (i < s.length && s[i] !== q) str += s[i++];
      i++;
      tokens.push({ t: 'str', v: str });
      continue;
    }
    throw new Error(`Ký tự không hợp lệ: "${ch}"`);
  }
  return tokens;
}

export function validateFormula(expr) {
  if (!expr || !String(expr).trim()) return '';
  try {
    const tokens = tokenize(expr);
    if (!tokens.length) return '';
    let depth = 0;
    for (const tk of tokens) {
      if (tk.t === '(') depth++;
      if (tk.t === ')') depth--;
      if (depth < 0) return 'Dư dấu ngoặc đóng )';
    }
    if (depth !== 0) return 'Thiếu dấu ngoặc đóng )';
    return '';
  } catch (e) {
    return e.message || 'Cú pháp không hợp lệ';
  }
}

export function evalFormula(expr, data = {}) {
  if (!expr || !String(expr).trim()) return null;
  let tokens;
  try {
    tokens = tokenize(expr);
  } catch {
    return null;
  }
  if (!tokens.length) return null;
  let pos = 0;

  const peek = () => tokens[pos] || null;
  const take = () => tokens[pos++];

  function resolveIdent(name) {
    if (name.includes('.')) {
      const [tbl, col] = name.split('.');
      const rows = Array.isArray(data[tbl]) ? data[tbl] : [];
      return rows.map((r) => r?.[col]).filter((x) => x !== undefined && x !== null && x !== '');
    }
    return data[name];
  }

  function callFunc(name, args) {
    const fn = name.toUpperCase();
    const flat = args.flatMap((a) => (Array.isArray(a) ? a : [a]));
    const nums = flat.map(toNum);
    switch (fn) {
      case 'SUM': return nums.reduce((s, x) => s + x, 0);
      case 'AVG': return nums.length ? nums.reduce((s, x) => s + x, 0) / nums.length : 0;
      case 'MIN': return nums.length ? Math.min(...nums) : 0;
      case 'MAX': return nums.length ? Math.max(...nums) : 0;
      case 'COUNT': return flat.filter((x) => x !== null && x !== undefined && x !== '').length;
      case 'ABS': return Math.abs(toNum(args[0]));
      case 'CEIL': return Math.ceil(toNum(args[0]));
      case 'FLOOR': return Math.floor(toNum(args[0]));
      case 'ROUND': {
        const val = toNum(args[0]);
        const dec = Math.max(0, Math.min(8, Math.round(toNum(args[1] ?? 0))));
        const f = 10 ** dec;
        return Math.round(val * f) / f;
      }
      case 'IF': {
        const cond = args[0];
        const truthy = Array.isArray(cond) ? cond.length > 0 : Boolean(cond);
        return truthy ? args[1] : args[2];
      }
      default:
        return 0;
    }
  }

  function parseCompare() {
    let left = parseAdd();
    while (peek()?.t === 'op') {
      const op = take().v;
      const right = parseAdd();
      const l = toNum(left);
      const r = toNum(right);
      if (op === '>') left = l > r;
      else if (op === '<') left = l < r;
      else if (op === '>=') left = l >= r;
      else if (op === '<=') left = l <= r;
      else if (op === '=' || op === '==') left = left == right || l === r;
      else if (op === '!=' || op === '<>') left = left != right;
    }
    return left;
  }

  function parseAdd() {
    let left = parseMul();
    while (peek() && (peek().t === '+' || peek().t === '-')) {
      const op = take().v;
      const right = parseMul();
      left = op === '+' ? toNum(left) + toNum(right) : toNum(left) - toNum(right);
    }
    return left;
  }

  function parseMul() {
    let left = parseUnary();
    while (peek() && (peek().t === '*' || peek().t === '/')) {
      const op = take().v;
      const right = parseUnary();
      if (op === '*') left = toNum(left) * toNum(right);
      else {
        const d = toNum(right);
        left = d === 0 ? 0 : toNum(left) / d;
      }
    }
    return left;
  }

  function parseUnary() {
    if (peek()?.t === '-') { take(); return -toNum(parseUnary()); }
    if (peek()?.t === '+') { take(); return toNum(parseUnary()); }
    return parsePrimary();
  }

  function parsePrimary() {
    const tk = peek();
    if (!tk) return 0;
    if (tk.t === 'num') { take(); return tk.v; }
    if (tk.t === 'str') { take(); return tk.v; }
    if (tk.t === '(') {
      take();
      const val = parseCompare();
      if (peek()?.t === ')') take();
      return val;
    }
    if (tk.t === 'id') {
      take();
      if (peek()?.t === '(') {
        take();
        const args = [];
        if (peek()?.t !== ')') {
          args.push(parseCompare());
          while (peek()?.t === ',') {
            take();
            args.push(parseCompare());
          }
        }
        if (peek()?.t === ')') take();
        return callFunc(tk.v, args);
      }
      return resolveIdent(tk.v);
    }
    return 0;
  }

  try {
    const res = parseCompare();
    if (typeof res === 'boolean') return res ? 1 : 0;
    if (Array.isArray(res)) return res.reduce((s, x) => s + toNum(x), 0);
    return typeof res === 'number' && !Number.isFinite(res) ? 0 : res;
  } catch {
    return null;
  }
}
