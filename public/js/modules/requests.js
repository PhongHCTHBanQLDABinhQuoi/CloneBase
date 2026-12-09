// Giao diện module ĐỀ XUẤT – PHÊ DUYỆT: danh sách theo thẻ (cần tôi duyệt, quá hạn, đã đánh dấu, nháp…) và theo danh mục,
// lập/gửi đề xuất theo biểu mẫu động (kèm chọn người duyệt cho bước "tự chọn", xem trước luồng), chi tiết + tiến trình duyệt
// (tuần tự/song song, SLA, bộ đếm), duyệt / từ chối / trả lại / chuyển tiếp / bổ sung người duyệt, in phiếu,
// quản lý loại đề xuất (thiết kế biểu mẫu + luồng duyệt, nạp mẫu theo Base), thống kê.
// Đợt 3: trường bảng / công thức / tiền bằng chữ / nhiều tệp / văn bản định dạng / từ bảng dữ liệu, trường dành cho người duyệt, điều kiện VÀ / HOẶC,
// giao hẳn bước, SLA do người đề xuất đặt, người theo dõi theo điều kiện, liên kết, chuyển loại, mẫu in Word (QR), ký điện tử, nhãn theo nhóm, xuất Excel.
// Xuất các thành phần dùng chung cho module Quy trình: mountExtraFields, toFormFields, collectData, dataGrid, fmtValue, condTreeEditor,
// esignCardHtml, bindEsign, printTemplatesDialog, pickLinkTarget, sanitizeHtml, moneyWords, computeFormulas.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, avatar, avatars, userCell, badge, statusBadge, fmtDate, fmtDateTime, relTime, pageHead, tabs, empty,
  modal, formModal, confirmDialog, promptDialog, toast, toastError, renderFields, userPicker, textToHtml, download, qs, fmtNum, unaccent,
  dropdownMenu, debounce, progressBar, todayStr, loading, loadCss,
} from '../core/ui.js';
import { mountAttachments, mountComments, historyTimeline } from '../core/components.js';

export const STATUS = {
  draft: ['Nháp', 'gray'], pending: ['Chờ duyệt', 'violet'], approved: ['Đã duyệt', 'green'],
  rejected: ['Từ chối', 'red'], returned: ['Trả lại bổ sung', 'orange'], cancelled: ['Đã hủy', 'gray'], invalidated: ['Đã vô hiệu', 'red'],
};
const TASK_STATUS = { todo: ['Chưa thực hiện', 'gray'], doing: ['Đang thực hiện', 'blue'], review: ['Chờ duyệt', 'violet'], done: ['Hoàn thành', 'green'], cancelled: ['Đã hủy', 'gray'] };
const nameOfUser = (id) => (store.user(id) || {}).full_name || `#${id}`;
const STEP_STATUS = {
  waiting: ['Chưa đến lượt', 'gray'], pending: ['Đang chờ duyệt', 'violet'], approved: ['Đã duyệt', 'green'], rejected: ['Từ chối', 'red'],
  returned: ['Trả lại', 'orange'], skipped: ['Bỏ qua', 'gray'], cancelled: ['Không thực hiện', 'gray'],
};
const APPR_STATUS = {
  pending: ['Chờ duyệt', 'violet'], queued: ['Chờ đến lượt', 'gray'], approved: ['Đồng ý', 'green'], rejected: ['Từ chối', 'red'],
  returned: ['Trả lại', 'orange'], forwarded: ['Đã chuyển tiếp', 'blue'], skipped: ['Không cần duyệt', 'gray'],
};
const MODE_SHORT = { sequential: 'tuần tự', parallel: 'song song', any: 'một người bất kỳ' };
const FLEX = 'flex__';
// Ngôi sao tô màu (đã đánh dấu) — SVG tĩnh, không chứa dữ liệu người dùng
const STAR_ON = raw('<svg class="icon sm" viewBox="0 0 24 24" aria-hidden="true" style="fill:var(--gold);stroke:var(--warning)"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>');
const starIcon = (on) => (on ? STAR_ON : icon('star', 'sm'));
const fmtSla = (h) => `${fmtNum(h, 2)} giờ`;

// =====================================================================================================================
// Biểu mẫu động (dùng chung với module Quy trình)
// =====================================================================================================================
export const FIELD_TYPES = {
  text: 'Văn bản ngắn', textarea: 'Đoạn văn bản', richtext: 'Văn bản có định dạng', number: 'Số', money: 'Số tiền (đồng, kèm bằng chữ)',
  formula: 'Công thức (tự tính)', date: 'Ngày', datetime: 'Ngày giờ', select: 'Danh sách chọn', checkbox: 'Ô đánh dấu (có/không)',
  user: 'Chọn một người', users: 'Chọn nhiều người', table: 'Bảng (nhiều dòng)', files: 'Nhiều tệp đính kèm', table_ref: 'Từ bảng dữ liệu',
  title: 'Tiêu đề nhóm (không nhập)',
};
export const COND_TYPES = ['number', 'money', 'select', 'checkbox', 'formula'];
const OPS = { '>': 'lớn hơn', '>=': 'từ (≥)', '<': 'nhỏ hơn', '<=': 'không quá (≤)', '=': 'bằng', '!=': 'khác' };
const PREFIX = 'd__';
/** Kiểu cần ô nhập riêng (gắn sau khi dựng biểu mẫu): bảng, văn bản định dạng, từ bảng dữ liệu, công thức (chỉ hiển thị). */
const XTYPES = ['table', 'richtext', 'table_ref', 'formula'];
const NUMERIC = ['number', 'money', 'int', 'float', 'currency', 'formula'];
const MONEYISH = ['money', 'currency'];
export const COL_TYPES = { text: 'Chữ', number: 'Số', money: 'Số tiền (đồng)', date: 'Ngày', select: 'Danh sách chọn' };

export function fmtMoney(n) { return n === null || n === undefined || n === '' ? '' : `${fmtNum(n)} đồng`; }
export function fmtHours(h) {
  if (h === null || h === undefined) return '—';
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} phút`;
  if (h < 24) return `${fmtNum(h, 1)} giờ`;
  return `${fmtNum(h / 24, 1)} ngày`;
}
/** Tạo mã trường từ tên: "Dự toán kinh phí" → du_toan_kinh_phi */
export function slugKey(label) {
  let k = unaccent(label).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  if (!k) k = 'truong';
  if (/^\d/.test(k)) k = `f_${k}`.slice(0, 40);
  return k;
}

// ---------------------------------------------------------------------------------------------------------------------
// Số tiền bằng chữ, số kiểu Việt Nam, công thức (cùng cú pháp với máy chủ, không dùng eval)
// ---------------------------------------------------------------------------------------------------------------------
const DIG = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
const UNIT = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'];
function readTriple(n, full) {
  const h = Math.floor(n / 100); const t = Math.floor((n % 100) / 10); const u = n % 10; const o = [];
  if (full || h > 0) o.push(DIG[h], 'trăm');
  if (t === 0) { if (u > 0) { if (full || h > 0) o.push('linh'); o.push(DIG[u]); } } else if (t === 1) { o.push('mười'); if (u === 5) o.push('lăm'); else if (u > 0) o.push(DIG[u]); } else {
    o.push(DIG[t], 'mươi'); if (u === 1) o.push('mốt'); else if (u === 4) o.push('tư'); else if (u === 5) o.push('lăm'); else if (u > 0) o.push(DIG[u]);
  }
  return o.join(' ');
}
/** "Năm mươi triệu đồng" */
export function moneyWords(n) {
  if (n === null || n === undefined || n === '' || !Number.isFinite(Number(n))) return '';
  let x = Math.round(Number(n));
  if (x === 0) return 'Không đồng';
  const neg = x < 0; x = Math.abs(x);
  const g = []; while (x > 0) { g.push(x % 1000); x = Math.floor(x / 1000); }
  const parts = [];
  for (let i = g.length - 1; i >= 0; i--) if (g[i]) parts.push(`${readTriple(g[i], i < g.length - 1)}${UNIT[i] ? ` ${UNIT[i]}` : ''}`);
  const s = `${neg ? 'âm ' : ''}${parts.join(' ')}`.replace(/\s+/g, ' ').trim();
  return `${s.charAt(0).toUpperCase()}${s.slice(1)} đồng`;
}
export function parseViNumber(v) {
  if (typeof v === 'number') return v;
  let s = String(v ?? '').replace(/\s|đồng|đ/gi, '').trim();
  if (!s) return NaN;
  const dot = s.includes('.'); const comma = s.includes(',');
  if (dot && comma) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (comma) s = (s.match(/,/g).length > 1) ? s.replace(/,/g, '') : s.replace(',', '.');
  else if (dot && (s.match(/\./g).length > 1 || /^-?\d{1,3}\.\d{3}$/.test(s))) s = s.replace(/\./g, '');
  return Number(s);
}
const parseMoneyText = (v) => { if (typeof v === 'number') return Math.round(v); const s = String(v ?? '').replace(/[^\d-]/g, ''); return s ? Number(s) : null; };
const FN = { round: [1, 2], min: [1, 30], max: [1, 30], abs: [1, 1], sum: [1, 30], count: [1, 1], ceil: [1, 1], floor: [1, 1], if: [3, 3], avg: [1, 30] };
export function parseFormula(src) {
  const s = String(src || '');
  if (s.length > 500) throw new Error('Công thức tối đa 500 ký tự');
  const toks = []; let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    let m;
    if (/[0-9.]/.test(c)) { m = /^(\d+(\.\d+)?|\.\d+)/.exec(s.slice(i)); if (!m) throw new Error('Số không hợp lệ'); toks.push({ t: 'num', v: Number(m[0]) }); i += m[0].length; continue; }
    if (/[a-zA-Z_]/.test(c)) { m = /^[a-zA-Z_][a-zA-Z0-9_]*(\.[a-zA-Z_][a-zA-Z0-9_]*)?/.exec(s.slice(i)); toks.push({ t: 'id', v: m[0].toLowerCase() }); i += m[0].length; continue; }
    const two = s.slice(i, i + 2);
    if (['>=', '<=', '!=', '<>', '=='].includes(two)) { toks.push({ t: 'op', v: two === '<>' ? '!=' : two === '==' ? '=' : two }); i += 2; continue; }
    if ('+-*/%^()<>=,'.includes(c)) { toks.push({ t: '(),'.includes(c) ? c : 'op', v: c }); i++; continue; }
    throw new Error(`Ký tự không hợp lệ “${c}”`);
  }
  if (!toks.length) throw new Error('Công thức trống');
  let p = 0;
  const peek = () => toks[p]; const next = () => toks[p++];
  const isOp = (k, list) => k && k.t === 'op' && list.includes(k.v);
  const cmp = () => { let a = add(); const k = peek(); if (isOp(k, ['>', '>=', '<', '<=', '=', '!='])) { next(); a = { t: 'bin', op: k.v, a, b: add() }; } return a; };
  const add = () => { let a = mul(); for (let k = peek(); isOp(k, ['+', '-']); k = peek()) { next(); a = { t: 'bin', op: k.v, a, b: mul() }; } return a; };
  const mul = () => { let a = un(); for (let k = peek(); isOp(k, ['*', '/', '%']); k = peek()) { next(); a = { t: 'bin', op: k.v, a, b: un() }; } return a; };
  const un = () => { const k = peek(); if (isOp(k, ['-', '+'])) { next(); return { t: 'un', op: k.v, a: un() }; } const a = prim(); if (isOp(peek(), ['^'])) { next(); return { t: 'bin', op: '^', a, b: un() }; } return a; };
  const prim = () => {
    const k = next();
    if (!k) throw new Error('Công thức chưa hoàn chỉnh');
    if (k.t === 'num') return { t: 'num', v: k.v };
    if (k.t === '(') { const e = cmp(); if (!peek() || peek().t !== ')') throw new Error('Thiếu dấu đóng ngoặc'); next(); return e; }
    if (k.t === 'id') {
      if (peek() && peek().t === '(') {
        if (!FN[k.v]) throw new Error(`Hàm “${k.v.toUpperCase()}” không được hỗ trợ`);
        next(); const args = [];
        if (!(peek() && peek().t === ')')) { args.push(cmp()); while (peek() && peek().t === ',') { next(); args.push(cmp()); } }
        if (!peek() || peek().t !== ')') throw new Error('Thiếu dấu đóng ngoặc'); next();
        if (args.length < FN[k.v][0] || args.length > FN[k.v][1]) throw new Error(`Hàm ${k.v.toUpperCase()} sai số tham số`);
        return { t: 'fn', n: k.v, args };
      }
      const [key, col] = k.v.split('.'); return { t: 'ref', k: key, c: col || null };
    }
    throw new Error(`Không mong đợi “${k.v}”`);
  };
  const tree = cmp();
  if (p < toks.length) throw new Error(`Thừa “${toks[p].v}”`);
  return tree;
}
export function formulaRefs(t, out = []) { if (!t) return out; if (t.t === 'ref') out.push(t.c ? `${t.k}.${t.c}` : t.k); if (t.a) formulaRefs(t.a, out); if (t.b) formulaRefs(t.b, out); (t.args || []).forEach((x) => formulaRefs(x, out)); return out; }
function evalFormula(tree, lookup, rows) {
  const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? 0 : Number(v));
  const ev = (n) => {
    switch (n.t) {
      case 'num': return n.v;
      case 'ref': return num(lookup(n.k, n.c));
      case 'un': return n.op === '-' ? -ev(n.a) : ev(n.a);
      case 'bin': { const a = ev(n.a); const b = ev(n.b); return ({ '+': a + b, '-': a - b, '*': a * b, '/': b === 0 ? NaN : a / b, '%': b === 0 ? NaN : a % b, '^': a ** b, '>': +(a > b), '>=': +(a >= b), '<': +(a < b), '<=': +(a <= b), '=': +(a === b), '!=': +(a !== b) })[n.op]; }
      case 'fn': {
        if (n.n === 'if') return ev(n.args[0]) ? ev(n.args[1]) : ev(n.args[2]);
        if (n.n === 'count') { const r = n.args[0].t === 'ref' ? rows(n.args[0].k) : null; return Array.isArray(r) ? r.length : 0; }
        const v = n.args.map(ev);
        if (n.n === 'round') { const m = 10 ** Math.max(0, Math.min(10, Math.round(v[1] || 0))); return Math.round(v[0] * m) / m; }
        return ({ min: () => Math.min(...v), max: () => Math.max(...v), abs: () => Math.abs(v[0]), sum: () => v.reduce((x, y) => x + y, 0), avg: () => v.reduce((x, y) => x + y, 0) / v.length, ceil: () => Math.ceil(v[0]), floor: () => Math.floor(v[0]) })[n.n]();
      }
      default: return NaN;
    }
  };
  const v = ev(tree);
  return Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : null;
}
const cellNum = (c, v) => (c.type === 'money' ? parseMoneyText(v) : parseViNumber(v));
export function tableTotals(f, rows) {
  const out = {};
  for (const c of f.columns || []) {
    if (!['number', 'money'].includes(c.type)) continue;
    out[c.key] = (Array.isArray(rows) ? rows : []).reduce((a, r) => { const n = cellNum(c, r && r[c.key]); return a + (Number.isFinite(n) && n !== null ? n : 0); }, 0);
    out[c.key] = Math.round(out[c.key] * 1e6) / 1e6;
  }
  return out;
}
/** Tính các trường công thức trên dữ liệu (để hiển thị ngay khi nhập; máy chủ tính lại khi lưu). */
export function computeFormulas(fields, data) {
  const list = (fields || []).filter((f) => f.type === 'formula');
  if (!list.length) return data;
  const by = new Map((fields || []).map((f) => [f.key, f]));
  const lookup = (k, c) => {
    const f = by.get(k);
    if (!f) return null;
    if (f.type === 'table') { const t = tableTotals(f, data[k]); return c ? t[c] : Object.values(t).reduce((a, b) => a + b, 0); }
    if (MONEYISH.includes(f.type)) return parseMoneyText(data[k]);
    return typeof data[k] === 'string' ? parseViNumber(data[k]) : data[k];
  };
  for (let pass = 0; pass < list.length; pass++) {
    let changed = false;
    for (const f of list) {
      let v = null;
      try { v = evalFormula(parseFormula(f.formula), lookup, (k) => (Array.isArray(data[k]) ? data[k] : null)); } catch { v = null; }
      if (v !== null && f.format === 'money') v = Math.round(v);
      if (data[f.key] !== v) { data[f.key] = v; changed = true; }
    }
    if (!changed) break;
  }
  return data;
}

// ---------------------------------------------------------------------------------------------------------------------
// HTML có định dạng: làm sạch phía trình duyệt (máy chủ đã làm sạch khi lưu — đây là lớp bảo vệ thứ hai khi hiển thị)
// ---------------------------------------------------------------------------------------------------------------------
const RT_ALLOWED = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SUB', 'SUP', 'UL', 'OL', 'LI', 'H2', 'H3', 'H4', 'BLOCKQUOTE', 'A', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'DIV', 'SPAN', 'HR', 'PRE', 'CODE']);
const RT_DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'TEMPLATE', 'NOSCRIPT', 'TEXTAREA', 'SELECT', 'TITLE', 'HEAD', 'LINK', 'META', 'BASE']);
export function sanitizeHtml(src) {
  const doc = new DOMParser().parseFromString(`<!DOCTYPE html><body>${String(src || '')}</body>`, 'text/html');
  const box = document.createElement('div');
  const walk = (node, out) => {
    for (const n of [...node.childNodes]) {
      if (n.nodeType === 3) { out.appendChild(document.createTextNode(n.nodeValue)); continue; }
      if (n.nodeType !== 1 || RT_DROP.has(n.tagName)) continue;
      if (!RT_ALLOWED.has(n.tagName)) { walk(n, out); continue; }
      const e = document.createElement(n.tagName.toLowerCase());
      if (n.tagName === 'A') {
        const h = String(n.getAttribute('href') || '').trim();
        if (/^(https?:|mailto:)/i.test(h) || /^#[\w-]*$/.test(h) || /^\/(?!\/)/.test(h)) { e.setAttribute('href', h); e.setAttribute('rel', 'noopener noreferrer'); e.setAttribute('target', '_blank'); }
      }
      if (n.tagName === 'TD' || n.tagName === 'TH') for (const a of ['colspan', 'rowspan']) { const v = n.getAttribute(a); if (v && /^\d{1,2}$/.test(v)) e.setAttribute(a, v); }
      walk(n, e); out.appendChild(e);
    }
  };
  walk(doc.body, box);
  return box.innerHTML;
}
const htmlText = (s) => { const d = document.createElement('div'); d.innerHTML = sanitizeHtml(s); return d.textContent.trim(); };

// ---------------------------------------------------------------------------------------------------------------------
// Hiển thị giá trị
// ---------------------------------------------------------------------------------------------------------------------
const cellText = (c, v) => {
  if (v === null || v === undefined || v === '') return '';
  if (c.type === 'money') { const n = parseMoneyText(v); return n === null ? String(v) : fmtNum(n); }
  if (c.type === 'number') { const n = parseViNumber(v); return Number.isFinite(n) ? fmtNum(n, 4) : String(v); }
  if (c.type === 'date') return fmtDate(v);
  return String(v);
};
/** Bảng chỉ đọc (kèm dòng tổng). */
export function tableView(f, rows) {
  rows = Array.isArray(rows) ? rows : [];
  if (!rows.length) return html`<span class="muted">—</span>`;
  const tot = tableTotals(f, rows);
  const hasTot = (f.columns || []).some((c) => c.total);
  return html`<div class="table-wrap xf-view"><table class="table"><thead><tr><th class="num">TT</th>${(f.columns || []).map((c) => html`<th class="${['number', 'money'].includes(c.type) ? 'num' : ''}">${c.label}</th>`)}</tr></thead>
    <tbody>${rows.map((r, i) => html`<tr><td class="num">${i + 1}</td>${(f.columns || []).map((c) => html`<td class="${['number', 'money'].includes(c.type) ? 'num' : ''}">${cellText(c, r[c.key])}</td>`)}</tr>`)}</tbody>
    ${hasTot ? html`<tfoot><tr><td class="bold">Tổng</td>${(f.columns || []).map((c) => html`<td class="num bold">${c.total ? cellText(c, tot[c.key]) : ''}</td>`)}</tr></tfoot>` : ''}</table></div>`;
}
const fileLinks = (ids, fm) => {
  const list = (Array.isArray(ids) ? ids : []).map((id) => (fm || {})[id]).filter(Boolean);
  return list.length ? html`<div class="files-list">${list.map((x) => html`<div class="file-row">${icon('paperclip', 'sm')}<a class="name" href="/api/files/${x.id}">${x.original_name}</a></div>`)}</div>` : html`<span class="muted">— (tệp đã bị xóa)</span>`;
};
/** Hiển thị giá trị một trường dữ liệu. ctx: { filesMeta } */
export function fmtValue(f, v, ctx = {}) {
  if (f.type === 'checkbox') return v ? html`${icon('check', 'sm')} Có` : 'Không';
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return html`<span class="muted">—</span>`;
  switch (f.type) {
    case 'money': case 'currency': return html`<b>${fmtMoney(v)}</b><div class="small muted">${moneyWords(v)}</div>`;
    case 'formula': return f.format === 'money' ? html`<b>${fmtMoney(v)}</b><div class="small muted">${moneyWords(v)}</div>` : html`<b>${fmtNum(v, f.decimals ?? 4)}</b>`;
    case 'number': case 'int': case 'float': return fmtNum(v, 4);
    case 'date': return fmtDate(v);
    case 'datetime': return fmtDateTime(v);
    case 'user': return userCell(v);
    case 'users': return html`${(Array.isArray(v) ? v : [v]).map((id) => html`<div>${userCell(id)}</div>`)}`;
    case 'textarea': return html`<div class="pre">${textToHtml(String(v))}</div>`;
    case 'richtext': return html`<div class="xf-rich">${raw(sanitizeHtml(v))}</div>`;
    case 'table': return tableView(f, v);
    case 'table_ref': return v && typeof v === 'object' ? (v.label || `#${v.id}`) : String(v);
    case 'files': case 'file': return fileLinks(v, ctx.filesMeta);
    case 'select_multi': return html`${(Array.isArray(v) ? v : [v]).map((x) => html`<span class="badge gray" style="margin:0 4px 4px 0">${x}</span>`)}`;
    default: return String(v);
  }
}
/** Lưới hiển thị dữ liệu theo biểu mẫu (trường tiêu đề nhóm thành dòng tiêu đề; trường bảo mật bị ẩn hiển thị “Bảo mật”). */
export function dataGrid(fields, data, ctx = {}) {
  if (!fields || !fields.length) return html`<div class="muted small">Biểu mẫu không có trường dữ liệu</div>`;
  const hidden = new Set(ctx.hidden || []);
  return html`<div class="detail-grid">${fields.map((f) => (f.type === 'title' ? html`<div class="section-title" style="grid-column:1/-1">${f.label}</div>`
    : html`<div class="k">${f.label}${f.approver_step ? html` <span class="badge violet" title="Người duyệt điền">người duyệt</span>` : ''}</div>
      <div class="${f.type === 'table' ? 'xf-cell-wide' : ''}">${hidden.has(f.key) ? html`<span class="muted">${icon('lock', 'sm')} Bảo mật — bạn không được xem</span>` : fmtValue(f, (data || {})[f.key], ctx)}</div>`))}</div>`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Biểu mẫu: chuyển định nghĩa trường → trường renderFields; ô nhập riêng cho bảng / văn bản định dạng / bảng dữ liệu / công thức
// ---------------------------------------------------------------------------------------------------------------------
const xHost = (f, inner = '') => html`<div class="field full xf-field" data-xfield="${f.key}"><label class="lbl">${f.label} ${f.required ? html`<span class="req">*</span>` : ''}</label>
  <div data-xf="${f.key}">${inner}</div>${f.help ? html`<div class="help">${f.help}</div>` : ''}<div class="err" data-xerr="${f.key}"></div></div>`;
/** Chuyển định nghĩa trường động → trường của renderFields/formModal. ctx: { filesMeta, data } */
export function toFormFields(fields, ctx = {}) {
  return (fields || []).map((f) => {
    const base = { name: PREFIX + f.key, label: f.label, required: !!f.required, help: f.help || '' };
    if (XTYPES.includes(f.type)) return { name: `${PREFIX}${f.key}__x`, type: 'html', html: xHost(f) };
    switch (f.type) {
      case 'title': return { type: 'section', label: f.label };
      case 'textarea': return { ...base, type: 'textarea', rows: 3 };
      case 'number': return { ...base, type: 'number', step: 'any' };
      case 'int': return { ...base, type: 'number', step: 1 };
      case 'float': return { ...base, type: 'number', step: 'any' };
      case 'money': case 'currency': return { ...base, type: 'text', placeholder: 'VD: 50.000.000', help: f.help || 'Đơn vị: đồng', money: true };
      case 'date': return { ...base, type: 'date' };
      case 'datetime': return { ...base, type: 'datetime' };
      case 'select': return { ...base, type: 'select', options: (f.options || []).map((o) => ({ value: o, label: o })) };
      case 'select_multi': return { ...base, type: 'checks', options: (f.options || []).map((o) => ({ value: o, label: o })) };
      case 'checkbox': return { ...base, type: 'checkbox', checkLabel: f.help || 'Có', help: '' };
      case 'user': return { ...base, type: 'user' };
      case 'users': return { ...base, type: 'users' };
      case 'files': case 'file': return { ...base, type: 'files', initial: ((ctx.data || {})[f.key] || []).map((id) => (ctx.filesMeta || {})[id]).filter(Boolean) };
      default: return { ...base, type: 'text' };
    }
  });
}
/** Giá trị ban đầu cho biểu mẫu từ dữ liệu đã lưu. */
export function toFormValues(fields, data) {
  const out = {};
  for (const f of fields || []) {
    if (XTYPES.includes(f.type) || ['title', 'files', 'file'].includes(f.type)) continue;
    const v = (data || {})[f.key];
    out[PREFIX + f.key] = MONEYISH.includes(f.type) && v !== null && v !== undefined && v !== '' ? fmtNum(v) : v;
  }
  return out;
}
/** Lấy dữ liệu biểu mẫu từ giá trị form (+ ô nhập riêng gắn vào container). */
export function collectData(vals, fields, container = null) {
  const out = {};
  const xw = container && container._xw;
  for (const f of fields || []) {
    if (['title', 'formula'].includes(f.type)) continue;
    if (XTYPES.includes(f.type)) { if (xw && xw.has(f.key)) out[f.key] = xw.value(f.key); continue; }
    if (!Object.prototype.hasOwnProperty.call(vals, PREFIX + f.key)) continue;
    let v = vals[PREFIX + f.key];
    if (MONEYISH.includes(f.type)) { const s = String(v ?? '').replace(/[^\d]/g, ''); v = s ? Number(s) : null; }
    else if (['int', 'float'].includes(f.type)) v = v === null || v === undefined || v === '' ? null : Number(v);
    else if (f.type === 'select') v = v || null;
    out[f.key] = v;
  }
  return out;
}
/** Định dạng ô số tiền khi rời ô (50000000 → 50.000.000) và hiện số tiền bằng chữ ngay dưới ô. */
export function bindMoneyInputs(container, fields) {
  for (const f of fields || []) {
    if (!MONEYISH.includes(f.type)) continue;
    const inp = $(`[name="${PREFIX}${f.key}"]`, container);
    if (!inp || inp.dataset.money) continue;
    inp.dataset.money = '1';
    inp.setAttribute('inputmode', 'numeric');
    const words = document.createElement('div');
    words.className = 'small muted xf-words';
    inp.insertAdjacentElement('afterend', words);
    const upd = () => { const s = inp.value.replace(/[^\d]/g, ''); words.textContent = s ? moneyWords(Number(s)) : ''; };
    inp.addEventListener('input', upd);
    inp.addEventListener('blur', () => { const s = inp.value.replace(/[^\d]/g, ''); inp.value = s ? fmtNum(Number(s)) : ''; upd(); });
    upd();
  }
}

/** Ô nhập bảng: thêm / xóa dòng, dòng tổng, nhập từ Excel (.xlsx) hoặc CSV. */
function tableWidget(host, f, initial, { apiBase, onChange }) {
  const cols = f.columns || [];
  let rows = (Array.isArray(initial) ? initial : []).map((r) => {
    const o = {}; for (const c of cols) o[c.key] = c.type === 'money' && r[c.key] !== null && r[c.key] !== undefined && r[c.key] !== '' ? fmtNum(parseMoneyText(r[c.key])) : (r[c.key] ?? '');
    return o;
  });
  const max = Number(f.max_rows) || 200;
  const input = (c, v, i) => {
    if (c.type === 'select') return html`<select data-xc="${c.key}" data-ri="${i}"><option value=""></option>${(c.options || []).map((o) => html`<option ${String(v) === o ? raw('selected') : ''}>${o}</option>`)}</select>`;
    if (c.type === 'date') return html`<input type="date" data-xc="${c.key}" data-ri="${i}" value="${v || ''}">`;
    return html`<input type="text" data-xc="${c.key}" data-ri="${i}" value="${v ?? ''}" ${['number', 'money'].includes(c.type) ? raw('inputmode="decimal" class="num"') : ''}>`;
  };
  const totals = () => {
    const t = tableTotals(f, rows);
    for (const c of cols) { const td = $(`[data-tot="${c.key}"]`, host); if (td) td.textContent = c.total ? cellText(c, t[c.key]) : ''; }
  };
  function render() {
    host.innerHTML = String(html`<div class="xf-table"><div class="table-wrap"><table class="table xf-grid"><thead><tr><th class="num">TT</th>
      ${cols.map((c) => html`<th>${c.label}${c.required ? html` <span class="req">*</span>` : ''}</th>`)}<th></th></tr></thead>
      <tbody>${rows.length ? rows.map((r, i) => html`<tr><td class="num">${i + 1}</td>${cols.map((c) => html`<td>${input(c, r[c.key], i)}</td>`)}
        <td><button type="button" class="btn xs ghost" data-xt-del="${i}" title="Xóa dòng">${icon('trash', 'sm')}</button></td></tr>`)
    : html`<tr><td colspan="${cols.length + 2}" class="muted small">Chưa có dòng nào</td></tr>`}</tbody>
      ${cols.some((c) => c.total) ? html`<tfoot><tr><td class="bold">Tổng</td>${cols.map((c) => html`<td class="num bold" data-tot="${c.key}"></td>`)}<td></td></tr></tfoot>` : ''}</table></div>
      <div class="row wrap" style="margin-top:6px"><button type="button" class="btn xs" data-xt-add>${icon('plus', 'sm')} Thêm dòng</button>
        <label class="btn xs ghost">${icon('upload', 'sm')} Nhập từ Excel/CSV<input type="file" accept=".xlsx,.csv" hidden data-xt-file></label>
        <span class="small muted">Tệp có dòng tiêu đề trùng tên cột; tối đa ${max} dòng</span></div></div>`);
    totals();
  }
  host.addEventListener('input', (e) => {
    const t = e.target; if (!t.dataset.xc) return;
    rows[Number(t.dataset.ri)][t.dataset.xc] = t.value; totals(); if (onChange) onChange();
  });
  host.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.xc) {
      const c = cols.find((x) => x.key === t.dataset.xc);
      if (c && c.type === 'money') { const n = parseMoneyText(t.value); t.value = n === null ? '' : fmtNum(n); }
      rows[Number(t.dataset.ri)][t.dataset.xc] = t.value; totals(); if (onChange) onChange();
    }
  });
  on(host, 'click', '[data-xt-add]', () => {
    if (rows.length >= max) { toast(`Tối đa ${max} dòng`, 'warning'); return; }
    rows.push(Object.fromEntries(cols.map((c) => [c.key, '']))); render(); if (onChange) onChange();
    const ins = $$('tbody tr:last-child input, tbody tr:last-child select', host); if (ins[0]) ins[0].focus();
  });
  on(host, 'click', '[data-xt-del]', (e, b) => { rows.splice(Number(b.dataset.xtDel), 1); render(); if (onChange) onChange(); });
  on(host, 'change', '[data-xt-file]', async (e, inp) => {
    const file = inp.files[0]; inp.value = '';
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) { toast('Tệp quá lớn (tối đa 3 MB)', 'warning'); return; }
    const b64 = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.onerror = rej; fr.readAsDataURL(file); });
    try {
      const r = await api.post(`${apiBase}/table-parse`, { name: file.name, data: b64, columns: cols });
      if (!r.rows.length) { toast('Tệp không có dòng dữ liệu phù hợp', 'warning'); return; }
      const append = rows.length && await confirmDialog(`Đọc được ${r.rows.length} dòng. Thêm vào cuối bảng (Đồng ý) hay thay toàn bộ dữ liệu bảng (Hủy để thay)?`, { okText: 'Thêm vào cuối', cancelText: 'Thay toàn bộ' });
      const mapped = r.rows.map((x) => Object.fromEntries(cols.map((c) => [c.key, c.type === 'money' && x[c.key] !== null ? fmtNum(x[c.key]) : (x[c.key] ?? '')])));
      rows = (append ? rows.concat(mapped) : mapped).slice(0, max);
      render(); if (onChange) onChange();
      toast(`Đã nhập ${mapped.length} dòng${r.warnings.length ? `. ${r.warnings.join(' ')}` : ''}`, r.warnings.length ? 'warning' : 'success', 6000);
    } catch (err) { toastError(err); }
  });
  render();
  return {
    value: () => rows.filter((r) => cols.some((c) => String(r[c.key] ?? '').trim() !== '')).map((r) => Object.fromEntries(cols.map((c) => [c.key, r[c.key] === '' ? null : r[c.key]]))),
    validate: () => {
      const v = rows.filter((r) => cols.some((c) => String(r[c.key] ?? '').trim() !== ''));
      if (f.required && !v.length) return 'Cần nhập ít nhất 1 dòng';
      for (let i = 0; i < v.length; i++) for (const c of cols) if (c.required && String(v[i][c.key] ?? '').trim() === '') return `Dòng ${i + 1}: cần nhập “${c.label}”`;
      return '';
    },
  };
}
/** Trình soạn thảo có định dạng (đậm, nghiêng, gạch chân, danh sách) — nội dung được làm sạch trước khi gửi. */
function richWidget(host, f, initial, { onChange }) {
  host.innerHTML = String(html`<div class="xf-rte"><div class="xf-rte-bar" role="toolbar" aria-label="Định dạng">
    <button type="button" class="btn xs ghost" data-cmd="bold" title="Chữ đậm"><b>Đ</b></button>
    <button type="button" class="btn xs ghost" data-cmd="italic" title="Chữ nghiêng"><i>N</i></button>
    <button type="button" class="btn xs ghost" data-cmd="underline" title="Gạch chân"><u>G</u></button>
    <button type="button" class="btn xs ghost" data-cmd="insertUnorderedList" title="Danh sách gạch đầu dòng">${icon('list', 'sm')}</button>
    <button type="button" class="btn xs ghost" data-cmd="insertOrderedList" title="Danh sách đánh số">1.</button>
    <button type="button" class="btn xs ghost" data-cmd="removeFormat" title="Bỏ định dạng">${icon('x', 'sm')}</button></div>
    <div class="xf-rte-body" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${f.label}">${raw(sanitizeHtml(initial || ''))}</div></div>`);
  const body = $('.xf-rte-body', host);
  host.addEventListener('mousedown', (e) => { if (e.target.closest('[data-cmd]')) e.preventDefault(); });
  on(host, 'click', '[data-cmd]', (e, b) => { body.focus(); document.execCommand(b.dataset.cmd, false, null); if (onChange) onChange(); });
  body.addEventListener('paste', (e) => {
    // Dán: giữ chữ thuần để tránh mang định dạng / mã lạ từ nơi khác
    e.preventDefault();
    const t = (e.clipboardData || window.clipboardData).getData('text/plain');
    document.execCommand('insertText', false, t);
  });
  body.addEventListener('input', () => { if (onChange) onChange(); });
  return {
    value: () => { const s = sanitizeHtml(body.innerHTML); return htmlText(s) ? s : null; },
    validate: () => (f.required && !htmlText(body.innerHTML) ? 'Vui lòng nhập nội dung' : ''),
  };
}
/** Chọn giá trị từ bảng dữ liệu (module Bảng dữ liệu). */
function tableRefWidget(host, f, initial, { apiBase, hasTables, onChange }) {
  let sel = initial && typeof initial === 'object' ? initial : null;
  if (!hasTables) {
    host.innerHTML = String(html`<div class="small muted">${sel ? html`<b>${sel.label}</b> — ` : ''}Chưa có module Bảng dữ liệu, chưa chọn được giá trị.</div>`);
    return { value: () => sel, validate: () => (f.required && !sel ? 'Chưa chọn được giá trị (chưa có module Bảng dữ liệu)' : '') };
  }
  host.innerHTML = String(html`<div class="picker"><div class="picker-box"><span data-chip></span><input type="text" placeholder="Tìm trong bảng ${f.table_name || ''}…" data-q></div></div>`);
  const chip = $('[data-chip]', host); const q = $('[data-q]', host); const box = $('.picker', host);
  let dd = null;
  const renderChip = () => { chip.innerHTML = String(sel ? html`<span class="chip">${sel.label}<span class="x" data-x-clear>×</span></span>` : ''); q.placeholder = sel ? '' : `Tìm trong bảng ${f.table_name || ''}…`; };
  const close = () => { if (dd) { dd.remove(); dd = null; } };
  const search = debounce(async () => {
    let list = [];
    try { list = await api.get(`${apiBase}/table-options`, { table_id: f.table_id, q: q.value.trim() }); } catch (e) { list = []; }
    close();
    dd = document.createElement('div'); dd.className = 'dropdown';
    dd.innerHTML = String(list.length ? html`${list.map((x) => html`<div class="dd-item" data-pick="${x.id}" data-label="${x.label}">${x.label}</div>`)}` : html`<div class="muted small" style="padding:8px">Không tìm thấy</div>`);
    box.appendChild(dd);
  }, 250);
  q.addEventListener('focus', search); q.addEventListener('input', search); q.addEventListener('blur', () => setTimeout(close, 150));
  on(host, 'mousedown', '[data-pick]', (e, t) => { e.preventDefault(); sel = { id: t.dataset.pick, label: t.dataset.label }; q.value = ''; close(); renderChip(); if (onChange) onChange(); });
  on(host, 'click', '[data-x-clear]', () => { sel = null; renderChip(); if (onChange) onChange(); });
  renderChip();
  return { value: () => sel, validate: () => (f.required && !sel ? 'Vui lòng chọn giá trị' : '') };
}
/**
 * Gắn ô nhập riêng (bảng, văn bản định dạng, bảng dữ liệu) và ô hiển thị công thức vào container đã dựng bằng renderFields.
 * opts: { apiBase: '/requests' | '/workflow', hasTables, data } — lưu sổ đăng ký vào container._xw.
 */
export function mountExtraFields(container, fields, opts = {}) {
  const data = opts.data || {};
  const widgets = new Map();
  const formulas = (fields || []).filter((f) => f.type === 'formula');
  const allFields = opts.allFields || fields;
  const refresh = () => {
    if (!formulas.length) return;
    const cur = { ...data };
    for (const f of allFields || []) {
      if (widgets.has(f.key)) { cur[f.key] = widgets.get(f.key).value(); continue; }
      const inp = $(`[name="${PREFIX}${f.key}"]`, container);
      if (inp && NUMERIC.includes(f.type)) cur[f.key] = MONEYISH.includes(f.type) ? parseMoneyText(inp.value) : parseViNumber(inp.value);
    }
    computeFormulas(allFields, cur);
    for (const f of formulas) {
      const box = $(`[data-xf="${f.key}"]`, container);
      if (box) box.innerHTML = String(cur[f.key] === null || cur[f.key] === undefined ? html`<span class="muted">— (tự tính khi nhập đủ số liệu)</span>` : fmtValue(f, cur[f.key]));
    }
  };
  for (const f of fields || []) {
    const host = $(`[data-xf="${f.key}"]`, container);
    if (!host) continue;
    const o = { apiBase: opts.apiBase || '/requests', hasTables: !!opts.hasTables, onChange: refresh };
    if (f.type === 'table') widgets.set(f.key, tableWidget(host, f, data[f.key], o));
    else if (f.type === 'richtext') widgets.set(f.key, richWidget(host, f, data[f.key], o));
    else if (f.type === 'table_ref') widgets.set(f.key, tableRefWidget(host, f, data[f.key], o));
  }
  bindMoneyInputs(container, fields);
  container.addEventListener('input', refresh);
  container.addEventListener('change', refresh);
  refresh();
  const reg = {
    has: (k) => widgets.has(k), value: (k) => widgets.get(k).value(), refresh,
    /** Kiểm tra trường bắt buộc của ô nhập riêng; trả về true nếu hợp lệ. */
    validate: () => {
      let okAll = true;
      for (const [k, w] of widgets) {
        const err = w.validate();
        const box = $(`[data-xfield="${k}"]`, container); const e = $(`[data-xerr="${k}"]`, container);
        if (box) box.classList.toggle('invalid', !!err);
        if (e) e.textContent = err || '';
        if (err) okAll = false;
      }
      return okAll;
    },
  };
  container._xw = reg;
  return reg;
}

/**
 * Trình soạn điều kiện kết hợp AND/OR theo nhóm. kinds: 'field' | 'expr' | 'dept' | 'tag'.
 * Giá trị: { match: 'all'|'any', groups: [{ match, items: [{ kind, field, op, value, expr, ids }] }] } hoặc null.
 */
export function condTreeEditor(host, value, { getFields = () => [], kinds = ['field', 'expr'], onChange } = {}) {
  const st = { match: value && value.match === 'any' ? 'any' : 'all', groups: ((value && value.groups) || []).map((g) => ({ match: g.match === 'any' ? 'any' : 'all', items: (g.items || []).map((it) => ({ ...it, kind: it.kind || 'field' })) })) };
  const KIND = { field: 'Theo trường', expr: 'Theo công thức', dept: 'Phòng/tổ người lập', tag: 'Theo nhãn phiếu' };
  const OPX = { '>': 'lớn hơn', '>=': 'từ', '<': 'nhỏ hơn', '<=': 'không quá', '=': 'bằng', '!=': 'khác', contains: 'có chứa' };
  const condFields = () => getFields().filter((f) => f.key && f.label && !['title', 'file', 'files', 'table', 'users', 'richtext'].includes(f.type));
  const fire = () => { if (onChange) onChange(); };
  const itemRow = (it, gi, ii) => {
    const f = it.kind === 'field' ? condFields().find((x) => x.key === it.field) : null;
    const num = f && NUMERIC.includes(f.type);
    const ops = it.kind === 'dept' ? { in: 'thuộc', not_in: 'không thuộc' } : it.kind === 'tag' ? { has: 'có nhãn', not_has: 'không có nhãn' }
      : it.kind === 'expr' || num ? Object.fromEntries(Object.entries(OPX).filter(([k]) => k !== 'contains'))
        : f && ['checkbox', 'select'].includes(f.type) ? { '=': 'bằng', '!=': 'khác' } : { '=': 'bằng', '!=': 'khác', contains: 'có chứa' };
    let val = '';
    if (it.kind === 'dept') val = html`<select data-cx="ids" style="width:auto"><option value="">— Chọn phòng/tổ —</option>${store.depts.map((d) => html`<option value="${d.id}" ${(it.ids || []).map(Number).includes(d.id) ? raw('selected') : ''}>${d.name}</option>`)}</select>`;
    else if (f && f.type === 'select') val = html`<select data-cx="value" style="width:auto"><option value="">— Chọn —</option>${(f.options || []).map((o) => html`<option ${String(it.value) === o ? raw('selected') : ''}>${o}</option>`)}</select>`;
    else if (f && f.type === 'checkbox') val = html`<select data-cx="value" style="width:auto"><option value="1" ${it.value === true || it.value === '1' ? raw('selected') : ''}>Có</option><option value="0" ${it.value === false || it.value === '0' ? raw('selected') : ''}>Không</option></select>`;
    else val = html`<input data-cx="value" value="${it.value ?? ''}" placeholder="${num || it.kind === 'expr' ? 'Số, VD: 50.000.000' : 'Giá trị'}" style="width:150px">`;
    return html`<div class="row wrap xf-cond-item" data-gi="${gi}" data-ii="${ii}">
      <select data-cx="kind" style="width:auto">${kinds.map((k) => html`<option value="${k}" ${it.kind === k ? raw('selected') : ''}>${KIND[k]}</option>`)}</select>
      ${it.kind === 'field' ? html`<select data-cx="field" style="width:auto"><option value="">— Chọn trường —</option>${condFields().map((x) => html`<option value="${x.key}" ${x.key === it.field ? raw('selected') : ''}>${x.label}</option>`)}</select>` : ''}
      ${it.kind === 'expr' ? html`<input data-cx="expr" value="${it.expr || ''}" placeholder="VD: so_tien / 1000 hoặc sum(bang.thanh_tien)" style="min-width:200px;flex:1">` : ''}
      <select data-cx="op" style="width:auto">${Object.entries(ops).map(([k, l]) => html`<option value="${k}" ${it.op === k ? raw('selected') : ''}>${l}</option>`)}</select>
      ${val}<button type="button" class="btn xs ghost" data-cx-del title="Bỏ điều kiện">${icon('x', 'sm')}</button></div>`;
  };
  function render() {
    host.innerHTML = String(html`<div class="xf-cond">${st.groups.length > 1 ? html`<div class="row small"><span class="muted">Áp dụng khi</span>
      <select data-cg="match" style="width:auto"><option value="all" ${st.match === 'all' ? raw('selected') : ''}>tất cả các nhóm đều thỏa (VÀ)</option><option value="any" ${st.match === 'any' ? raw('selected') : ''}>một trong các nhóm thỏa (HOẶC)</option></select></div>` : ''}
      ${st.groups.map((g, gi) => html`<div class="xf-cond-group" data-gi="${gi}"><div class="row small"><b>Nhóm ${gi + 1}</b>
        ${g.items.length > 1 ? html`<select data-cgm="${gi}" style="width:auto"><option value="all" ${g.match === 'all' ? raw('selected') : ''}>thỏa tất cả điều kiện (VÀ)</option><option value="any" ${g.match === 'any' ? raw('selected') : ''}>thỏa một điều kiện (HOẶC)</option></select>` : ''}
        <button type="button" class="btn xs ghost ml-auto" data-cg-del="${gi}">${icon('trash', 'sm')} Bỏ nhóm</button></div>
        ${g.items.map((it, ii) => itemRow(it, gi, ii))}
        <button type="button" class="btn xs ghost" data-ci-add="${gi}">${icon('plus', 'sm')} Thêm điều kiện</button></div>`)}
      <button type="button" class="btn xs" data-cg-add>${icon('plus', 'sm')} ${st.groups.length ? 'Thêm nhóm điều kiện' : 'Thêm điều kiện'}</button></div>`);
  }
  const itemOf = (t) => { const r = t.closest('[data-ii]'); return r ? st.groups[Number(r.dataset.gi)].items[Number(r.dataset.ii)] : null; };
  host.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.cg === 'match') { st.match = t.value; fire(); return; }
    if (t.dataset.cgm !== undefined) { st.groups[Number(t.dataset.cgm)].match = t.value; fire(); return; }
    const it = itemOf(t); if (!it) return;
    const k = t.dataset.cx;
    if (k === 'kind') { Object.assign(it, { kind: t.value, field: '', expr: '', value: '', ids: [], op: t.value === 'dept' ? 'in' : t.value === 'tag' ? 'has' : t.value === 'expr' ? '>' : '=' }); render(); }
    else if (k === 'field') { const f = condFields().find((x) => x.key === t.value); Object.assign(it, { field: t.value, op: f && NUMERIC.includes(f.type) ? '>' : '=', value: f && f.type === 'checkbox' ? '1' : '' }); render(); }
    else if (k === 'ids') it.ids = t.value ? [Number(t.value)] : [];
    else if (k) it[k] = t.value;
    fire();
  });
  host.addEventListener('input', (e) => { const it = itemOf(e.target); const k = e.target.dataset.cx; if (it && (k === 'value' || k === 'expr')) { it[k] = e.target.value; fire(); } });
  on(host, 'click', '[data-cg-add]', () => { st.groups.push({ match: 'all', items: [{ kind: kinds[0], op: kinds[0] === 'dept' ? 'in' : kinds[0] === 'tag' ? 'has' : '=', value: '' }] }); render(); fire(); });
  on(host, 'click', '[data-cg-del]', (e, b) => { st.groups.splice(Number(b.dataset.cgDel), 1); render(); fire(); });
  on(host, 'click', '[data-ci-add]', (e, b) => { st.groups[Number(b.dataset.ciAdd)].items.push({ kind: kinds[0], op: kinds[0] === 'dept' ? 'in' : kinds[0] === 'tag' ? 'has' : '=', value: '' }); render(); fire(); });
  on(host, 'click', '[data-cx-del]', (e, b) => { const r = b.closest('[data-ii]'); const g = st.groups[Number(r.dataset.gi)]; g.items.splice(Number(r.dataset.ii), 1); if (!g.items.length) st.groups.splice(Number(r.dataset.gi), 1); render(); fire(); });
  render();
  return {
    refresh: render,
    getValue: () => {
      const groups = st.groups.map((g) => ({ match: g.match, items: g.items.filter((it) => (it.kind === 'dept' ? (it.ids || []).length : it.kind === 'expr' ? it.expr : it.kind === 'tag' ? it.value : it.field)).map((it) => {
        if (it.kind === 'dept') return { kind: 'dept', op: it.op || 'in', ids: it.ids };
        if (it.kind === 'tag') return { kind: 'tag', op: it.op || 'has', value: it.value };
        if (it.kind === 'expr') return { kind: 'expr', expr: it.expr, op: it.op || '>', value: it.value };
        const f = condFields().find((x) => x.key === it.field);
        let v = it.value;
        if (f && f.type === 'checkbox') v = v === true || v === '1';
        return { kind: 'field', field: it.field, op: it.op || '=', value: v };
      }) })).filter((g) => g.items.length);
      return groups.length ? { match: st.match, groups } : null;
    },
  };
}

/**
 * Trình thiết kế biểu mẫu: thêm / xóa / sắp xếp trường, chọn kiểu, bắt buộc, lựa chọn, cột bảng, công thức, bảng dữ liệu nguồn,
 * trường dành cho người duyệt (getSteps → [{ key, name }]). Trả về { getFields(), validate(), refresh() }.
 */
export function fieldDesigner(host, initial = [], { onChange, meta = {}, getSteps = null } = {}) {
  const state = (initial || []).map((f) => ({ ...f, options: Array.isArray(f.options) ? f.options.join('\n') : (f.options || ''),
    columns: (f.columns || []).map((c) => ({ ...c, options: Array.isArray(c.options) ? c.options.join('\n') : (c.options || '') })), _manual: true }));
  const changed = debounce(() => { if (onChange) onChange(); }, 300);
  const uniqueKey = (base, idx) => { let k = base; let n = 2; while (state.some((f, j) => j !== idx && f.key === k)) k = `${base.slice(0, 36)}_${n++}`; return k; };
  const tables = meta.tables || [];
  const numKeys = () => state.filter((f) => NUMERIC.includes(f.type) || f.type === 'table').map((f) => (f.type === 'table' ? (f.columns || []).filter((c) => ['number', 'money'].includes(c.type)).map((c) => `${f.key}.${c.key}`) : [f.key])).flat();
  const colRow = (c, ci) => html`<div class="row wrap xf-col" data-ci="${ci}"><span class="badge gray">${ci + 1}</span>
    <input data-ck="label" value="${c.label || ''}" placeholder="Tên cột" style="flex:1;min-width:140px">
    <select data-ck="type" style="width:auto">${Object.entries(COL_TYPES).map(([k, l]) => html`<option value="${k}" ${c.type === k ? raw('selected') : ''}>${l}</option>`)}</select>
    <span class="small muted">mã</span><input data-ck="key" value="${c.key || ''}" style="width:110px" class="small">
    ${['number', 'money'].includes(c.type) ? html`<label class="check small"><input type="checkbox" data-ck="total" ${c.total !== false ? raw('checked') : ''}> Cộng tổng</label>` : ''}
    <label class="check small"><input type="checkbox" data-ck="required" ${c.required ? raw('checked') : ''}> Bắt buộc</label>
    <button type="button" class="btn xs ghost" data-col-del title="Xóa cột">${icon('x', 'sm')}</button>
    ${c.type === 'select' ? html`<textarea data-ck="options" rows="2" placeholder="Các lựa chọn, mỗi dòng một lựa chọn" style="flex-basis:100%">${c.options || ''}</textarea>` : ''}</div>`;
  const rowHtml = (f, i) => {
    let fErr = '';
    if (f.type === 'formula' && f.formula) { try { parseFormula(f.formula); } catch (e) { fErr = e.message; } }
    const steps = getSteps ? getSteps() : [];
    return html`<div class="card card-body mb xf-fd" data-fi="${i}">
    <div class="row wrap"><span class="badge gray">${i + 1}</span>
      <input data-k="label" value="${f.label || ''}" placeholder="${f.type === 'title' ? 'Tiêu đề nhóm, VD: THÔNG TIN MUA SẮM' : 'Tên trường, VD: Dự toán kinh phí'}" style="flex:2;min-width:200px">
      <select data-k="type" style="width:auto">${Object.entries(FIELD_TYPES).map(([k, l]) => html`<option value="${k}" ${f.type === k ? raw('selected') : ''}>${l}</option>`)}</select>
      ${!['title', 'formula'].includes(f.type) ? html`<label class="check"><input type="checkbox" data-k="required" ${f.required ? raw('checked') : ''}> Bắt buộc</label>` : ''}
      <div class="ml-auto row"><button type="button" class="btn xs ghost" data-fd-mv="-1" title="Lên">↑</button><button type="button" class="btn xs ghost" data-fd-mv="1" title="Xuống">↓</button>
        <button type="button" class="btn xs ghost" data-fd-del title="Xóa trường">${icon('trash', 'sm')}</button></div></div>
    <div class="row wrap" style="margin-top:6px"><span class="small muted">Mã trường</span><input data-k="key" value="${f.key || ''}" style="width:170px" class="small" title="Chữ thường không dấu, số, gạch dưới">
      ${f.type !== 'title' ? html`<input data-k="help" value="${f.help || ''}" placeholder="Hướng dẫn nhập (không bắt buộc)" style="flex:1;min-width:200px">` : ''}
      ${getSteps && !['title', 'formula'].includes(f.type) ? html`<span class="small muted">Người nhập</span><select data-k="approver_step" style="width:auto">
        <option value="">Người đề xuất</option>${steps.filter((s) => s.key).map((s) => html`<option value="${s.key}" ${f.approver_step === s.key ? raw('selected') : ''}>Người duyệt ở bước “${s.name || s.key}”</option>`)}</select>` : ''}</div>
    ${f.type === 'select' ? html`<div style="margin-top:6px"><textarea data-k="options" rows="3" placeholder="Các lựa chọn — mỗi dòng một lựa chọn">${f.options || ''}</textarea></div>` : ''}
    ${f.type === 'table' ? html`<div class="xf-cols"><div class="small muted mb">Các cột của bảng (cột số / số tiền có thể cộng tổng; công thức dùng tổng cột: <code>${f.key || 'ma_bang'}.ma_cot</code>):</div>
      ${(f.columns || []).map(colRow)}<button type="button" class="btn xs" data-col-add>${icon('plus', 'sm')} Thêm cột</button></div>` : ''}
    ${f.type === 'formula' ? html`<div class="row wrap" style="margin-top:6px"><span class="small muted">Công thức</span>
      <input data-k="formula" value="${f.formula || ''}" placeholder="VD: so_luong * don_gia + sum(bang.thanh_tien)" style="flex:1;min-width:240px" class="${fErr ? 'invalid' : ''}">
      <select data-k="format" style="width:auto"><option value="number" ${f.format !== 'money' ? raw('selected') : ''}>Kết quả là số</option><option value="money" ${f.format === 'money' ? raw('selected') : ''}>Kết quả là số tiền</option></select></div>
      <div class="small ${fErr ? 'text-danger' : 'muted'}">${fErr || html`Dùng mã trường số / số tiền: ${numKeys().filter((k) => k !== f.key).join(', ') || '(chưa có)'}; phép + - * / ( ), hàm ROUND, MIN, MAX, SUM, IF.`}</div>` : ''}
    ${f.type === 'table_ref' ? html`<div class="row wrap" style="margin-top:6px"><span class="small muted">Bảng dữ liệu nguồn</span>
      ${tables.length ? html`<select data-k="table_id" style="width:auto"><option value="">— Chọn bảng —</option>${tables.map((t) => html`<option value="${t.id}" ${String(f.table_id) === t.id ? raw('selected') : ''}>${t.name}</option>`)}</select>`
    : html`<input data-k="table_id" value="${f.table_id || ''}" placeholder="Mã bảng" style="width:140px"><span class="small muted">Chưa có module Bảng dữ liệu — nhập mã bảng để dùng sau.</span>`}</div>` : ''}</div>`;
  };
  function render() {
    host.innerHTML = String(html`${state.length ? state.map(rowHtml) : html`<div class="muted small mb">Chưa có trường dữ liệu nào. Bấm “Thêm trường” để thiết kế biểu mẫu.</div>`}
      <button type="button" class="btn sm" data-fd-add>${icon('plus', 'sm')} Thêm trường</button>`);
  }
  const idxOf = (t) => Number(t.closest('[data-fi]').dataset.fi);
  const colOf = (t) => { const f = state[idxOf(t)]; return f.columns[Number(t.closest('[data-ci]').dataset.ci)]; };
  host.addEventListener('input', (e) => {
    const t = e.target; if (!t.closest('[data-fi]')) return;
    if (t.dataset.ck) {
      const c = colOf(t);
      if (t.dataset.ck === 'label') { c.label = t.value; if (!c._manual) { c.key = slugKey(t.value).slice(0, 30); const kk = $('[data-ck=key]', t.closest('[data-ci]')); if (kk) kk.value = c.key; } }
      else if (t.dataset.ck === 'key') { c.key = t.value.trim().toLowerCase(); c._manual = true; } else if (t.dataset.ck === 'options') c.options = t.value;
      changed(); return;
    }
    const k = t.dataset.k; if (!k) return;
    const i = idxOf(t); const f = state[i];
    if (k === 'label') {
      f.label = t.value;
      if (!f._manual) { f.key = uniqueKey(slugKey(f.label), i); const kk = $('[data-k=key]', t.closest('[data-fi]')); if (kk) kk.value = f.key; }
    } else if (k === 'key') { f.key = t.value.trim().toLowerCase(); f._manual = true; } else f[k] = t.value;
    changed();
  });
  host.addEventListener('change', (e) => {
    const t = e.target; if (!t.closest('[data-fi]')) return;
    if (t.dataset.ck) {
      const c = colOf(t);
      if (t.dataset.ck === 'type') { c.type = t.value; render(); } else if (t.dataset.ck === 'total') c.total = t.checked; else if (t.dataset.ck === 'required') c.required = t.checked;
      changed(); return;
    }
    const k = t.dataset.k; if (!k) return;
    const f = state[idxOf(t)];
    if (k === 'type') { f.type = t.value; if (f.type === 'table' && !f.columns.length) f.columns = [{ key: 'noi_dung', label: 'Nội dung', type: 'text' }, { key: 'so_tien', label: 'Số tiền', type: 'money', total: true }]; render(); }
    else if (k === 'required') f.required = t.checked;
    else if (k === 'formula') render();
    else if (['format', 'table_id', 'approver_step'].includes(k)) f[k] = t.value;
    changed();
  });
  on(host, 'click', '[data-fd-add]', () => {
    state.push({ key: uniqueKey(`truong_${state.length + 1}`, -1), label: '', type: 'text', required: false, options: '', columns: [], _manual: false });
    render(); const ins = $$('[data-k=label]', host); if (ins.length) ins[ins.length - 1].focus(); changed();
  });
  on(host, 'click', '[data-fd-mv]', (e, b) => {
    const i = idxOf(b); const j = i + Number(b.dataset.fdMv);
    if (j < 0 || j >= state.length) return;
    [state[i], state[j]] = [state[j], state[i]]; render(); changed();
  });
  on(host, 'click', '[data-fd-del]', async (e, b) => { if (!(await confirmDialog('Xóa trường này khỏi biểu mẫu?', { danger: true, okText: 'Xóa' }))) return; state.splice(idxOf(b), 1); render(); changed(); });
  on(host, 'click', '[data-col-add]', (e, b) => { const f = state[idxOf(b)]; f.columns.push({ key: `cot_${f.columns.length + 1}`, label: '', type: 'text' }); render(); changed(); });
  on(host, 'click', '[data-col-del]', (e, b) => { const f = state[idxOf(b)]; f.columns.splice(Number(b.closest('[data-ci]').dataset.ci), 1); render(); changed(); });
  render();
  const getFields = () => state.map((f) => {
    const o = { key: f.key, label: String(f.label || '').trim(), type: f.type, required: !!f.required };
    if (f.help) o.help = String(f.help).trim();
    if (f.type === 'select') o.options = String(f.options || '').split('\n').map((s) => s.trim()).filter(Boolean);
    if (f.type === 'table') o.columns = (f.columns || []).map((c) => ({ key: c.key, label: String(c.label || '').trim(), type: c.type || 'text', required: !!c.required, total: c.total !== false,
      options: c.type === 'select' ? String(c.options || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : undefined }));
    if (f.type === 'formula') { o.formula = String(f.formula || '').trim(); o.format = f.format === 'money' ? 'money' : 'number'; }
    if (f.type === 'table_ref') { o.table_id = String(f.table_id || ''); const t = tables.find((x) => x.id === o.table_id); if (t) o.table_name = t.name; }
    if (f.approver_step && !['title', 'formula'].includes(f.type)) o.approver_step = f.approver_step;
    return o;
  });
  function validate() {
    const fs = getFields(); const keys = new Set();
    for (let i = 0; i < fs.length; i++) {
      const f = fs[i];
      if (!f.label) return `Trường thứ ${i + 1} chưa có tên`;
      if (!/^[a-z][a-z0-9_]{0,39}$/.test(f.key)) return `Mã trường của “${f.label}” không hợp lệ (chữ thường không dấu, số, gạch dưới; bắt đầu bằng chữ)`;
      if (keys.has(f.key)) return `Mã trường “${f.key}” bị trùng`;
      keys.add(f.key);
      if (f.type === 'select' && !f.options.length) return `Trường “${f.label}” cần ít nhất một lựa chọn`;
      if (f.type === 'table') {
        if (!f.columns.length) return `Bảng “${f.label}” cần ít nhất một cột`;
        if (f.columns.some((c) => !c.label)) return `Bảng “${f.label}”: có cột chưa đặt tên`;
        if (f.columns.some((c) => c.type === 'select' && !(c.options || []).length)) return `Bảng “${f.label}”: cột danh sách chọn cần ít nhất một lựa chọn`;
      }
      if (f.type === 'formula') { if (!f.formula) return `Trường “${f.label}” chưa có công thức`; try { parseFormula(f.formula); } catch (e) { return `Công thức của “${f.label}”: ${e.message}`; } }
      if (f.type === 'table_ref' && !f.table_id) return `Trường “${f.label}” cần chọn bảng dữ liệu nguồn`;
    }
    return null;
  }
  return { getFields, validate, refresh: render };
}

/** Xem trước biểu mẫu (không lưu). */
export function previewForm(title, fields, { apiBase = '/requests', hasTables = false } = {}) {
  const shown = (fields || []).filter((f) => !f.approver_step);
  let mounted = false;
  return formModal({
    title: `Xem trước: ${title || 'biểu mẫu'}`, size: 'lg', submitText: 'Đóng',
    intro: html`<div class="small muted">Đây là giao diện người dùng sẽ nhập khi lập. Dữ liệu nhập thử không được lưu.${shown.length < (fields || []).length ? ' Trường dành cho người duyệt không hiện ở đây.' : ''}</div>`,
    fields: toFormFields(shown).map((f) => ({ ...f, required: false })), onSubmit: () => true,
    onChange: (v, form) => { if (!mounted) { mounted = true; mountExtraFields(form.container, shown, { apiBase, hasTables }); } },
  });
}

// =====================================================================================================================
// Tiện ích chung của module
// =====================================================================================================================
let metaCache = null;
async function getMeta() { if (!metaCache) metaCache = await api.get('/requests/meta'); return metaCache; }
const reqLabel = (r) => r.code || 'Nháp';

/** Nhóm loại đề xuất theo danh mục (giữ thứ tự sắp xếp của loại). */
function categoriesOf(types) {
  const map = new Map();
  for (const t of types) { const c = t.group_name || 'Khác'; if (!map.has(c)) map.set(c, []); map.get(c).push(t); }
  return [...map.entries()].map(([name, list]) => ({ name, types: list }));
}

/** Luồng phê duyệt dự kiến (kết quả /requests/flow-preview). */
function flowSteps(plan) {
  if (!plan || !plan.length) return html`<div class="muted small">Không có bước duyệt</div>`;
  const fallback = plan.some((p) => p.note && !p.missing);
  return html`<div class="steps">${plan.map((p, i) => {
    const skipped = p.status === 'skipped';
    const many = (p.approvers || []).length > 1;
    const who = skipped ? p.skip_reason : p.missing ? p.note : (p.approver_names || []).join(p.mode === 'sequential' ? ' → ' : ', ');
    const extra = skipped ? [] : [many ? MODE_SHORT[p.mode] || '' : '', p.sla_hours ? `SLA ${fmtSla(p.sla_hours)}` : '', p.condition_text ? `điều kiện: ${p.condition_text}` : ''].filter(Boolean);
    return html`<div class="step ${p.missing ? 'rejected' : ''}" title="${p.skip_reason || p.note || p.condition_text || ''}">
      <span class="n">${i + 1}</span><div><div style="${skipped ? 'text-decoration:line-through;opacity:.7' : ''}">${p.name}</div>
      <div class="small ${p.missing ? 'text-danger' : 'muted'}">${who}${!p.missing && p.note ? ' *' : ''}</div>
      ${extra.length ? html`<div class="small muted">${extra.join(', ')}</div>` : ''}</div></div>`;
  })}</div>
    ${fallback ? html`<div class="small muted">* Không xác định được người duyệt theo cấu hình – chuyển Giám đốc.</div>` : ''}`;
}

/** Hộp thoại chọn loại đề xuất. */
async function chooseType() {
  // Chỉ các loại người dùng được sử dụng (giới hạn người / phòng / vai trò)
  const types = await api.get('/requests/types', { usable: '1' });
  if (!types.length) { toast('Chưa có loại đề xuất nào bạn được sử dụng', 'warning'); return null; }
  const cats = categoriesOf(types);
  return new Promise((resolve) => {
    let picked = null;
    const m = modal({
      title: 'Chọn loại đề xuất', size: 'lg', closeOnBackdrop: true,
      body: html`<input type="search" placeholder="Tìm loại đề xuất…" data-tq class="mb">
        <div data-tlist>${cats.map((c) => html`<div class="section-title mb" data-cat>${c.name}</div><div class="grid c2 mb">${c.types.map((t) => html`
          <a href="#" class="card card-body" data-type="${t.id}" data-name="${unaccent(`${t.name} ${t.description || ''} ${c.name}`)}" style="color:inherit;text-decoration:none">
            <div class="bold">${icon('send', 'sm')} ${t.name}</div><div class="small muted">${t.description || ''}</div>
            <div class="small muted mt0" style="margin-top:4px">${t.steps.map((s) => s.name).join(' › ')}</div>
            ${t.counter_enabled ? html`<div class="small muted">${icon('hash', 'sm')} Có bộ đếm số phiếu</div>` : ''}</a>`)}</div>`)}</div>`,
      footer: html`<button class="btn" data-close>Đóng</button>`,
      onClose: () => resolve(picked),
    });
    on(m.el, 'click', '[data-type]', (e, a) => { e.preventDefault(); picked = types.find((t) => t.id === Number(a.dataset.type)); m.close(); });
    const q = $('[data-tq]', m.el);
    q.focus();
    q.addEventListener('input', () => { const s = unaccent(q.value.trim()); $$('[data-type]', m.el).forEach((a) => { a.style.display = !s || a.dataset.name.includes(s) ? '' : 'none'; }); });
  });
}

/**
 * Biểu mẫu lập / sửa đề xuất: các trường động theo loại, chọn người duyệt cho các bước "người đề xuất tự chọn",
 * người theo dõi, tệp; xem trước luồng duyệt; Lưu nháp / Gửi duyệt.
 * Trả về { id, status } hoặc null nếu đóng.
 */
export async function openRequestForm({ type, request = null, copyFrom = null } = {}) {
  if (!type && request) {
    // Lấy cấu hình hiện hành của loại (luồng duyệt, bước tự chọn, tệp bắt buộc); loại đã ngừng → dùng thông tin trên đề xuất
    const cur = await api.get(`/requests/types/${request.type_id}`).catch(() => null);
    type = cur ? { ...cur, fields: request.fields }
      : { id: request.type_id, name: request.type_name, fields: request.fields, description: request.type_description, steps: [], attach_label: request.attach_label, attach_required: request.attach_required };
  }
  if (!type) { type = await chooseType(); if (!type) return null; }
  const meta = await getMeta();
  let src = request || copyFrom;
  // Bản sao: bỏ tệp (thuộc đề xuất gốc) và trường của người duyệt
  if (copyFrom && !request) {
    const d = { ...(copyFrom.data || {}) };
    for (const f of type.fields || []) if (f.approver_step || ['files', 'formula'].includes(f.type)) delete d[f.key];
    src = { ...copyFrom, data: d };
  }
  // Trường người đề xuất nhập (trường dành cho người duyệt điền khi duyệt)
  const inputFields = (type.fields || []).filter((f) => !f.approver_step);
  const requesterId = request ? request.requester_id : store.me.id;
  // Các bước người đề xuất tự chọn người duyệt
  const flex = (type.steps || []).map((s, i) => ({ ...s, _key: s.key || `idx${i + 1}`, _max: Number(s.max) || 1 })).filter((s) => s.approver_type === 'flexible');
  const choices = (src && src.approver_choices) || {};
  const attachLabel = type.attach_label || 'Tài liệu đính kèm';
  const values = {
    title: request ? request.title : (copyFrom ? `${copyFrom.title} (bản sao)` : `${type.name} – ${store.me.full_name}`),
    urgent: src ? !!src.urgent : false,
    followers: src ? src.followers : (type.default_followers || []),
    ...toFormValues(inputFields, src ? src.data : {}),
  };
  // SLA từng bước do người đề xuất đặt (loại đề xuất cho phép)
  const slaSteps = type.sla_editable ? (type.steps || []).map((s, i) => ({ ...s, _key: s.key || `idx${i + 1}` })) : [];
  const slaOv = (src && src.sla_overrides) || {};
  for (const s of slaSteps) values[`sla__${s._key}`] = slaOv[s._key] !== undefined ? slaOv[s._key] : (s.sla_hours || '');
  const collectSla = (vals) => {
    const o = {};
    for (const s of slaSteps) { const v = vals[`sla__${s._key}`]; if (v !== null && v !== undefined && v !== '') o[s._key] = Number(v); }
    return o;
  };
  for (const s of flex) {
    const v = (choices[s._key] || []).map(Number);
    values[FLEX + s._key] = s._max === 1 ? (v[0] || null) : v;
  }
  const collectChoices = (vals) => {
    const out = {};
    for (const s of flex) {
      const v = vals[FLEX + s._key];
      const arr = (Array.isArray(v) ? v : (v ? [v] : [])).map(Number).filter(Boolean);
      if (arr.length) out[s._key] = arr;
    }
    return out;
  };
  const flexFields = flex.length ? [
    { type: 'section', label: 'Người duyệt do bạn chọn' },
    ...flex.map((s) => ({
      name: FLEX + s._key, label: `${s.name}${s.required ? ' (bắt buộc)' : ' (không bắt buộc)'}`, type: s._max === 1 ? 'user' : 'users', full: true,
      placeholder: s.candidates_all ? 'Tìm người duyệt…' : 'Chọn trong danh sách được cấu hình…',
      help: `${s.candidates_all ? 'Chọn từ toàn bộ nhân sự' : `Chọn trong ${(s.candidates || []).length} người được cấu hình`}${s._max > 1 ? `, tối đa ${s._max} người${s.mode === 'parallel' ? ', cùng duyệt song song' : s.mode === 'any' ? ', một người đồng ý là đủ' : ', duyệt lần lượt theo thứ tự chọn'}` : ', chọn 1 người'}${s.required ? '' : ', để trống nếu không cần (bỏ qua bước)'}`,
      filter: (u) => u.id !== requesterId && (s.candidates_all || (s.candidates || []).includes(u.id)),
    })),
  ] : [];
  const isReturned = request && request.status === 'returned';
  return new Promise((resolve) => {
    let done = false;
    const m = modal({
      title: request ? `Sửa đề xuất ${request.code || '(nháp)'}` : `Lập đề xuất: ${type.name}`, size: 'lg',
      body: html`${type.description ? html`<div class="small muted mb">${type.description}</div>` : ''}
        ${isReturned && request.decided_note ? html`<div class="card card-body mb" style="border-left:4px solid var(--warning)"><b>Yêu cầu bổ sung:</b> ${request.decided_note}</div>` : ''}
        <form novalidate><div data-fields></div></form>
        <div class="mt"><div class="section-title mb">Luồng phê duyệt dự kiến</div><div data-flow>${loading()}</div></div>`,
      footer: html`<button class="btn" data-close type="button">Hủy</button>
        <button class="btn" data-save="0" type="button">${icon('file', 'sm')} ${request && request.status !== 'draft' ? 'Lưu' : 'Lưu nháp'}</button>
        <button class="btn primary" data-save="1" type="button">${icon('send', 'sm')} ${isReturned ? 'Gửi lại' : 'Gửi duyệt'}</button>`,
      onClose: () => { if (!done) resolve(null); },
    });
    const fields = [
      { name: 'title', label: 'Tiêu đề đề xuất', required: true, full: true, maxlength: 500 },
      { name: 'urgent', label: 'Mức độ', type: 'checkbox', checkLabel: 'Khẩn – đề nghị xử lý gấp' },
      { type: 'section', label: 'Nội dung đề xuất' },
      ...toFormFields(inputFields, { data: src ? src.data : {}, filesMeta: request ? request.files_meta : {} }),
      ...flexFields,
      ...(slaSteps.length ? [{ type: 'section', label: 'Thời hạn xử lý (SLA) từng bước' },
        { type: 'html', html: html`<div class="small muted">Loại đề xuất cho phép người đề xuất đặt lại số giờ làm việc tối đa cho từng bước; để trống: không giới hạn.</div>` },
        ...slaSteps.map((s) => ({ name: `sla__${s._key}`, label: `${s.name} (giờ)`, type: 'number', min: 0, max: 2000, step: 0.5, help: s.sla_hours ? `Mặc định ${fmtNum(s.sla_hours, 2)} giờ` : 'Mặc định không giới hạn' }))] : []),
      { type: 'section', label: 'Người theo dõi, tài liệu' },
      { name: 'followers', label: 'Người theo dõi (nhận thông báo kết quả)', type: 'users' },
      { name: 'file_ids', label: request ? `Bổ sung: ${attachLabel}` : attachLabel, type: 'files', help: type.attach_required ? 'Bắt buộc có tệp đính kèm khi gửi duyệt' : '' },
    ];
    const fieldsBox = $('[data-fields]', m.el);
    const form = renderFields(fieldsBox, fields, values);
    const xw = mountExtraFields(fieldsBox, inputFields, { apiBase: '/requests', hasTables: meta.hasTables, data: src ? src.data : {} });
    const flowBox = $('[data-flow]', m.el);
    let lastPlan = [];
    const refreshFlow = debounce(async () => {
      try {
        const vals = form.getValues();
        const plan = await api.post('/requests/flow-preview', {
          type_id: type.id, request_id: request ? request.id : undefined, data: collectData(vals, inputFields, fieldsBox), approver_choices: collectChoices(vals),
          sla_overrides: collectSla(vals),
        });
        lastPlan = plan;
        // Bước tự chọn không áp dụng theo điều kiện → ẩn ô chọn người duyệt
        for (const s of flex) { const p = plan.find((x) => x.key === s._key); form.show(FLEX + s._key, !(p && p.cond_skipped)); }
        flowBox.innerHTML = String(flowSteps(plan));
      } catch (e) { flowBox.innerHTML = String(html`<div class="small text-danger">${e.message}</div>`); }
    }, 400);
    m.body.addEventListener('change', refreshFlow);
    m.body.addEventListener('input', refreshFlow);
    refreshFlow();
    const btns = $$('[data-save]', m.el);
    on(m.el, 'click', '[data-save]', async (e, b) => {
      const submit = b.dataset.save === '1';
      const vals = submit ? form.validate() : form.getValues();
      if (!vals || (submit && !xw.validate())) { toast('Vui lòng nhập đủ các trường bắt buộc', 'warning'); return; }
      if (!vals.title) { toast('Vui lòng nhập tiêu đề đề xuất', 'warning'); return; }
      for (const s of flex) {
        const v = vals[FLEX + s._key];
        const n = Array.isArray(v) ? v.length : (v ? 1 : 0);
        if (n > s._max) { toast(`Bước “${s.name}”: chỉ chọn tối đa ${s._max} người`, 'warning'); return; }
      }
      if (submit) {
        const miss = lastPlan.find((p) => p.missing);
        if (miss) { toast(`Bước “${miss.name}”: cần chọn người duyệt`, 'warning'); return; }
        if (type.attach_required && !request && !(vals.file_ids || []).length) { toast(`Cần đính kèm: ${attachLabel}`, 'warning'); return; }
      }
      if (submit && !(await confirmDialog(isReturned ? 'Gửi lại đề xuất đã bổ sung? Đề xuất sẽ được duyệt lại từ bước đầu.' : 'Gửi đề xuất để phê duyệt? Sau khi gửi không sửa được (trừ khi bị trả lại).', { okText: isReturned ? 'Gửi lại' : 'Gửi duyệt' }))) return;
      const body = {
        title: vals.title, urgent: !!vals.urgent, followers: vals.followers || [], file_ids: vals.file_ids || [], data: collectData(vals, inputFields, fieldsBox),
        approver_choices: collectChoices(vals), submit,
      };
      if (slaSteps.length) body.sla_overrides = collectSla(vals);
      btns.forEach((x) => { x.disabled = true; });
      try {
        const r = request ? await api.put(`/requests/${request.id}`, body) : await api.post('/requests', { ...body, type_id: type.id });
        done = true; m.close();
        toast(submit ? (r.status === 'approved' ? 'Đề xuất được duyệt tự động (không có bước duyệt áp dụng)'
          : `Đã gửi đề xuất ${r.code || ''}${r.counter_label ? ` — số ${r.counter_label}` : ''}`) : 'Đã lưu', 'success');
        resolve({ id: request ? request.id : r.id, status: r.status });
      } catch (err) { toastError(err); btns.forEach((x) => { x.disabled = false; }); }
    });
  });
}

// =====================================================================================================================
// Danh sách
// =====================================================================================================================
const starBtn = (x) => html`<button type="button" class="btn xs ghost" data-star="${x.id}" data-on="${x.starred ? '1' : ''}" title="${x.starred ? 'Bỏ đánh dấu' : 'Đánh dấu sao'}">${starIcon(x.starred)}</button>`;

function requestRow(x, { select = false, labels = new Map() } = {}) {
  const waiting = x.status === 'pending' && x.step_activated_at;
  const behalf = (x.on_behalf_ids || []).length ? x.on_behalf_ids.map(nameOfUser).join(', ') : '';
  return html`<tr class="clickable" data-rid="${x.id}">
    ${select ? html`<td style="width:30px">${x.can_act ? html`<input type="checkbox" data-sel="${x.id}" aria-label="Chọn đề xuất ${reqLabel(x)}">` : ''}</td>` : ''}
    <td style="width:34px">${starBtn(x)}</td>
    <td><div class="bold">${x.urgent ? html`<span class="text-danger">${icon('flag', 'sm')}</span> ` : ''}${x.title}</div>
      <div class="small muted">${reqLabel(x)}${x.counter_label ? html`, Bộ đếm: <b>${x.counter_label}</b>` : ''}, ${x.type_name || ''}${x.comment_count ? html`, ${icon('message', 'sm')} ${x.comment_count}` : ''}</div>
      ${behalf ? html`<div class="small" style="color:var(--violet)">${icon('user-check', 'sm')} Duyệt thay ${behalf} (ủy quyền)</div>` : ''}
      ${(x.label_ids || []).length ? html`<div class="row wrap" style="gap:4px;margin-top:3px">${x.label_ids.map((id) => labels.get(id)).filter(Boolean).map((l) => badge(l.name, l.color))}</div>` : ''}</td>
    <td>${userCell(x.requester_id, x.department_name || '')}</td>
    <td class="small">${x.status === 'pending' ? html`<div>Bước ${x.step_no}/${x.step_total}: ${x.step_name}</div><div class="mt0" style="margin-top:3px">${avatars(x.current_approver_ids, 4)}</div>
      ${x.step_due_at ? html`<div class="${x.overdue ? 'text-danger' : 'muted'}">${x.overdue ? 'Quá hạn từ' : 'Hạn xử lý'} ${fmtDateTime(x.step_due_at)}</div>` : ''}` : html`<span class="muted">—</span>`}</td>
    <td class="small nowrap">${x.submitted_at ? fmtDateTime(x.submitted_at) : html`<span class="muted">Chưa gửi</span>`}${waiting ? html`<div class="muted">chờ từ ${relTime(x.step_activated_at)}</div>` : ''}</td>
    <td>${statusBadge(STATUS, x.status)}${x.overdue ? html` ${badge('Quá hạn', 'red')}` : ''}</td></tr>`;
}

/** Bật/tắt đánh dấu sao trên nút (dùng ở danh sách và chi tiết). */
async function toggleStar(btn, { withText = false } = {}) {
  const want = btn.dataset.on !== '1';
  try {
    const r = await api.post(`/requests/${btn.dataset.star}/star`, { starred: want });
    btn.dataset.on = r.starred ? '1' : '';
    btn.title = r.starred ? 'Bỏ đánh dấu' : 'Đánh dấu sao';
    btn.innerHTML = String(html`${starIcon(r.starred)}${withText ? (r.starred ? ' Đã đánh dấu' : ' Đánh dấu') : ''}`);
    toast(r.starred ? 'Đã đánh dấu đề xuất' : 'Đã bỏ đánh dấu', 'success', 1800);
    return r.starred;
  } catch (e) { toastError(e); return null; }
}

async function listPage(el, ctx) {
  loadCss('/css/m-requests.css');
  ctx.setTitle('Đề xuất – Phê duyệt');
  const q = ctx.query;
  const [counts, types, meta, labelList] = await Promise.all([api.get('/requests/counts'), api.get('/requests/types'), getMeta(), api.get('/requests/labels').catch(() => [])]);
  const labels = new Map(labelList.map((l) => [l.id, l]));
  const isManager = store.me.managedDeptIds.length > 0;
  const scope = q.scope || (counts.todo ? 'todo' : 'mine');
  const scopes = [
    { key: 'todo', label: 'Cần tôi duyệt', count: counts.todo },
    { key: 'overdue', label: 'Quá hạn', count: counts.overdue },
    { key: 'mine', label: 'Tôi tạo', count: counts.mine },
    { key: 'follow', label: 'Tôi theo dõi', count: counts.follow }, { key: 'done', label: 'Tôi đã xử lý' },
    { key: 'starred', label: 'Đã đánh dấu', count: counts.starred },
    { key: 'draft', label: 'Đã lưu nháp', count: counts.draft },
    isManager ? { key: 'dept', label: 'Phòng tôi', count: counts.dept } : null,
    meta.canViewAll ? { key: 'all', label: 'Tất cả' } : null,
  ].filter(Boolean);
  const cats = categoriesOf(types);
  const filter = { scope, category: q.category, type_id: q.type_id, status: q.status, from: q.from, to: q.to, q: q.q, urgent: q.urgent, label_id: q.label_id };
  const rows = await api.get('/requests', filter);
  // Duyệt hàng loạt: thẻ "Cần tôi duyệt" / "Quá hạn" khi có ít nhất một đề xuất mình được duyệt
  const bulk = ['todo', 'overdue'].includes(scope) && rows.some((x) => x.can_act);
  const link = (patch) => `#/requests${qs({ ...q, ...patch })}`;
  el.innerHTML = String(html`${pageHead({
    title: 'Đề xuất – Phê duyệt', sub: 'Lập đề xuất theo biểu mẫu, trình duyệt nhiều cấp, theo dõi kết quả',
    actions: html`<a class="btn" href="#/requests/report">${icon('bar-chart', 'sm')} Thống kê</a>
      <a class="btn" href="#/requests/types">${icon('settings', 'sm')} Loại đề xuất</a>
      <button class="btn primary" data-act="new">${icon('plus', 'sm')} Tạo đề xuất</button>`,
  })}
    ${tabs(scopes.map((s) => ({ ...s, href: link({ scope: s.key }) })), scope)}
    <div class="filters">
      <input type="search" placeholder="Tìm mã, bộ đếm, tiêu đề, nội dung…" value="${q.q || ''}" data-f="q">
      <select data-f="category"><option value="">Mọi danh mục</option>${cats.map((c) => html`<option value="${c.name}" ${c.name === q.category ? raw('selected') : ''}>${c.name}</option>`)}</select>
      <select data-f="type_id"><option value="">Mọi loại đề xuất</option>${cats.filter((c) => !q.category || c.name === q.category).map((c) => html`<optgroup label="${c.name}">
        ${c.types.map((t) => html`<option value="${t.id}" ${String(t.id) === q.type_id ? raw('selected') : ''}>${t.name}</option>`)}</optgroup>`)}</select>
      <select data-f="status"><option value="">Mọi trạng thái</option><option value="open" ${q.status === 'open' ? raw('selected') : ''}>Đang xử lý (nháp, chờ, trả lại)</option>
        ${Object.entries(STATUS).map(([k, [l]]) => html`<option value="${k}" ${q.status === k ? raw('selected') : ''}>${l}</option>`)}</select>
      <label class="small">Từ <input type="date" value="${q.from || ''}" data-f="from" style="min-width:0"></label>
      <label class="small">đến <input type="date" value="${q.to || ''}" data-f="to" style="min-width:0"></label>
      ${labelList.length ? html`<select data-f="label_id"><option value="">Mọi nhãn</option>${labelList.filter((l) => !q.category || !l.group_name || l.group_name === q.category).map((l) => html`<option value="${l.id}" ${String(l.id) === q.label_id ? raw('selected') : ''}>${l.group_name ? `${l.group_name}: ` : ''}${l.name}</option>`)}</select>` : ''}
      <label class="check"><input type="checkbox" data-f="urgent" ${q.urgent === '1' ? raw('checked') : ''}> Chỉ đề xuất khẩn</label>
      <div class="ml-auto row"><span class="small muted">${rows.length} đề xuất</span>
        <button class="btn sm" data-act="csv" title="Xuất danh sách đang lọc ra Excel">${icon('download', 'sm')} Xuất Excel</button>
        <button class="btn sm" data-act="xlsx-group" title="Xuất Excel theo nhóm đề xuất đang chọn, mỗi trạng thái một trang tính">${icon('download', 'sm')} Excel theo nhóm</button></div></div>
    ${bulk ? html`<div class="row wrap mb" data-bulkbar><span class="small muted">Chọn nhiều đề xuất đang chờ bạn duyệt để duyệt cùng lúc; từng đề xuất được kiểm tra quyền riêng.</span>
      <button class="btn success sm ml-auto" data-act="bulk" disabled>${icon('check', 'sm')} Duyệt đề xuất đã chọn <span data-selcount>(0)</span></button></div>` : ''}
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr>${bulk ? html`<th style="width:30px"><input type="checkbox" data-selall aria-label="Chọn tất cả"></th>` : ''}<th></th><th>Đề xuất</th><th>Người đề xuất</th><th>Bước hiện tại / người duyệt</th><th>Ngày gửi</th><th>Trạng thái</th></tr></thead>
      <tbody>${rows.map((x) => requestRow(x, { select: bulk, labels }))}</tbody></table></div>`
    : html`<div class="card">${empty({
      todo: 'Không có đề xuất nào chờ bạn duyệt', overdue: 'Không có đề xuất nào quá hạn', starred: 'Chưa đánh dấu đề xuất nào', draft: 'Không có đề xuất nháp',
    }[scope] || 'Không có đề xuất nào', 'send')}</div>`}`);
  const apply = (changed) => {
    const patch = {};
    $$('[data-f]', el).forEach((i) => { patch[i.dataset.f] = i.type === 'checkbox' ? (i.checked ? '1' : '') : i.value; });
    // Đổi danh mục → bỏ lọc loại không thuộc danh mục mới
    if (changed === 'category' && patch.type_id && !types.some((t) => String(t.id) === patch.type_id && (t.group_name || 'Khác') === patch.category)) patch.type_id = '';
    ctx.setQuery({ ...patch, scope }, { replace: true });
  };
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => apply(i.dataset.f)));
  on(el, 'click', '[data-star]', async (e, b) => {
    e.preventDefault();
    const on2 = await toggleStar(b);
    if (on2 === false && scope === 'starred') { const tr = b.closest('tr'); if (tr) tr.remove(); }
  });
  on(el, 'click', '[data-rid]', (e, t) => { if (e.target.closest('[data-star]') || e.target.closest('[data-sel]') || e.target.closest('td:first-child input')) return; ctx.navigate(`/requests/${t.dataset.rid}`); });
  on(el, 'click', '[data-act=csv]', () => download(`/api/requests${qs({ ...filter, format: 'xlsx' })}`));
  on(el, 'click', '[data-act=xlsx-group]', () => download(`/api/requests/export-group${qs({ scope: ['all', 'dept', 'mine', 'follow', 'done'].includes(scope) ? scope : '', category: q.category, from: q.from, to: q.to, label_id: q.label_id })}`));
  if (bulk) {
    const selected = () => $$('[data-sel]', el).filter((c) => c.checked).map((c) => Number(c.dataset.sel));
    const refreshBar = () => {
      const n = selected().length;
      $('[data-selcount]', el).textContent = `(${n})`;
      $('[data-act=bulk]', el).disabled = !n;
    };
    on(el, 'change', '[data-sel]', refreshBar);
    on(el, 'change', '[data-selall]', (e, c) => { $$('[data-sel]', el).forEach((x) => { x.checked = c.checked; }); refreshBar(); });
    on(el, 'click', '[data-act=bulk]', async () => {
      const ids = selected();
      if (!ids.length) return;
      const res = await formModal({
        title: `Duyệt ${ids.length} đề xuất`, size: 'sm', submitText: 'Đồng ý duyệt',
        intro: html`<div class="small muted">Mỗi đề xuất được duyệt ở bước hiện tại với cùng ý kiến dưới đây; đề xuất không còn chờ bạn sẽ báo lỗi riêng.</div>`,
        fields: [{ name: 'note', label: 'Ý kiến (không bắt buộc)', type: 'textarea', rows: 3, full: true }],
        onSubmit: (v) => api.post('/requests/bulk-approve', { ids, note: v.note || null }),
      });
      if (!res) return;
      await new Promise((resolve) => {
        modal({
          title: `Kết quả duyệt: ${res.approved} đạt, ${res.failed} không thực hiện được`, size: 'lg', onClose: resolve,
          body: html`<div class="table-wrap"><table class="table"><thead><tr><th>Đề xuất</th><th>Kết quả</th></tr></thead><tbody>
            ${res.results.map((x) => html`<tr><td><div class="bold">${x.title || `#${x.id}`}</div><div class="small muted">${x.code || ''}</div></td>
              <td>${x.ok ? html`${badge(x.final ? 'Đã phê duyệt' : 'Đã duyệt bước', 'green')}${x.on_behalf_name ? html` <span class="small muted">thay mặt ${x.on_behalf_name}</span>` : ''}`
    : html`${badge('Không thực hiện', 'red')} <span class="small">${x.error}</span>`}</td></tr>`)}</tbody></table></div>`,
          footer: html`<button class="btn primary" data-close>Đóng</button>`,
        });
      });
      ctx.setQuery({}, { replace: true });
    });
  }
  const openNew = async (typeId) => {
    let type = null;
    if (typeId) type = await api.get(`/requests/types/${typeId}`).catch(() => null);
    const r = await openRequestForm({ type });
    if (r && r.id) ctx.navigate(`/requests/${r.id}`);
  };
  on(el, 'click', '[data-act=new]', () => openNew());
  if (q.new === '1') { history.replaceState(null, '', link({ new: '', type: '' })); openNew(q.type); }
}

// =====================================================================================================================
// Chi tiết
// =====================================================================================================================
// =====================================================================================================================
// Đợt 3: liên kết, nhãn, ký điện tử, mẫu in Word, chuyển loại, giao hẳn bước (một phần dùng chung với Quy trình)
// =====================================================================================================================
const LINK_TYPE_LABEL = { request: 'Đề xuất', task: 'Công việc', workflow_job: 'Phiếu quy trình' };
const LABEL_COLORS = { blue: 'Xanh dương', green: 'Xanh lá', orange: 'Cam', red: 'Đỏ', violet: 'Tím', cyan: 'Xanh ngọc', gray: 'Xám' };
const ESIGN_COLOR = { pending: 'violet', completed: 'green', rejected: 'red', voided: 'gray' };

/** Hộp thoại chọn mục để liên kết (tìm theo mã / tiêu đề). searchPath trả về [{ id, label }]. */
export async function pickLinkTarget({ title = 'Thêm liên kết', types = ['request', 'task', 'workflow_job'], searchPath = '/requests/link-search' } = {}) {
  return new Promise((resolve) => {
    let picked = null; let type = types[0]; let seq = 0;
    const m = modal({
      title, size: 'lg', closeOnBackdrop: true,
      body: html`<div class="row wrap mb"><select data-lt style="width:auto">${types.map((t) => html`<option value="${t}">${LINK_TYPE_LABEL[t]}</option>`)}</select>
        <input type="search" data-lq placeholder="Tìm theo mã, số, tiêu đề…" style="flex:1;min-width:220px"></div>
        <div data-lres class="list" style="max-height:320px;overflow:auto"></div>
        <div class="field mt"><label class="lbl">Ghi chú liên kết</label><input data-lnote maxlength="500" placeholder="VD: phiếu thực hiện đề xuất"></div>`,
      footer: html`<button class="btn" data-close>Hủy</button>`,
      onClose: () => resolve(picked),
    });
    const res = $('[data-lres]', m.el);
    const search = debounce(async () => {
      const my = ++seq;
      let list = [];
      try { list = await api.get(searchPath, { type, q: $('[data-lq]', m.el).value.trim() }); } catch (e) { res.innerHTML = String(html`<div class="small text-danger">${e.message}</div>`); return; }
      if (my !== seq) return;
      res.innerHTML = String(list.length ? html`${list.map((x) => html`<a href="#" class="list-item" data-pick="${x.id}"><div class="grow"><div class="title">${x.label}</div>${x.status ? html`<div class="small muted">${x.status}</div>` : ''}</div>${icon('link', 'sm')}</a>`)}`
        : html`<div class="muted small" style="padding:8px">Không tìm thấy mục phù hợp (chỉ hiện mục bạn được xem)</div>`);
    }, 250);
    $('[data-lt]', m.el).addEventListener('change', (e) => { type = e.target.value; search(); });
    $('[data-lq]', m.el).addEventListener('input', search);
    on(m.el, 'click', '[data-pick]', (e, a) => { e.preventDefault(); picked = { target_type: type, target_id: Number(a.dataset.pick), note: $('[data-lnote]', m.el).value.trim() || null }; m.close(); });
    search();
  });
}

/** Danh sách liên kết (đề xuất). */
function linksCardHtml(x) {
  const p = x.perm;
  const items = x.links || [];
  return html`<div class="card"><div class="card-head">${icon('link', 'sm')}<h3>Liên kết (${items.length})</h3>
    ${p.link ? html`<div class="actions"><button class="btn sm" data-act="link-add">${icon('plus', 'sm')} Liên kết</button></div>` : ''}</div>
    <div class="card-body tight">${items.length ? html`<div class="list">${items.map((l) => html`<div class="list-item">
      ${badge(LINK_TYPE_LABEL[l.target.type] || l.target.type, l.target.type === 'request' ? 'violet' : l.target.type === 'task' ? 'blue' : 'cyan')}
      <div class="grow" style="min-width:0">${l.target.hidden ? html`<span class="muted">${l.target.title}</span>`
    : html`<a href="#${l.target.link}">${l.target.code ? `${l.target.code} ` : ''}${l.target.title}</a>`}
        <div class="small muted">${l.dir === 'in' ? 'Liên kết từ mục bên kia, ' : ''}${l.created_by_name || ''}, ${fmtDateTime(l.created_at)}${l.note ? `, ${l.note}` : ''}</div></div>
      ${(l.created_by === store.me.id || x.requester_id === store.me.id || store.can('*')) ? html`<button class="btn xs ghost" data-link-del="${l.id}" title="Bỏ liên kết">${icon('x', 'sm')}</button>` : ''}</div>`)}</div>`
    : html`<div class="muted small" style="padding:8px 16px">Chưa liên kết với đề xuất, công việc hoặc phiếu quy trình nào</div>`}</div></div>`;
}

/**
 * Khối ký điện tử dùng chung (đề xuất, phiếu quy trình): hồ sơ ký đã tạo, tệp đính kèm (khóa / mở khóa, trình ký).
 * o: { base: '/requests/12', entity, entityId, docs, locked, canCreate, canLock, note }
 */
export function esignCardHtml(o) {
  const docs = o.docs || [];
  return html`<div class="card" data-esign-card><div class="card-head">${icon('edit', 'sm')}<h3>Ký điện tử (${docs.length})</h3></div><div class="card-body">
    ${o.note ? html`<div class="small muted mb">${o.note}</div>` : ''}
    ${docs.length ? html`<div class="list mb">${docs.map((d) => html`<div class="list-item"><div class="grow" style="min-width:0">
      <a href="#${d.link}">${d.code}</a> ${badge(d.status_label, ESIGN_COLOR[d.status] || 'gray')}<div class="small">${d.title}</div>
      <div class="small muted">${d.signers.map((s) => `${s.name}: ${s.status_label}`).join(', ')}</div></div>
      ${d.my_turn ? html`<button class="btn sm primary" data-esign-sign="${d.id}">${icon('edit', 'sm')} ${o.signLabel || 'Ký'}</button>` : ''}</div>`)}</div>` : ''}
    <div class="small bold mb">Tệp đính kèm</div><div data-esign-files class="small muted">Đang tải…</div>
    <div class="small muted mt">Chỉ trình ký tệp PDF đã khóa; tệp đã khóa không xóa được.</div></div></div>`;
}
export function bindEsign(el, o) {
  const box = $('[data-esign-files]', el);
  if (!box) return;
  const lockedSet = new Set((o.locked || []).map((x) => x.file_id));
  (async () => {
    let list = [];
    try { list = await api.get('/files', { entity: o.entity, entity_id: o.entityId }); } catch (e) { box.textContent = e.message; return; }
    box.classList.remove('muted');
    box.innerHTML = String(list.length ? html`<div class="files-list">${list.map((f) => {
      const locked = lockedSet.has(f.id); const pdf = /\.pdf$/i.test(f.original_name) || f.mime === 'application/pdf';
      return html`<div class="file-row">${icon(locked ? 'lock' : 'paperclip', 'sm')}<a class="name" href="/api/files/${f.id}">${f.original_name}</a>
        ${locked ? badge('Đã khóa', 'blue') : ''}
        ${o.canLock ? html`<button class="btn xs ghost" data-lock="${f.id}" data-on="${locked ? '1' : ''}">${locked ? 'Mở khóa' : 'Khóa'}</button>` : ''}
        ${o.canCreate && locked && pdf ? html`<button class="btn xs" data-esign-new="${f.id}">${icon('send', 'sm')} Trình ký</button>` : ''}</div>`;
    })}</div>` : html`<span class="muted">Chưa có tệp đính kèm</span>`);
  })();
  on(el, 'click', '[data-lock]', async (e, b) => {
    const want = b.dataset.on !== '1';
    if (want && !(await confirmDialog('Khóa tệp để trình ký? Tệp đã khóa không xóa được cho đến khi mở khóa.', { okText: 'Khóa tệp' }))) return;
    try { await api.post(`${o.base}/files/${b.dataset.lock}/lock`, { locked: want }); toast(want ? 'Đã khóa tệp' : 'Đã mở khóa tệp', 'success'); o.reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-esign-new]', async (e, b) => {
    const r = await formModal({
      title: 'Trình ký điện tử', size: 'lg', submitText: 'Trình ký',
      intro: html`<div class="small muted">Tạo hồ sơ ký điện tử nội bộ từ tệp đã khóa. Người ký nhận thông báo, ký trên trang Ký điện tử (hoặc ngay tại đây nếu là người đang xử lý).</div>`,
      values: { signers: o.defaultSigners || [], sign_order: 'sequential', title: o.defaultTitle || '' },
      fields: [
        { name: 'title', label: 'Tiêu đề hồ sơ ký', required: true, full: true, maxlength: 300 },
        { name: 'signers', label: 'Người ký (theo thứ tự chọn)', type: 'users', required: true },
        { name: 'sign_order', label: 'Thứ tự ký', type: 'select', required: true, options: [{ value: 'sequential', label: 'Tuần tự (lần lượt)' }, { value: 'parallel', label: 'Song song (cùng lúc)' }] },
        { name: 'due_date', label: 'Hạn ký', type: 'date' },
        { name: 'watchers', label: 'Người theo dõi', type: 'users' },
      ],
      onSubmit: (v) => api.post(`${o.base}/esign`, { file_id: Number(b.dataset.esignNew), title: v.title, signers: (v.signers || []).map((id) => ({ user_id: id, role: 'sign' })), sign_order: v.sign_order, due_date: v.due_date || null, watchers: v.watchers || [] }),
    });
    if (r) { toast('Đã tạo hồ sơ ký điện tử', 'success'); o.reload(); }
  });
  on(el, 'click', '[data-esign-sign]', async (e, b) => {
    if (o.onSign) return o.onSign(Number(b.dataset.esignSign));
    location.hash = `#/esign/${b.dataset.esignSign}`;
    return null;
  });
}

/** Hộp thoại điền thông tin người duyệt (nếu có) + ý kiến; dùng cho Duyệt và Ký và chấp thuận. */
async function approveDialog(x, curStep, { sign = null } = {}) {
  const meta = await getMeta();
  const afs = (x.fields || []).filter((f) => (x.approver_fields || []).includes(f.key));
  const intro = html`<div class="small muted">Bước “${curStep ? curStep.name : ''}”, ${x.code}: ${x.title}</div>
    ${sign ? html`<div class="small mt">Ký điện tử hồ sơ <b>${sign.code}</b> và đồng ý duyệt bước này. Nhập mật khẩu đăng nhập để xác thực chữ ký.</div>` : ''}`;
  let mounted = false; let box = null;
  return formModal({
    title: sign ? 'Ký và chấp thuận' : 'Duyệt đề xuất', size: afs.length ? 'lg' : 'sm', submitText: sign ? 'Ký và chấp thuận' : 'Đồng ý duyệt', intro,
    values: toFormValues(afs, x.data),
    fields: [
      ...(afs.length ? [{ type: 'section', label: 'Thông tin người duyệt điền' }, ...toFormFields(afs, { data: x.data, filesMeta: x.files_meta })] : []),
      { name: 'note', label: 'Ý kiến (không bắt buộc)', type: 'textarea', rows: 3, full: true },
      ...(sign ? [{ name: 'password', label: 'Mật khẩu đăng nhập (xác thực chữ ký)', type: 'password', required: true, full: true, autocomplete: 'current-password' }] : []),
    ],
    onChange: (v, form) => { if (!mounted) { mounted = true; box = form.container; mountExtraFields(box, afs, { apiBase: '/requests', hasTables: meta.hasTables, data: x.data }); } },
    onSubmit: (v, form) => {
      if (box && box._xw && !box._xw.validate()) throw new Error('Vui lòng nhập đủ thông tin người duyệt');
      const data = afs.length ? collectData(v, afs, form.container) : undefined;
      if (sign) return api.post(`/requests/${x.id}/sign-approve`, { esign_doc_id: sign.id, password: v.password, note: v.note || null, data });
      return api.post(`/requests/${x.id}/approve`, { note: v.note || null, data });
    },
  });
}

/** Chuyển đề xuất sang loại khác: chọn loại, ghép trường (gợi ý theo mã / tên). */
async function convertDialog(x) {
  const types = (await api.get('/requests/types', { usable: '1' })).filter((t) => t.id !== x.type_id);
  if (!types.length) { toast('Không có loại đề xuất khác bạn được sử dụng', 'warning'); return null; }
  const first = await formModal({
    title: 'Chuyển sang loại đề xuất khác', size: 'sm', submitText: 'Tiếp tục',
    intro: html`<div class="small muted">${['draft', 'returned'].includes(x.status) ? 'Đề xuất nháp / bị trả lại được chuyển loại ngay (giữ mã, dữ liệu được ghép theo trường).'
      : 'Đề xuất đã gửi: hệ thống tạo đề xuất nháp mới thuộc loại đã chọn, sao chép dữ liệu và liên kết với đề xuất này.'}</div>`,
    fields: [{ name: 'type_id', label: 'Loại đề xuất đích', type: 'select', numeric: true, required: true, full: true, options: types.map((t) => ({ value: t.id, label: `${t.group_name ? `${t.group_name}: ` : ''}${t.name}` })) }],
  });
  if (!first) return null;
  const pv = await api.get(`/requests/${x.id}/convert-preview`, { type_id: first.type_id });
  const srcOpts = [{ value: '', label: '— Không lấy dữ liệu —' }, ...pv.source_fields.map((f) => ({ value: f.key, label: f.label }))];
  return formModal({
    title: `Ghép trường sang loại “${pv.target.name}”`, size: 'lg', submitText: pv.mode === 'inplace' ? 'Chuyển loại' : 'Tạo đề xuất mới',
    intro: html`<div class="small muted">Chọn trường của đề xuất hiện tại để lấy dữ liệu cho từng trường của loại mới. Giá trị không phù hợp kiểu trường sẽ bị bỏ qua.</div>`,
    values: { title: x.title, ...Object.fromEntries(Object.entries(pv.mapping).map(([k, v]) => [`m__${k}`, v || ''])) },
    fields: [{ name: 'title', label: 'Tiêu đề', required: true, full: true },
      ...pv.target.fields.map((f) => ({ name: `m__${f.key}`, label: f.label, type: 'select', options: srcOpts }))],
    onSubmit: (v) => api.post(`/requests/${x.id}/convert`, { type_id: pv.target.id, title: v.title, mapping: Object.fromEntries(pv.target.fields.map((f) => [f.key, v[`m__${f.key}`] || null])) }),
  });
}

/** Quản lý mẫu in Word (dùng chung): danh sách, tải mẫu gợi ý, tải lên mẫu mới, bật / tắt, xóa, danh sách biến. */
export async function printTemplatesDialog({ title, listUrl, sampleUrl, createUrl, itemUrl, allowComments = false }) {
  const m = modal({ title, size: 'lg', body: html`<div data-pt>${loading()}</div>`, footer: html`<button class="btn" data-close>Đóng</button>` });
  const host = $('[data-pt]', m.el);
  async function load() {
    let d;
    try { d = await api.get(listUrl); } catch (e) { host.innerHTML = String(html`<div class="text-danger small">${e.message}</div>`); return; }
    const groups = [...new Set(d.vars.map((v) => v.group))];
    host.innerHTML = String(html`<div class="row wrap mb"><a class="btn sm" href="/api${sampleUrl}">${icon('download', 'sm')} Tải mẫu gợi ý (.docx)</a>
      <label class="btn sm primary">${icon('upload', 'sm')} Tải lên mẫu mới<input type="file" accept=".docx" hidden data-pt-up></label></div>
      ${d.templates.length ? html`<div class="table-wrap mb"><table class="table"><thead><tr><th>Tên mẫu</th><th>Tệp</th>${allowComments ? html`<th>In kèm thảo luận</th>` : ''}<th>Trạng thái</th><th></th></tr></thead><tbody>
        ${d.templates.map((t) => html`<tr><td class="bold">${t.name}<div class="small muted">${t.description || ''}</div></td><td class="small"><a href="/api/files/${t.file_id}">${t.original_name || 'mau.docx'}</a></td>
          ${allowComments ? html`<td><label class="check small"><input type="checkbox" data-pt-cm="${t.id}" ${t.include_comments ? raw('checked') : ''}> Có</label></td>` : ''}
          <td>${t.is_active ? badge('Đang dùng', 'green') : badge('Tạm ngừng', 'gray')}</td>
          <td class="nowrap"><button class="btn xs ghost" data-pt-toggle="${t.id}" data-on="${t.is_active ? '1' : ''}">${t.is_active ? 'Tạm ngừng' : 'Dùng lại'}</button>
            <button class="btn xs ghost" data-pt-del="${t.id}" title="Xóa mẫu">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>`
    : html`<div class="muted small mb">Chưa có mẫu in. Tải mẫu gợi ý về, chỉnh sửa trong Word rồi tải lên.</div>`}
      <details><summary class="small bold" style="cursor:pointer">Danh sách biến dùng trong mẫu (${d.vars.length})</summary>
        <div class="small muted mt">Viết biến trong cặp ngoặc nhọn kép trong tệp Word. Biến bắt đầu bằng # dùng cho dòng bảng lặp: đặt biến mở ở ô đầu và biến đóng (dấu /) ở ô cuối của cùng một dòng bảng. Biến ma_qr chèn ảnh mã QR dẫn tới hồ sơ.</div>
        ${groups.map((g) => html`<div class="section-title mt">${g}</div><div class="detail-grid">${d.vars.filter((v) => v.group === g).map((v) => html`<div class="k"><code>${v.var}</code></div><div class="small">${v.label}</div>`)}</div>`)}</details>`);
  }
  on(host, 'change', '[data-pt-up]', async (e, inp) => {
    const f = inp.files[0]; inp.value = '';
    if (!f) return;
    const name = await promptDialog({ title: 'Tên mẫu in', label: 'Tên mẫu', value: f.name.replace(/\.docx$/i, ''), required: true });
    if (!name) return;
    try {
      const up = await api.upload([f]);
      const r = await api.post(createUrl, { name, file_id: up[0].id });
      toast(r.unknown && r.unknown.length ? `Đã thêm mẫu. Biến chưa nhận diện: ${r.unknown.join(', ')}` : 'Đã thêm mẫu in', r.unknown && r.unknown.length ? 'warning' : 'success', 7000);
      load();
    } catch (err) { toastError(err); }
  });
  on(host, 'click', '[data-pt-toggle]', async (e, b) => { try { await api.put(itemUrl(b.dataset.ptToggle), { is_active: b.dataset.on !== '1' }); load(); } catch (err) { toastError(err); } });
  on(host, 'change', '[data-pt-cm]', async (e, c) => { try { await api.put(itemUrl(c.dataset.ptCm), { include_comments: c.checked }); toast('Đã cập nhật', 'success', 1500); } catch (err) { toastError(err); } });
  on(host, 'click', '[data-pt-del]', async (e, b) => {
    if (!(await confirmDialog('Xóa mẫu in này?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(itemUrl(b.dataset.ptDel)); load(); } catch (err) { toastError(err); }
  });
  load();
}

/** Quản lý nhãn theo nhóm đề xuất. */
async function labelsDialog(groups) {
  const m = modal({ title: 'Nhãn theo nhóm đề xuất', size: 'lg', body: html`<div data-lb>${loading()}</div>`, footer: html`<button class="btn" data-close>Đóng</button>` });
  const host = $('[data-lb]', m.el);
  async function load() {
    const list = await api.get('/requests/labels');
    const gs = ['', ...groups];
    host.innerHTML = String(html`<div class="small muted mb">Nhãn gắn với một nhóm (danh mục) đề xuất; nhãn “Dùng chung” áp dụng cho mọi nhóm. Người đề xuất, người duyệt gắn nhãn trên đề xuất; danh sách lọc được theo nhãn.</div>
      ${gs.map((g) => html`<div class="section-title mt">${g || 'Dùng chung mọi nhóm'}</div><div class="row wrap mb">${list.filter((l) => (l.group_name || '') === g).map((l) => html`<span class="badge ${l.color}" style="gap:6px">${l.name} <span class="muted">(${l.used})</span>
        <button class="btn xs ghost" data-lb-del="${l.id}" title="Xóa nhãn">${icon('x', 'sm')}</button></span>`)}
        <button class="btn xs" data-lb-add="${g}">${icon('plus', 'sm')} Thêm nhãn</button></div>`)}`);
  }
  on(host, 'click', '[data-lb-add]', async (e, b) => {
    const r = await formModal({ title: 'Thêm nhãn', size: 'sm', values: { color: 'blue' },
      fields: [{ name: 'name', label: 'Tên nhãn', required: true, maxlength: 60, full: true }, { name: 'color', label: 'Màu', type: 'select', required: true, options: Object.entries(LABEL_COLORS).map(([k, l]) => ({ value: k, label: l })) }],
      onSubmit: (v) => api.post('/requests/labels', { ...v, group_name: b.dataset.lbAdd }) });
    if (r) load();
  });
  on(host, 'click', '[data-lb-del]', async (e, b) => {
    if (!(await confirmDialog('Xóa nhãn này? Nhãn sẽ được gỡ khỏi các đề xuất đã gắn.', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/requests/labels/${b.dataset.lbDel}`); load(); } catch (err) { toastError(err); }
  });
  load();
}

function stepClass(s) {
  return { approved: 'done', pending: 'current', rejected: 'rejected', returned: 'rejected' }[s.status] || '';
}
function progressSteps(steps) {
  return html`<div class="steps">${steps.map((s, i) => html`<div class="step ${stepClass(s)}" title="${STEP_STATUS[s.status] ? STEP_STATUS[s.status][0] : ''}${s.skip_reason ? ` – ${s.skip_reason}` : ''}">
    <span class="n">${s.status === 'approved' ? icon('check', 'sm') : i + 1}</span>
    <span style="${['skipped', 'cancelled'].includes(s.status) ? 'text-decoration:line-through;opacity:.7' : ''}">${s.name}</span></div>`)}</div>`;
}
function approverLine(a) {
  const extra = [
    a.kind === 'forwarded' ? `được ${a.added_by_name || ''} chuyển tiếp` : a.kind === 'added' ? `được ${a.added_by_name || ''} bổ sung` : '',
    a.replaced_from ? `thay ${a.replaced_from_name || ''}` : '',
  ].filter(Boolean).join(', ');
  const delegated = a.acted_by && a.acted_by !== a.user_id;
  return html`<div class="row wrap small" style="padding:3px 0 3px 30px">${avatar(a.user_id, 'sm')}<span class="bold">${a.user_name}</span>
    ${statusBadge(APPR_STATUS, a.status)}${extra ? html`<span class="muted">(${extra})</span>` : ''}
    ${delegated ? html`<span style="color:var(--violet)">${icon('user-check', 'sm')} ${a.acted_by_name} xử lý thay (ủy quyền)</span>` : ''}
    ${a.acted_at && a.status !== 'skipped' ? html`<span class="muted">${fmtDateTime(a.acted_at)}</span>` : ''}</div>
    ${a.note ? html`<div class="small pre" style="padding:0 0 4px 62px">“${a.note}”</div>` : ''}`;
}
/** Tên người duyệt trên phiếu in: “B (thay mặt A)” khi xử lý theo ủy quyền. */
const approverPrintName = (a) => (a.acted_by && a.acted_by !== a.user_id ? `${a.acted_by_name} (thay mặt ${a.user_name})` : a.user_name);
function stepBlock(s) {
  const many = s.approvers.filter((a) => a.kind === 'auto').length > 1;
  return html`<div class="mb"><div class="row wrap"><span class="badge ${s.status === 'pending' ? 'violet' : 'gray'}">${s.step_no}</span><b>${s.name}</b>${statusBadge(STEP_STATUS, s.status)}
      ${s.overdue ? badge('Quá hạn', 'red') : (s.overdue_at && s.status === 'approved' ? badge('Duyệt trễ hạn', 'orange') : '')}
      ${many && s.mode ? html`<span class="small muted">${MODE_SHORT[s.mode] ? `Duyệt ${MODE_SHORT[s.mode]}` : ''}</span>` : ''}
      ${s.condition_text ? html`<span class="small muted">Điều kiện: ${s.condition_text}</span>` : ''}
      ${s.sla_hours ? html`<span class="small ${s.overdue ? 'text-danger' : 'muted'}">· SLA ${fmtSla(s.sla_hours)}${s.due_at ? ` (hạn ${fmtDateTime(s.due_at)})` : ''}</span>` : ''}
      ${s.activated_at && s.status === 'pending' ? html`<span class="small muted">· chờ từ ${relTime(s.activated_at)}</span>` : ''}</div>
    ${s.skip_reason ? html`<div class="small muted" style="padding-left:30px">${s.skip_reason}</div>` : ''}
    ${s.approvers.map(approverLine)}</div>`;
}
function printSheet(x) {
  const meta = store.meta || {};
  const cur = x.steps.filter((s) => s.round === x.round && s.status !== 'skipped');
  const rows = [];
  for (const s of cur) for (const a of s.approvers.filter((y) => y.status !== 'skipped')) rows.push({ s, a });
  const lastApprover = [...rows].reverse().find((r) => r.a.status === 'approved');
  const cell = 'border:1px solid #444;padding:5px 7px;vertical-align:top';
  return html`<div class="print-only" style="color:#000">
    <table style="width:100%;border-collapse:collapse"><tr>
      <td style="text-align:center;width:45%;vertical-align:top">${String(meta.parentOrg || '').toUpperCase()}<br><b>${String(meta.orgName || '').toUpperCase()}</b></td>
      <td style="text-align:center;vertical-align:top"><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><b><u>Độc lập - Tự do - Hạnh phúc</u></b></td></tr></table>
    <h2 style="text-align:center;margin:22px 0 2px">PHIẾU ĐỀ XUẤT</h2>
    <div style="text-align:center;margin-bottom:14px">${x.type_name || ''} — Số: <b>${x.counter_label || x.code || '(chưa gửi)'}</b>${x.counter_label && x.code ? ` (mã ${x.code})` : ''}</div>
    <table style="width:100%;border-collapse:collapse;margin-bottom:12px">
      <tr><td style="${cell};width:32%">Người đề xuất</td><td style="${cell}">${x.requester_name}${x.department_name ? ` – ${x.department_name}` : ''}</td></tr>
      <tr><td style="${cell}">Ngày gửi</td><td style="${cell}">${fmtDateTime(x.submitted_at)}</td></tr>
      <tr><td style="${cell}">Tiêu đề</td><td style="${cell}"><b>${x.title}</b>${x.urgent ? ' (KHẨN)' : ''}</td></tr>
      ${x.fields.map((f) => html`<tr><td style="${cell}">${f.label}</td><td style="${cell}">${fmtValue(f, x.data[f.key])}</td></tr>`)}
    </table>
    <div class="bold" style="margin:10px 0 6px">Ý KIẾN XỬ LÝ, PHÊ DUYỆT</div>
    <table style="width:100%;border-collapse:collapse">
      <tr><th style="${cell}">Bước</th><th style="${cell}">Người duyệt</th><th style="${cell}">Kết quả</th><th style="${cell}">Ý kiến</th><th style="${cell}">Thời gian</th></tr>
      ${rows.length ? rows.map(({ s, a }) => html`<tr><td style="${cell}">${s.step_no}. ${s.name}</td><td style="${cell}">${approverPrintName(a)}</td>
        <td style="${cell}">${(APPR_STATUS[a.status] || [a.status])[0]}</td><td style="${cell}">${a.note || ''}</td><td style="${cell}">${fmtDateTime(a.acted_at)}</td></tr>`)
    : html`<tr><td style="${cell}" colspan="5">Không có bước duyệt</td></tr>`}
    </table>
    <div style="margin-top:8px">Kết quả: <b>${STATUS[x.status] ? STATUS[x.status][0] : x.status}</b>${x.decided_at ? ` lúc ${fmtDateTime(x.decided_at)}` : ''}${x.decided_note ? ` — ${x.decided_note}` : ''}</div>
    <table style="width:100%;margin-top:26px"><tr>
      <td style="text-align:center;width:50%;vertical-align:top"><b>NGƯỜI ĐỀ XUẤT</b><br><i>(Ký, ghi rõ họ tên)</i><br><br><br><br><br>${x.requester_name}</td>
      <td style="text-align:center;vertical-align:top"><b>NGƯỜI PHÊ DUYỆT</b><br><i>(Ký, ghi rõ họ tên)</i><br><br><br><br><br>${lastApprover ? approverPrintName(lastApprover.a) : ''}</td></tr></table>
    <div class="small" style="margin-top:18px">In từ Hệ thống Quản trị – Điều hành lúc ${fmtDateTime(new Date())}</div></div>`;
}

async function detailPage(el, ctx) {
  loadCss('/css/m-requests.css');
  const x = await api.get(`/requests/${ctx.params.id}`);
  ctx.setTitle(`${reqLabel(x)} – ${x.title}`);
  const p = x.perm;
  const reload = () => ctx.navigate(`/requests/${x.id}`);
  const cur = x.steps.filter((s) => s.round === x.round);
  const old = x.steps.filter((s) => s.round !== x.round);
  const oldRounds = [...new Set(old.map((s) => s.round))];
  const curStep = cur.find((s) => s.id === x.current_step_id);
  const actions = [
    html`<button class="btn ghost" data-star="${x.id}" data-on="${x.starred ? '1' : ''}" title="${x.starred ? 'Bỏ đánh dấu' : 'Đánh dấu sao'}">${starIcon(x.starred)} ${x.starred ? 'Đã đánh dấu' : 'Đánh dấu'}</button>`,
    p.approve ? html`<button class="btn success" data-act="approve">${icon('check', 'sm')} Duyệt</button>
      <button class="btn warning" data-act="return">${icon('undo', 'sm')} Trả lại</button>
      <button class="btn danger" data-act="reject">${icon('x', 'sm')} Từ chối</button>` : '',
    p.edit ? html`<button class="btn" data-act="edit">${icon('edit', 'sm')} Sửa</button>` : '',
    p.submit ? html`<button class="btn primary" data-act="submit">${icon('send', 'sm')} ${x.status === 'returned' ? 'Gửi lại' : 'Gửi duyệt'}</button>` : '',
    x.status !== 'draft' && p.print ? html`<button class="btn" data-act="print" title="In phiếu đề xuất">${icon('printer', 'sm')} In phiếu</button>` : '',
    x.status !== 'draft' && p.print && (x.print_templates || []).length ? html`<button class="btn" data-act="print-docx" title="In theo mẫu Word của loại đề xuất">${icon('file', 'sm')} In mẫu Word</button>` : '',
    html`<button class="btn ghost" data-act="more">${icon('more')}</button>`,
  ];
  const banner = x.status === 'returned' && x.decided_note ? html`<div class="card card-body mb" style="border-left:4px solid var(--warning)">${icon('undo', 'sm')} <b>Đề xuất bị trả lại để bổ sung:</b> ${x.decided_note}
      ${p.edit ? html`<div class="small muted mt0" style="margin-top:4px">Hãy sửa nội dung rồi bấm “Gửi lại” — đề xuất sẽ được duyệt lại từ bước đầu.</div>` : ''}</div>`
    : x.status === 'rejected' ? html`<div class="card card-body mb" style="border-left:4px solid var(--danger)">${icon('x', 'sm')} <b>Đề xuất bị từ chối</b>${x.decided_note ? html`: ${x.decided_note}` : ''}</div>`
      : x.status === 'approved' ? html`<div class="card card-body mb" style="border-left:4px solid var(--success)">${icon('check', 'sm')} <b>Đề xuất đã được phê duyệt</b> lúc ${fmtDateTime(x.decided_at)}</div>`
        : x.status === 'cancelled' ? html`<div class="card card-body mb" style="border-left:4px solid var(--line-strong)"><b>Đề xuất đã hủy</b>${x.decided_note ? html`: ${x.decided_note}` : ''}</div>`
          : x.status === 'invalidated' ? html`<div class="card card-body mb" style="border-left:4px solid var(--danger)">${icon('x', 'sm')} <b>Đề xuất đã bị vô hiệu hóa</b>
              ${x.invalidated_by_name ? html` bởi ${x.invalidated_by_name}` : ''} lúc ${fmtDateTime(x.invalidated_at)}${x.invalidate_reason ? html`<div class="pre small" style="margin-top:4px">Lý do: ${x.invalidate_reason}</div>` : ''}</div>`
            : p.approve && p.on_behalf_name ? html`<div class="card card-body mb" style="border-left:4px solid var(--violet)">${icon('user-check', 'sm')} Đề xuất đang chờ <b>${p.on_behalf_name}</b> duyệt ở bước “${curStep ? curStep.name : ''}”;
                bạn được ủy quyền duyệt thay. Lịch sử sẽ ghi “${store.me.full_name} (thay mặt ${p.on_behalf_name})”.</div>`
              : p.approve ? html`<div class="card card-body mb" style="border-left:4px solid var(--violet)">${icon('user-check', 'sm')} Đề xuất đang chờ <b>bạn duyệt</b> ở bước “${curStep ? curStep.name : ''}”.</div>` : '';
  const overdueBanner = x.status === 'pending' && x.overdue && curStep ? html`<div class="card card-body mb" style="border-left:4px solid var(--danger)">${icon('alert', 'sm')}
      <b>Bước “${curStep.name}” đã quá hạn xử lý</b>${curStep.due_at ? ` — hạn ${fmtDateTime(curStep.due_at)}` : ''} (SLA ${fmtSla(curStep.sla_hours)}).</div>` : '';
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/requests">Đề xuất – Phê duyệt</a>`,
    title: html`${x.urgent ? html`<span class="text-danger">${icon('flag')}</span> ` : ''}${x.title}`,
    sub: html`${reqLabel(x)}${x.counter_label ? html`, Bộ đếm: <b>${x.counter_label}</b>` : ''}, ${x.type_name || ''}, ${statusBadge(STATUS, x.status)}${x.overdue ? html` ${badge('Quá hạn', 'red')}` : ''}, lập ${relTime(x.created_at)}`, actions,
  })}
  ${overdueBanner}${banner}
  ${cur.length ? html`<div class="card card-body mb">${progressSteps(cur)}</div>` : ''}
  <div class="grid side"><div class="stack">
    <div class="card"><div class="card-head">${icon('file-text', 'sm')}<h3>Nội dung đề xuất</h3></div><div class="card-body">${dataGrid(x.fields, x.data, { filesMeta: x.files_meta })}</div></div>
    <div class="card"><div class="card-head">${icon('git-merge', 'sm')}<h3>Luồng phê duyệt${x.round > 1 ? ` (vòng ${x.round})` : ''}</h3></div><div class="card-body">
      ${cur.length ? cur.map(stepBlock) : html`<div class="muted small">Đề xuất chưa gửi — luồng duyệt được xác định khi gửi.</div>`}
      ${oldRounds.length ? html`<details class="mt"><summary class="small muted" style="cursor:pointer">Các vòng duyệt trước (${oldRounds.length})</summary>
        ${oldRounds.map((rd) => html`<div class="section-title mb mt">Vòng ${rd}</div>${old.filter((s) => s.round === rd).map(stepBlock)}`)}</details>` : ''}</div></div>
    <div class="card card-body" data-comments></div>
  </div>
  <div class="stack">
    <div class="card card-body"><div class="detail-grid">
      <div class="k">Mã đề xuất</div><div class="bold">${reqLabel(x)}</div>
      <div class="k">Bộ đếm</div><div class="bold">${x.counter_label || html`<span class="muted">${x.counter_enabled ? 'Cấp số khi gửi' : '—'}</span>`}</div>
      <div class="k">Loại đề xuất</div><div>${x.type_name || ''}</div>
      <div class="k">Người đề xuất</div><div>${userCell(x.requester_id)}</div>
      <div class="k">Phòng</div><div>${x.department_name || '—'}</div>
      <div class="k">Ngày lập</div><div>${fmtDateTime(x.created_at)}</div>
      <div class="k">Ngày gửi</div><div>${x.submitted_at ? fmtDateTime(x.submitted_at) : '—'}</div>
      ${x.decided_at ? html`<div class="k">Kết thúc</div><div>${fmtDateTime(x.decided_at)}</div>` : ''}
      <div class="k">Mức độ</div><div>${x.urgent ? badge('Khẩn', 'red') : 'Bình thường'}</div>
      <div class="k">Nhãn</div><div>${(x.labels || []).length ? x.labels.map((l) => badge(l.name, l.color)) : html`<span class="muted">—</span>`}${p.labels ? html` <button class="btn xs ghost" data-act="labels" title="Gắn nhãn">${icon('edit', 'sm')}</button>` : ''}</div>
      <div class="k">Người theo dõi</div><div>${x.followers.length ? avatars(x.followers, 8) : html`<span class="muted">—</span>`}
        ${p.followers ? html` <button class="btn xs ghost" data-act="followers">${icon('edit', 'sm')}</button>` : ''}</div>
    </div></div>
    <div class="card card-body" data-files></div>
    ${linksCardHtml(x)}
    ${p.esign || (x.esign_docs || []).length ? esignCardHtml({ docs: x.esign_docs, signLabel: p.approve ? 'Ký và chấp thuận' : 'Ký', note: p.esign ? 'Khóa tệp PDF cần ký rồi bấm “Trình ký”. Người duyệt đang đến lượt đồng thời là người ký có thể “Ký và chấp thuận” ngay tại đây.' : '' }) : ''}
    ${store.hasModule('tasks') && (p.task || (x.tasks || []).length) ? html`<div class="card"><div class="card-head">${icon('check-square', 'sm')}<h3>Công việc thực hiện đề xuất</h3>
      ${p.task ? html`<div class="actions"><button class="btn sm" data-act="task">${icon('plus', 'sm')} Tạo công việc</button></div>` : ''}</div>
      <div class="card-body tight">${(x.tasks || []).length ? html`<div class="list">${x.tasks.map((t) => (t.hidden ? html`<div class="list-item muted small">${t.title}</div>`
    : html`<a class="list-item" href="#/tasks/${t.id}">${avatar(t.assignee_id, 'sm')}<div class="grow"><div class="title">${t.title}</div>
        <div class="small muted">${t.assignee_name || ''}${t.due_date ? `, hạn ${fmtDateTime(t.due_date)}` : ''}</div></div>${statusBadge(TASK_STATUS, t.status)}</a>`))}</div>`
    : html`<div class="muted small" style="padding:8px 16px">Chưa có công việc nào tạo từ đề xuất này</div>`}</div></div>` : ''}
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử xử lý</h3></div><div class="card-body" style="max-height:420px;overflow:auto">${historyTimeline(x.history)}</div></div>
  </div></div></div>
  ${printSheet(x)}`);

  if (x.status !== 'draft') mountComments($('[data-comments]', el), { entity: 'request', entityId: x.id });
  else $('[data-comments]', el).innerHTML = String(html`<div class="small muted">${icon('message', 'sm')} Trao đổi được mở sau khi gửi đề xuất.</div>`);
  mountAttachments($('[data-files]', el), { entity: 'request', entityId: x.id, canUpload: p.attach, onChange: () => { const c = $('[data-esign-card]', el); if (c) reload(); } });

  const act = async (fn, okMsg) => { try { const r = await fn(); if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg, 'success'); reload(); } catch (e) { toastError(e); } };
  // Ký điện tử: khóa tệp, trình ký, ký và chấp thuận (người duyệt đang đến lượt) hoặc mở trang ký
  const roundApprovers = [...new Set(cur.flatMap((s) => s.approvers.filter((a) => !['skipped', 'transferred', 'forwarded'].includes(a.status)).map((a) => a.user_id)))];
  bindEsign(el, {
    base: `/requests/${x.id}`, entity: 'request', entityId: x.id, locked: x.locked_files, canLock: p.lock_files, canCreate: p.esign, reload,
    defaultSigners: roundApprovers, defaultTitle: `${x.code || 'Đề xuất'}: ${x.title}`.slice(0, 300),
    onSign: async (docId) => {
      const d = (x.esign_docs || []).find((y) => y.id === docId);
      if (!p.approve) { ctx.navigate(`/esign/${docId}`); return; }
      const r = await approveDialog(x, curStep, { sign: d });
      if (r) { toast(r.final ? 'Đã ký và phê duyệt đề xuất' : 'Đã ký và duyệt bước', 'success'); reload(); }
    },
  });
  // Liên kết
  on(el, 'click', '[data-act=link-add]', async () => {
    const t = await pickLinkTarget({ title: 'Liên kết đề xuất với', types: ['request', ...(store.hasModule('tasks') ? ['task'] : []), ...(store.hasModule('workflow') ? ['workflow_job'] : [])] });
    if (t) act(() => api.post(`/requests/${x.id}/links`, t), 'Đã liên kết');
  });
  on(el, 'click', '[data-link-del]', async (e, b) => {
    if (await confirmDialog('Bỏ liên kết này?', { okText: 'Bỏ liên kết' })) act(() => api.del(`/requests/${x.id}/links/${b.dataset.linkDel}`), 'Đã bỏ liên kết');
  });
  // Nhãn
  on(el, 'click', '[data-act=labels]', async () => {
    const list = await api.get('/requests/labels', { group: x.group_name || '' });
    if (!list.length) { toast('Nhóm đề xuất này chưa có nhãn. Người quản lý loại đề xuất tạo nhãn ở trang Loại đề xuất.', 'warning', 6000); return; }
    const r = await formModal({
      title: 'Gắn nhãn đề xuất', size: 'sm', values: { label_ids: (x.labels || []).map((l) => String(l.id)) },
      fields: [{ name: 'label_ids', label: `Nhãn của nhóm “${x.group_name || 'Khác'}”`, type: 'checks', options: list.map((l) => ({ value: l.id, label: l.name })) }],
      onSubmit: (v) => api.put(`/requests/${x.id}/labels`, { label_ids: (v.label_ids || []).map(Number) }),
    });
    if (r) { toast('Đã cập nhật nhãn', 'success'); reload(); }
  });
  // In theo mẫu Word
  on(el, 'click', '[data-act=print-docx]', (e, b) => dropdownMenu(b, x.print_templates.map((t) => ({ label: t.name, icon: 'download', onClick: () => download(`/api/requests/${x.id}/print/${t.id}`) }))));
  const convert = async () => { const r = await convertDialog(x); if (r) { toast(r.mode === 'inplace' ? 'Đã chuyển loại đề xuất' : 'Đã tạo đề xuất nháp thuộc loại mới', 'success'); ctx.navigate(`/requests/${r.id}`); } };
  const transferStep = async () => {
    const r = await formModal({
      title: 'Giao bước cho người khác duyệt', size: 'sm', submitText: 'Giao bước',
      intro: html`<div class="small muted">Toàn bộ lượt duyệt đang chờ của bước “${curStep ? curStep.name : ''}” chuyển cho người được chọn; người đó trở thành người duyệt duy nhất của bước.</div>`,
      fields: [{ name: 'user_id', label: 'Giao cho', type: 'user', required: true, full: true, filter: (u) => u.id !== x.requester_id },
        { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2, full: true }],
      onSubmit: (v) => api.post(`/requests/${x.id}/transfer-step`, v),
    });
    if (r) { toast('Đã giao bước cho người khác', 'success'); reload(); }
  };
  on(el, 'click', '[data-star]', (e, b) => toggleStar(b, { withText: true }));
  on(el, 'click', '[data-act=approve]', async () => {
    const r = await approveDialog(x, curStep);
    if (r) {
      toast(r.final ? 'Đề xuất đã được phê duyệt' : r.stepDone ? 'Đã duyệt, chuyển bước tiếp theo'
        : r.nextApprover ? 'Đã duyệt — chuyển lượt cho người duyệt kế tiếp trong bước' : 'Đã duyệt — chờ người duyệt khác cùng bước', 'success');
      reload();
    }
  });
  on(el, 'click', '[data-act=reject]', async () => {
    const note = await promptDialog({ title: 'Từ chối đề xuất', label: 'Lý do từ chối', multiline: true, required: true, okText: 'Từ chối' });
    if (note) act(() => api.post(`/requests/${x.id}/reject`, { note }), 'Đã từ chối đề xuất');
  });
  on(el, 'click', '[data-act=return]', async () => {
    const note = await promptDialog({ title: 'Trả lại đề xuất để bổ sung', label: 'Nội dung yêu cầu bổ sung, chỉnh sửa', multiline: true, required: true, okText: 'Trả lại' });
    if (note) act(() => api.post(`/requests/${x.id}/return`, { note }), 'Đã trả lại người đề xuất');
  });
  const forward = async () => {
    const r = await formModal({
      title: 'Chuyển tiếp người duyệt', size: 'sm', submitText: 'Chuyển tiếp',
      intro: html`<div class="small muted">Người được chọn sẽ duyệt thay bạn ở bước “${curStep ? curStep.name : ''}”.</div>`,
      fields: [{ name: 'user_id', label: 'Chuyển cho', type: 'user', required: true, full: true, filter: (u) => u.id !== x.requester_id && u.id !== store.me.id },
        { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2, full: true }],
      onSubmit: (v) => api.post(`/requests/${x.id}/forward`, v),
    });
    if (r) { toast('Đã chuyển tiếp', 'success'); reload(); }
  };
  const addApprovers = async () => {
    const r = await formModal({
      title: 'Bổ sung người duyệt', size: 'sm', submitText: 'Bổ sung',
      intro: html`<div class="small muted">Người được bổ sung cùng duyệt bước “${curStep ? curStep.name : ''}”; bước chỉ hoàn thành khi tất cả đồng ý.</div>`,
      fields: [{ name: 'user_ids', label: 'Người duyệt bổ sung', type: 'users', required: true, filter: (u) => u.id !== x.requester_id },
        { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2, full: true }],
      onSubmit: (v) => api.post(`/requests/${x.id}/add-approvers`, v),
    });
    if (r) { toast('Đã bổ sung người duyệt', 'success'); reload(); }
  };
  const editFollowers = async () => {
    const r = await formModal({
      title: 'Người theo dõi đề xuất', size: 'sm', values: { user_ids: x.followers },
      fields: [{ name: 'user_ids', label: 'Người theo dõi', type: 'users', filter: (u) => u.id !== x.requester_id }],
      onSubmit: (v) => api.put(`/requests/${x.id}/followers`, { user_ids: v.user_ids || [] }),
    });
    if (r) { toast('Đã cập nhật người theo dõi', 'success'); reload(); }
  };
  on(el, 'click', '[data-act=followers]', editFollowers);
  // Tạo công việc từ đề xuất đã duyệt (liên kết hai chiều với module Công việc)
  const createTask = async () => {
    const r = await formModal({
      title: 'Tạo công việc từ đề xuất', size: 'lg', submitText: 'Tạo công việc',
      intro: html`<div class="small muted">Công việc được tạo trong module Công việc, liên kết với đề xuất ${reqLabel(x)}; mở công việc sẽ thấy nguồn là đề xuất này.</div>`,
      values: { title: `[${reqLabel(x)}] ${x.title}`, assignee_id: x.requester_id },
      fields: [
        { name: 'title', label: 'Tên công việc', required: true, full: true },
        { name: 'assignee_id', label: 'Người chủ trì thực hiện', type: 'user', required: true },
        { name: 'due_date', label: 'Hạn hoàn thành', type: 'datetime' },
        { name: 'collaborators', label: 'Người phối hợp', type: 'users' },
        { name: 'description', label: 'Yêu cầu, nội dung', type: 'textarea', rows: 3 },
      ],
      onSubmit: (v) => api.post(`/requests/${x.id}/tasks`, { ...v, collaborators: v.collaborators || [] }),
    });
    if (r) { toast('Đã tạo công việc', 'success'); reload(); }
  };
  on(el, 'click', '[data-act=task]', createTask);
  const invalidate = async () => {
    const reason = await promptDialog({ title: 'Vô hiệu hóa đề xuất đã duyệt', label: 'Lý do vô hiệu hóa (bắt buộc, thông báo cho người đề xuất và người đã duyệt)', multiline: true, required: true, okText: 'Vô hiệu hóa' });
    if (reason) act(() => api.post(`/requests/${x.id}/invalidate`, { reason }), 'Đã vô hiệu hóa đề xuất');
  };
  on(el, 'click', '[data-act=edit]', async () => { if (await openRequestForm({ request: x })) reload(); });
  on(el, 'click', '[data-act=submit]', async () => {
    if (!(await confirmDialog(x.status === 'returned' ? 'Gửi lại đề xuất? Đề xuất sẽ được duyệt lại từ bước đầu.' : 'Gửi đề xuất để phê duyệt?', { okText: 'Gửi' }))) return;
    act(() => api.post(`/requests/${x.id}/submit`), (r) => (r.status === 'approved' ? 'Đề xuất được duyệt tự động' : `Đã gửi đề xuất ${r.code}${r.counter_label ? ` — số ${r.counter_label}` : ''}`));
  });
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    p.approve ? { label: 'Chuyển tiếp người duyệt', icon: 'arrow-right', onClick: forward } : null,
    p.approve ? { label: 'Bổ sung người duyệt', icon: 'users', onClick: addApprovers } : null,
    p.transfer_step ? { label: 'Giao bước cho người khác', icon: 'user-check', onClick: transferStep } : null,
    p.link ? { label: 'Liên kết với đề xuất, công việc, phiếu', icon: 'link', onClick: () => $('[data-act=link-add]', el).click() } : null,
    p.convert ? { label: 'Chuyển sang loại đề xuất khác', icon: 'refresh', onClick: convert } : null,
    p.followers ? { label: 'Người theo dõi', icon: 'eye', onClick: editFollowers } : null,
    p.task ? { label: 'Tạo công việc từ đề xuất', icon: 'check-square', onClick: createTask } : null,
    { label: 'Tạo đề xuất tương tự', icon: 'copy', onClick: async () => {
      const t = await api.get(`/requests/types/${x.type_id}`).catch(() => null);
      if (!t || !t.is_active) { toast('Loại đề xuất này đã ngừng sử dụng', 'warning'); return; }
      const r = await openRequestForm({ type: t, copyFrom: x });
      if (r) ctx.navigate(`/requests/${r.id}`);
    } },
    { label: 'Sao chép liên kết', icon: 'link', onClick: () => { navigator.clipboard.writeText(`${location.origin}/#/requests/${x.id}`); toast('Đã sao chép liên kết', 'success'); } },
    p.cancel || p.remove || p.invalidate ? { sep: true } : null,
    p.invalidate ? { label: 'Vô hiệu hóa đề xuất đã duyệt', icon: 'lock', danger: true, onClick: invalidate } : null,
    p.cancel ? { label: 'Hủy đề xuất', icon: 'x', danger: true, onClick: async () => {
      const reason = await promptDialog({ title: 'Hủy đề xuất', label: 'Lý do hủy (không bắt buộc)', multiline: true, okText: 'Hủy đề xuất' });
      if (reason !== null) act(() => api.post(`/requests/${x.id}/cancel`, { reason }), 'Đã hủy đề xuất');
    } } : null,
    p.remove ? { label: 'Xóa đề xuất nháp', icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog('Xóa đề xuất nháp này?', { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/requests/${x.id}`); toast('Đã xóa', 'success'); ctx.navigate('/requests?scope=mine'); } catch (err) { toastError(err); }
    } } : null,
  ]));
}

// =====================================================================================================================
// Quản lý loại đề xuất
// =====================================================================================================================
async function typesPage(el, ctx) {
  loadCss('/css/m-requests.css');
  ctx.setTitle('Loại đề xuất');
  const meta = await getMeta();
  const manage = meta.canManageTypes;
  const rows = await api.get('/requests/types', { all: manage ? '1' : '' });
  const names = (ids) => (ids || []).map((id) => (store.user(id) || {}).full_name || `#${id}`).join(', ');
  const apprLabel = (s) => {
    switch (s.approver_type) {
      case 'user': return names([s.user_id]) || 'Người cụ thể';
      case 'users': return names(s.user_ids);
      case 'role': { const r = meta.roles.find((x) => x.code === s.role); return `Vai trò: ${r ? r.name : s.role}`; }
      case 'flexible': return `Người đề xuất tự chọn ${s.candidates_all ? 'trong toàn bộ nhân sự' : `trong ${(s.candidates || []).length} người`} (${s.required ? 'bắt buộc' : 'tùy chọn'}, tối đa ${s.max || 1})`;
      default: return meta.approverTypes[s.approver_type] || s.approver_type;
    }
  };
  const multi = (s) => ['users', 'role', 'flexible'].includes(s.approver_type);
  const cats = categoriesOf(rows);
  const cols = manage ? 6 : 5;
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/requests">Đề xuất – Phê duyệt</a>`, title: 'Loại đề xuất',
    sub: manage ? 'Thiết kế biểu mẫu và luồng duyệt cho từng loại đề xuất, nhóm theo danh mục' : 'Danh sách loại đề xuất đang sử dụng',
    actions: manage ? html`<button class="btn" data-act="load-base" title="Nạp 12 loại đề xuất theo cấu hình Base Request đang dùng">${icon('download', 'sm')} Nạp mẫu loại đề xuất theo Base</button>
      <button class="btn" data-act="sla" title="Đánh dấu bước quá hạn và nhắc người duyệt ngay">${icon('clock', 'sm')} Kiểm tra quá hạn</button>
      <button class="btn" data-act="replace" title="Chuyển các lượt duyệt đang chờ của một người (nghỉ việc, chuyển công tác) sang người khác">${icon('users', 'sm')} Thay thế người duyệt</button>
      <button class="btn" data-act="labels" title="Nhãn gắn cho đề xuất theo từng nhóm">${icon('flag', 'sm')} Nhãn theo nhóm</button>
      <a class="btn primary" href="#/requests/types/new">${icon('plus', 'sm')} Thêm loại đề xuất</a>` : '',
  })}
  ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Loại đề xuất</th><th>Biểu mẫu</th><th>Luồng duyệt</th><th class="num">Đã gửi</th><th>Trạng thái</th>${manage ? html`<th></th>` : ''}</tr></thead><tbody>
    ${cats.map((c) => html`<tr><td colspan="${cols}" class="section-title" style="background:transparent">${icon('folder', 'sm')} ${c.name} <span class="muted small">(${c.types.length})</span></td></tr>
    ${c.types.map((t) => html`<tr><td><div class="bold">${t.name}</div><div class="small muted">${t.description || ''}</div>
      ${t.restricted ? html`<div class="small">${icon('lock', 'sm')} Phạm vi sử dụng: ${t.scope_text}${t.can_use ? '' : html` ${badge('Bạn không thuộc phạm vi', 'orange')}`}</div>` : ''}
      ${t.counter_enabled ? html`<div class="small">${badge(`Bộ đếm: ${t.counter_pattern || meta.counterDefault}`, 'blue')} <span class="muted">đã cấp ${t.counter_value || 0}</span></div>` : ''}</td>
      <td class="small">${t.fields.length} trường${t.fields.some((f) => f.required) ? html`<div class="muted">${t.fields.filter((f) => f.required).length} bắt buộc</div>` : ''}
        ${t.attach_label || t.attach_required ? html`<div class="muted">${icon('paperclip', 'sm')} ${t.attach_label || 'Tài liệu'}${t.attach_required ? ' (bắt buộc)' : ''}</div>` : ''}</td>
      <td class="small">${t.steps.map((s, i) => html`<div>${i + 1}. ${s.name} <span class="muted">— ${apprLabel(s)}${multi(s) ? `, ${MODE_SHORT[s.mode] || MODE_SHORT.sequential}` : ''}${s.sla_hours ? `, SLA ${fmtSla(s.sla_hours)}` : ''}${s.condition || s.dept_condition ? ' (có điều kiện)' : ''}</span>
        ${s.note ? html`<span class="text-danger" title="${s.note}">${icon('alert', 'sm')}</span>` : ''}</div>`)}</td>
      <td class="num">${t.request_count}</td><td>${t.is_active ? badge('Đang sử dụng', 'green') : badge('Ngừng sử dụng', 'gray')}</td>
      ${manage ? html`<td class="nowrap"><a class="btn sm" href="#/requests/types/${t.id}">${icon('edit', 'sm')} Thiết kế</a> <button class="btn sm ghost" data-more="${t.id}">${icon('more', 'sm')}</button></td>` : ''}</tr>`)}`)}
  </tbody></table></div>
  ${rows.some((t) => t.steps.some((s) => s.note)) ? html`<p class="small muted mt">${icon('alert', 'sm')} Bước có ghi chú cấu hình cần xác nhận — rê chuột lên biểu tượng để xem, sửa trong trang Thiết kế.</p>` : ''}`
    : html`<div class="card">${empty('Chưa có loại đề xuất', 'send')}</div>`}`);
  const reload = () => ctx.setQuery({}, { replace: true });
  on(el, 'click', '[data-act=load-base]', async () => {
    const r = await formModal({
      title: 'Nạp mẫu loại đề xuất theo Base', size: 'sm', submitText: 'Nạp mẫu',
      intro: html`<div class="small">Thêm 12 loại đề xuất theo cấu hình Base Request đang dùng (Quan trọng, Ban QLDA, Mua sắm VPP, P.BT&PTQĐ, P.HCTH):
        luồng duyệt Quản lý trực tiếp → người duyệt tự chọn → điều kiện theo phòng → Giám đốc, duyệt song song, SLA, bộ đếm số phiếu.
        <div class="muted" style="margin-top:6px">Loại đã có cùng tên được giữ nguyên (không tạo trùng, không ghi đè) — có thể bấm nhiều lần.</div></div>`,
      fields: [{ name: 'deactivate_old', label: 'Loại mẫu cũ', type: 'checkbox', checkLabel: 'Ngừng sử dụng các loại mẫu cũ của bản trước (không xóa; đề xuất đã lập vẫn xem, duyệt bình thường)' }],
      onSubmit: (v) => api.post('/requests/types/load-base', { deactivate_old: !!v.deactivate_old }),
    });
    if (!r) return;
    await new Promise((resolve) => {
      modal({
        title: 'Kết quả nạp mẫu', size: 'sm', onClose: resolve,
        body: html`<div class="detail-grid">
          <div class="k">Đã thêm</div><div>${r.created.length ? r.created.join(', ') : html`<span class="muted">Không có (đã nạp trước đó)</span>`}</div>
          <div class="k">Đã có, giữ nguyên</div><div>${r.skipped.length ? r.skipped.join(', ') : '—'}</div>
          ${r.deactivated.length ? html`<div class="k">Ngừng sử dụng</div><div>${r.deactivated.join(', ')}</div>` : ''}
          ${r.warnings.length ? html`<div class="k">Lưu ý</div><div class="text-danger">${r.warnings.map((w) => html`<div>${w}</div>`)}</div>` : ''}</div>`,
        footer: html`<button class="btn primary" data-close>Đóng</button>`,
      });
    });
    reload();
  });
  on(el, 'click', '[data-act=sla]', async () => {
    try {
      const r = await api.post('/requests/sla/check');
      toast(`Có ${r.overdue} bước đang quá hạn, đánh dấu mới ${r.marked}, đã nhắc ${r.reminded} lượt người duyệt`, 'success');
    } catch (e) { toastError(e); }
  });
  on(el, 'click', '[data-act=replace]', () => replaceApproverDialog());
  on(el, 'click', '[data-act=labels]', () => labelsDialog(cats.map((c) => c.name).filter((n) => n !== 'Khác')));
  on(el, 'click', '[data-more]', (e, b) => {
    const t = rows.find((x) => x.id === Number(b.dataset.more));
    dropdownMenu(b, [
      { label: 'Nhân bản loại đề xuất', icon: 'copy', onClick: () => ctx.navigate(`/requests/types/new?copy=${t.id}`) },
      { label: t.is_active ? 'Ngừng sử dụng' : 'Sử dụng lại', icon: t.is_active ? 'lock' : 'unlock', onClick: async () => {
        try { await api.put(`/requests/types/${t.id}`, { is_active: !t.is_active }); toast('Đã cập nhật', 'success'); reload(); } catch (err) { toastError(err); }
      } },
      { label: 'Xem trước biểu mẫu', icon: 'eye', onClick: () => previewForm(t.name, t.fields, { hasTables: meta.hasTables }) },
      { label: 'Mẫu in Word', icon: 'printer', onClick: () => printTemplatesDialog({ title: `Mẫu in Word: ${t.name}`, listUrl: `/requests/types/${t.id}/print-templates`, sampleUrl: `/requests/types/${t.id}/print-templates/sample`, createUrl: `/requests/types/${t.id}/print-templates`, itemUrl: (pid) => `/requests/print-templates/${pid}` }) },
      { sep: true },
      { label: 'Xóa loại đề xuất', icon: 'trash', danger: true, onClick: async () => {
        if (!(await confirmDialog(`Xóa loại đề xuất “${t.name}”? Các đề xuất đã lập vẫn được lưu.`, { danger: true, okText: 'Xóa' }))) return;
        try { await api.del(`/requests/types/${t.id}`); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
      } },
    ]);
  });
}

/** Thay thế người duyệt hàng loạt (quản trị phân hệ): xem trước các đề xuất đang chờ, chuyển sang người khác. */
async function replaceApproverDialog() {
  let seq = 0; let lastFrom = null;
  const res = await formModal({
    title: 'Thay thế người duyệt hàng loạt', size: 'lg', submitText: 'Thay thế',
    intro: html`<div class="small muted">Dùng khi nhân sự nghỉ việc, chuyển công tác: mọi lượt duyệt đang chờ hoặc chưa đến lượt của người này trên các đề xuất
      đang chờ duyệt được chuyển cho người thay thế (giữ nguyên thứ tự, chế độ duyệt của bước). Người thay thế đã có trong bước thì bỏ lượt trùng.</div>`,
    fields: [
      { name: 'from_user_id', label: 'Người cần thay thế', type: 'user', required: true },
      { name: 'to_user_id', label: 'Người thay thế', type: 'user', required: true },
      { name: 'include_types', label: 'Cấu hình loại đề xuất', type: 'checkbox', checkLabel: 'Đồng thời thay trong luồng duyệt của các loại đề xuất (người duyệt cố định, danh sách người được chọn)' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      { name: '_preview', type: 'html', html: html`<div data-rpreview class="small muted">Chọn người cần thay thế để xem các đề xuất bị ảnh hưởng.</div>` },
    ],
    onChange: async (v, form) => {
      const box = $('[data-rpreview]', form.container);
      if (!box || !v.from_user_id || v.from_user_id === lastFrom) return;
      lastFrom = v.from_user_id;
      const my = ++seq;
      let p;
      try { p = await api.get('/requests/replace-approver/preview', { from_user_id: v.from_user_id }); } catch (e) { box.textContent = e.message; return; }
      if (my !== seq) return;
      box.innerHTML = String(html`<div class="card card-body"><div class="bold mb">${p.from_name}: ${p.requests.length} đề xuất đang chờ, ${p.rows} lượt duyệt</div>
        ${p.requests.length ? html`<div style="max-height:200px;overflow:auto">${p.requests.map((x) => html`<div>${x.code || ''} ${x.title} <span class="muted">(bước ${x.steps.join(', ')})</span>${x.current ? html` ${badge('Đang chờ', 'violet')}` : ''}</div>`)}</div>` : ''}
        ${p.types.length ? html`<div style="margin-top:6px">Loại đề xuất có cấu hình người này: ${p.types.map((t) => t.name).join(', ')}</div>` : ''}</div>`);
    },
    onSubmit: async (v) => {
      if (Number(v.from_user_id) === Number(v.to_user_id)) throw new Error('Người thay thế phải khác người cần thay thế');
      if (!(await confirmDialog(`Chuyển các lượt duyệt đang chờ của ${nameOfUser(v.from_user_id)} cho ${nameOfUser(v.to_user_id)}?`, { okText: 'Thay thế' }))) return false;
      return api.post('/requests/replace-approver', { from_user_id: v.from_user_id, to_user_id: v.to_user_id, include_types: !!v.include_types, note: v.note || null });
    },
  });
  if (!res) return;
  modal({
    title: 'Kết quả thay thế người duyệt', size: 'sm',
    body: html`<div class="detail-grid"><div class="k">Đề xuất đã chuyển</div><div>${res.requests.length ? res.requests.map((x) => html`<div><a href="#/requests/${x.id}">${x.code || ''} ${x.title}</a></div>`) : '—'}</div>
      ${res.skipped.length ? html`<div class="k">Bỏ qua</div><div>${res.skipped.map((x) => html`<div>${x.code || ''} ${x.title}: ${x.reason}</div>`)}</div>` : ''}
      ${res.types.length ? html`<div class="k">Loại đề xuất đã sửa</div><div>${res.types.join(', ')}</div>` : ''}</div>`,
    footer: html`<button class="btn primary" data-close>Đóng</button>`,
  });
}

/**
 * Trình thiết kế luồng duyệt: các bước, loại người duyệt (quản lý trực tiếp, cố định, vai trò, người đề xuất tự chọn…),
 * chế độ tuần tự/song song, SLA (giờ làm việc), điều kiện theo trường và theo phòng/tổ người đề xuất, ghi chú cấu hình.
 */
function stepsDesigner(host, initial, { getFields, meta, onChange }) {
  const MULTI = ['users', 'role', 'flexible'];
  const genKey = () => `b${Math.random().toString(16).slice(2, 10)}`;
  let condEditors = [];
  const state = (initial || []).map((s) => ({
    ...s, key: s.key || genKey(), cond: s.cond || null, condition: s.condition ? { ...s.condition } : null,
    dept_condition: s.dept_condition ? { op: s.dept_condition.op || 'in', ids: [...(s.dept_condition.ids || [])] } : null,
    user_ids: [...(s.user_ids || [])], candidates: [...(s.candidates || [])],
    mode: s.mode || (s.approver_type === 'role' ? 'any' : 'sequential'),
  }));
  let pickers = [];
  const sync = () => {
    state.forEach((s, i) => {
      if (condEditors[i]) s.cond = condEditors[i].getValue();
      const p = pickers[i];
      if (!p) return;
      if (s.approver_type === 'user') s.user_id = p.getValue();
      else if (s.approver_type === 'users') s.user_ids = p.getValue();
      else if (s.approver_type === 'flexible' && !s.candidates_all) s.candidates = p.getValue();
    });
  };
  const condValue = (s, f) => {
    const c = s.condition;
    if (f && f.type === 'select') return html`<select data-k="cond_value" style="width:auto"><option value="">— Chọn —</option>${(f.options || []).map((o) => html`<option value="${o}" ${String(c.value) === o ? raw('selected') : ''}>${o}</option>`)}</select>`;
    if (f && f.type === 'checkbox') return html`<select data-k="cond_value" style="width:auto"><option value="1" ${c.value === true || c.value === '1' ? raw('selected') : ''}>Có</option><option value="0" ${c.value === false || c.value === '0' ? raw('selected') : ''}>Không</option></select>`;
    const v = c.value === undefined || c.value === null || c.value === '' ? '' : (f && f.type === 'money' ? fmtNum(Number(String(c.value).replace(/[^\d]/g, '')) || 0) : c.value);
    return html`<input data-k="cond_value" value="${v}" placeholder="${f && f.type === 'money' ? 'VD: 50.000.000' : 'Giá trị'}" style="width:160px">`;
  };
  const deptBox = (s) => {
    const dc = s.dept_condition;
    return html`<div class="row wrap small" style="margin-top:6px"><span class="muted">${icon('users', 'sm')} Điều kiện theo phòng/tổ người đề xuất:</span>
        <select data-k="dept_op" style="width:auto"><option value="">Không áp dụng</option>
          ${Object.entries(meta.deptOps || { in: 'thuộc', not_in: 'không thuộc' }).map(([k, l]) => html`<option value="${k}" ${dc && dc.op === k ? raw('selected') : ''}>Người đề xuất ${l}</option>`)}</select>
        ${dc ? html`<span class="muted">(tính cả phòng/tổ trực thuộc)</span>` : ''}</div>
      ${dc ? html`<div class="checks" style="margin:4px 0 0 18px">${store.depts.map((d) => html`<label class="check"><input type="checkbox" data-k="dept_id" value="${d.id}" ${dc.ids.includes(d.id) ? raw('checked') : ''}> ${d.name}</label>`)}</div>` : ''}`;
  };
  function rowHtml(s, i, condFields) {
    const cf = s.condition ? condFields.find((f) => f.key === s.condition.field) : null;
    const ops = cf && (cf.type === 'select' || cf.type === 'checkbox') ? ['=', '!='] : Object.keys(OPS);
    const t = s.approver_type;
    return html`<div class="card card-body mb" data-si="${i}" style="padding:10px 12px">
      <div class="row wrap"><span class="badge blue">Bước ${i + 1}</span>
        <input data-k="name" value="${s.name || ''}" placeholder="Tên bước, VD: Quản lý trực tiếp" style="flex:2;min-width:220px">
        <select data-k="approver_type" style="width:auto">${Object.entries(meta.approverTypes).map(([k, l]) => html`<option value="${k}" ${t === k ? raw('selected') : ''}>${l}</option>`)}</select>
        <div class="ml-auto row"><button type="button" class="btn xs ghost" data-sd-mv="-1" title="Lên">↑</button><button type="button" class="btn xs ghost" data-sd-mv="1" title="Xuống">↓</button>
          <button type="button" class="btn xs ghost" data-sd-del title="Xóa bước">${icon('trash', 'sm')}</button></div></div>
      ${t === 'direct_manager' ? html`<div class="small muted" style="margin-top:6px">Quản lý trực tiếp khai báo ở tài khoản người đề xuất; chưa khai báo → trưởng phòng/tổ.</div>` : ''}
      ${t === 'user' ? html`<div style="margin-top:6px;max-width:460px" data-sp="${i}"></div>` : ''}
      ${t === 'users' ? html`<div class="small muted" style="margin-top:6px">Những người duyệt (thứ tự chọn = thứ tự duyệt khi tuần tự):</div><div data-sp="${i}"></div>` : ''}
      ${t === 'role' ? html`<div style="margin-top:6px"><select data-k="role" style="width:auto"><option value="">— Chọn vai trò —</option>${meta.roles.map((r) => html`<option value="${r.code}" ${s.role === r.code ? raw('selected') : ''}>${r.name}</option>`)}</select></div>` : ''}
      ${t === 'flexible' ? html`<div class="row wrap small" style="margin-top:6px">
          <label class="check"><input type="checkbox" data-k="candidates_all" ${s.candidates_all ? raw('checked') : ''}> Cho chọn trong toàn bộ nhân sự</label>
          <label class="check"><input type="checkbox" data-k="required" ${s.required ? raw('checked') : ''}> Bắt buộc chọn (bỏ chọn: tùy chọn — không chọn thì bỏ qua bước)</label>
          <label>Chọn tối đa <input type="number" data-k="max" min="1" max="20" value="${s.max || 1}" style="width:70px"> người</label></div>
        ${s.candidates_all ? '' : html`<div class="small muted" style="margin-top:4px">Danh sách người để người đề xuất lựa chọn:</div><div data-sp="${i}"></div>`}` : ''}
      <div class="row wrap small" style="margin-top:6px">
        ${MULTI.includes(t) ? html`<span class="muted">Khi có nhiều người duyệt:</span><select data-k="mode" style="width:auto">${Object.entries(meta.stepModes || {}).map(([k, l]) => html`<option value="${k}" ${s.mode === k ? raw('selected') : ''}>${l}</option>`)}</select>` : ''}
        <span class="muted">${icon('clock', 'sm')} SLA</span><input data-k="sla_hours" type="number" min="0" step="0.5" value="${s.sla_hours || ''}" placeholder="—" style="width:80px">
        <span class="muted">giờ làm việc (để trống: không giới hạn)</span></div>
      <div class="row wrap small" style="margin-top:6px"><span class="muted">${icon('filter', 'sm')} Điều kiện theo trường:</span>
        <select data-k="cond_field" style="width:auto"><option value="">Luôn áp dụng</option>
          ${condFields.map((f) => html`<option value="${f.key}" ${s.condition && s.condition.field === f.key ? raw('selected') : ''}>Khi “${f.label}”</option>`)}
          ${s.condition && s.condition.field && !cf ? html`<option value="${s.condition.field}" selected>${s.condition.field} (không còn trong biểu mẫu)</option>` : ''}</select>
        ${s.condition && s.condition.field ? html`<select data-k="cond_op" style="width:auto">${ops.map((o) => html`<option value="${o}" ${s.condition.op === o ? raw('selected') : ''}>${OPS[o]}</option>`)}</select>${condValue(s, cf)}` : ''}</div>
      ${deptBox(s)}
      <details class="small" style="margin-top:6px" ${s.cond ? raw('open') : ''}><summary style="cursor:pointer">${icon('filter', 'sm')} Điều kiện nâng cao: kết hợp VÀ / HOẶC theo nhóm (trường, công thức, phòng/tổ người đề xuất)</summary>
        <div class="muted" style="margin:4px 0">Bước chỉ áp dụng khi thỏa cả điều kiện ở trên và điều kiện nâng cao. Điều kiện theo trường do người duyệt điền được xét khi đến bước.</div><div data-ct="${i}"></div></details>
      <div class="row wrap small" style="margin-top:6px"><span class="muted">${icon('message', 'sm')} Ghi chú cấu hình:</span>
        <input data-k="note" value="${s.note || ''}" placeholder="VD: cần Phòng HCTH xác nhận" style="flex:1;min-width:220px"></div></div>`;
  }
  function render() {
    sync();
    const condFields = getFields().filter((f) => COND_TYPES.includes(f.type) && f.key && f.label);
    host.innerHTML = String(html`${state.length ? state.map((s, i) => rowHtml(s, i, condFields)) : html`<div class="muted small mb">Chưa có bước duyệt.</div>`}
      <button type="button" class="btn sm" data-sd-add>${icon('plus', 'sm')} Thêm bước duyệt</button>`);
    pickers = [];
    state.forEach((s, i) => {
      const h = $(`[data-sp="${i}"]`, host);
      if (!h) return;
      if (s.approver_type === 'user') pickers[i] = userPicker(h, { value: s.user_id, placeholder: 'Chọn người duyệt…' });
      else if (s.approver_type === 'users') pickers[i] = userPicker(h, { multi: true, value: s.user_ids, placeholder: 'Chọn những người duyệt…' });
      else if (s.approver_type === 'flexible') pickers[i] = userPicker(h, { multi: true, value: s.candidates, placeholder: 'Thêm người vào danh sách lựa chọn…' });
    });
    condEditors = state.map((s, i) => { const h = $(`[data-ct="${i}"]`, host); return h ? condTreeEditor(h, s.cond, { getFields, kinds: ['field', 'expr', 'dept'] }) : null; });
  }
  const idxOf = (t) => Number(t.closest('[data-si]').dataset.si);
  host.addEventListener('input', (e) => {
    const k = e.target.dataset.k; if (!k || !e.target.closest('[data-si]')) return;
    const s = state[idxOf(e.target)];
    if (k === 'name') { s.name = e.target.value; if (onChange) onChange(); } else if (k === 'note') s.note = e.target.value;
    else if (k === 'sla_hours') s.sla_hours = e.target.value;
    else if (k === 'max') s.max = e.target.value;
    else if (k === 'cond_value' && s.condition) s.condition.value = e.target.value;
  });
  host.addEventListener('change', (e) => {
    const k = e.target.dataset.k; if (!k || !e.target.closest('[data-si]')) return;
    const s = state[idxOf(e.target)];
    if (k === 'approver_type') {
      // Lưu giá trị ô chọn người theo loại cũ, rồi bỏ các ô cũ để không đọc nhầm sang loại mới
      sync(); pickers = [];
      s.approver_type = e.target.value;
      if (s.approver_type === 'role') s.mode = 'any';
      else if (s.mode === 'any' && s.approver_type !== 'flexible') s.mode = s.approver_type === 'users' ? 'parallel' : 'sequential';
      render();
    } else if (k === 'role') s.role = e.target.value;
    else if (k === 'mode') s.mode = e.target.value;
    else if (k === 'required') s.required = e.target.checked;
    else if (k === 'candidates_all') { sync(); pickers = []; s.candidates_all = e.target.checked; render(); }
    else if (k === 'max') s.max = e.target.value;
    else if (k === 'sla_hours') s.sla_hours = e.target.value;
    else if (k === 'dept_op') {
      s.dept_condition = e.target.value ? { op: e.target.value, ids: s.dept_condition ? s.dept_condition.ids : [] } : null;
      render();
    } else if (k === 'dept_id' && s.dept_condition) {
      const id = Number(e.target.value);
      s.dept_condition.ids = e.target.checked ? [...new Set([...s.dept_condition.ids, id])] : s.dept_condition.ids.filter((x) => x !== id);
    } else if (k === 'cond_field') {
      const f = getFields().find((x) => x.key === e.target.value);
      s.condition = e.target.value ? { field: e.target.value, op: f && (f.type === 'number' || f.type === 'money') ? '>' : '=', value: f && f.type === 'checkbox' ? '1' : '' } : null;
      render();
    } else if (k === 'cond_op' && s.condition) s.condition.op = e.target.value;
    else if (k === 'cond_value' && s.condition) s.condition.value = e.target.value;
  });
  on(host, 'click', '[data-sd-add]', () => {
    sync(); state.push({ key: genKey(), name: '', approver_type: 'direct_manager', mode: 'sequential', condition: null, cond: null, dept_condition: null, user_ids: [], candidates: [] });
    render(); if (onChange) onChange(); const ins = $$('[data-k=name]', host); if (ins.length) ins[ins.length - 1].focus();
  });
  on(host, 'click', '[data-sd-mv]', (e, b) => {
    sync(); const i = idxOf(b); const j = i + Number(b.dataset.sdMv);
    if (j < 0 || j >= state.length) return;
    [state[i], state[j]] = [state[j], state[i]]; render();
  });
  on(host, 'click', '[data-sd-del]', (e, b) => { sync(); state.splice(idxOf(b), 1); render(); if (onChange) onChange(); });
  render();
  return {
    refresh: render,
    list: () => state.map((s) => ({ key: s.key, name: s.name })),
    getSteps: () => {
      sync();
      return state.map((s) => {
        const o = { name: String(s.name || '').trim(), approver_type: s.approver_type, mode: s.mode || 'sequential' };
        if (s.key) o.key = s.key;
        if (s.approver_type === 'user') o.user_id = s.user_id;
        if (s.approver_type === 'users') o.user_ids = s.user_ids || [];
        if (s.approver_type === 'role') o.role = s.role;
        if (s.approver_type === 'flexible') {
          o.candidates_all = !!s.candidates_all;
          if (!o.candidates_all) o.candidates = s.candidates || [];
          o.required = !!s.required;
          o.max = Number(s.max) || 1;
        }
        const sla = String(s.sla_hours ?? '').trim().replace(',', '.');
        if (sla !== '' && Number(sla) > 0) o.sla_hours = Number(sla);
        if (s.condition && s.condition.field) {
          const f = getFields().find((x) => x.key === s.condition.field);
          let v = s.condition.value;
          if (f && f.type === 'money') v = Number(String(v).replace(/[^\d]/g, ''));
          else if (f && f.type === 'number') v = Number(String(v).replace(',', '.'));
          else if (f && f.type === 'checkbox') v = v === true || v === '1';
          o.condition = { field: s.condition.field, op: s.condition.op, value: v };
        }
        if (s.dept_condition) o.dept_condition = { op: s.dept_condition.op, ids: [...s.dept_condition.ids] };
        if (s.cond) o.cond = s.cond;
        if (s.note && String(s.note).trim()) o.note = String(s.note).trim();
        return o;
      });
    },
  };
}

/** Kiểm tra cấu hình bước trước khi lưu — trả về thông báo lỗi hoặc null. */
function checkSteps(st) {
  for (let i = 0; i < st.length; i++) {
    const s = st[i]; const n = `Bước ${i + 1}${s.name ? ` “${s.name}”` : ''}`;
    if (!s.name) return `${n}: cần nhập tên bước`;
    if (s.approver_type === 'user' && !s.user_id) return `${n}: cần chọn người duyệt`;
    if (s.approver_type === 'users' && !(s.user_ids || []).length) return `${n}: cần chọn ít nhất một người duyệt`;
    if (s.approver_type === 'role' && !s.role) return `${n}: cần chọn vai trò`;
    if (s.approver_type === 'flexible') {
      if (!s.candidates_all && !(s.candidates || []).length) return `${n}: cần chọn danh sách người để người đề xuất lựa chọn (hoặc chọn “toàn bộ nhân sự”)`;
      if (!(s.max >= 1 && s.max <= 20)) return `${n}: số người chọn tối đa từ 1 đến 20`;
    }
    if (s.dept_condition && !s.dept_condition.ids.length) return `${n}: điều kiện theo phòng/tổ cần chọn ít nhất một phòng/tổ`;
    if (s.sla_hours !== undefined && !(s.sla_hours > 0 && s.sla_hours <= 2000)) return `${n}: SLA phải từ 0 đến 2000 giờ`;
  }
  return null;
}

/** Người theo dõi theo điều kiện: các quy tắc { cond, user_ids }. */
function condFollowersEditor(host, initial, { getFields }) {
  let rules = (initial || []).map((r) => ({ cond: r.cond || null, user_ids: [...(r.user_ids || [])] }));
  let eds = [];
  const sync = () => eds.forEach((e, i) => { if (e && rules[i]) { rules[i].cond = e.ct.getValue(); rules[i].user_ids = e.up.getValue(); } });
  function render() {
    host.innerHTML = String(html`${rules.length ? '' : html`<div class="small muted mb">Chưa có quy tắc. VD: khi “Số tiền dự trù” lớn hơn 50.000.000 đồng thì thêm Phụ trách kế toán theo dõi.</div>`}
      ${rules.map((r, i) => html`<div class="card card-body mb" data-cf="${i}" style="padding:8px 10px"><div class="row"><b class="small">Quy tắc ${i + 1}</b>
        <button type="button" class="btn xs ghost ml-auto" data-cf-del="${i}">${icon('trash', 'sm')} Bỏ quy tắc</button></div>
        <div class="small muted">Khi thỏa điều kiện:</div><div data-cf-cond="${i}"></div><div class="small muted" style="margin-top:6px">thì thêm người theo dõi:</div><div data-cf-users="${i}"></div></div>`)}
      <button type="button" class="btn xs" data-cf-add>${icon('plus', 'sm')} Thêm quy tắc</button>`);
    eds = rules.map((r, i) => ({
      ct: condTreeEditor($(`[data-cf-cond="${i}"]`, host), r.cond, { getFields, kinds: ['field', 'expr', 'dept'] }),
      up: userPicker($(`[data-cf-users="${i}"]`, host), { multi: true, value: r.user_ids, placeholder: 'Chọn người theo dõi…' }),
    }));
  }
  on(host, 'click', '[data-cf-add]', () => { sync(); rules.push({ cond: null, user_ids: [] }); render(); });
  on(host, 'click', '[data-cf-del]', (e, b) => { sync(); rules.splice(Number(b.dataset.cfDel), 1); render(); });
  render();
  return {
    refresh: () => { sync(); render(); },
    getValue: () => { sync(); return rules.filter((r) => r.user_ids.length).map((r) => ({ cond: r.cond, user_ids: r.user_ids })); },
    validate: () => { sync(); const bad = rules.findIndex((r) => !r.user_ids.length || !r.cond); return bad >= 0 ? `Quy tắc người theo dõi thứ ${bad + 1}: cần chọn điều kiện và người theo dõi` : null; },
  };
}

async function typeEditPage(el, ctx) {
  loadCss('/css/m-requests.css');
  const meta = await getMeta();
  if (!meta.canManageTypes) { el.innerHTML = String(html`<div class="card">${empty('Bạn không có quyền quản lý loại đề xuất', 'lock')}</div>`); return; }
  const isNew = ctx.params.id === 'new';
  let t = {
    name: '', group_name: '', description: '', is_active: 1, fields: [], default_followers: [],
    steps: [{ name: 'Quản lý trực tiếp', approver_type: 'direct_manager' }, { name: 'Giám đốc phê duyệt', approver_type: 'director' }],
    counter_enabled: 0, counter_pattern: '', counter_start: 1, counter_value: 0, attach_label: '', attach_required: 0,
  };
  if (!isNew) t = await api.get(`/requests/types/${ctx.params.id}`);
  else if (ctx.query.copy) { const c = await api.get(`/requests/types/${ctx.query.copy}`); t = { ...c, id: undefined, name: `${c.name} (bản sao)`, counter_value: 0 }; }
  const all = await api.get('/requests/types', { all: '1' });
  const groups = [...new Set(all.map((x) => x.group_name).filter(Boolean))];
  ctx.setTitle(isNew ? 'Thêm loại đề xuất' : `Thiết kế: ${t.name}`);
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/requests">Đề xuất – Phê duyệt</a> › <a href="#/requests/types">Loại đề xuất</a>`,
    title: isNew ? 'Thêm loại đề xuất' : `Thiết kế loại đề xuất: ${t.name}`,
    sub: 'Thiết kế biểu mẫu nhập liệu, luồng phê duyệt nhiều bước, bộ đếm số phiếu',
    actions: html`<button class="btn" data-act="preview">${icon('eye', 'sm')} Xem trước biểu mẫu</button>
      ${isNew ? '' : html`<button class="btn" data-act="print-tpls">${icon('printer', 'sm')} Mẫu in Word</button>`}
      <a class="btn" href="#/requests/types">Hủy</a><button class="btn primary" data-act="save">${icon('check', 'sm')} Lưu</button>`,
  })}
  <div class="stack">
    <div class="card"><div class="card-head">${icon('settings', 'sm')}<h3>Thông tin chung</h3></div><div class="card-body" data-general></div></div>
    <div class="card"><div class="card-head">${icon('file-text', 'sm')}<h3>Biểu mẫu nhập liệu</h3></div><div class="card-body">
      <div class="small muted mb">Ngoài các trường dưới đây, mọi đề xuất luôn có Tiêu đề, Mức độ khẩn, Người theo dõi và Tài liệu đính kèm.</div><div data-fields></div></div></div>
    <div class="card"><div class="card-head">${icon('git-merge', 'sm')}<h3>Luồng phê duyệt</h3></div><div class="card-body">
      <div class="small muted mb">Các bước thực hiện lần lượt. Khi gửi, hệ thống xác định người duyệt từng bước: bỏ bước có điều kiện không thỏa
        (theo giá trị trường hoặc theo phòng/tổ người đề xuất), bỏ người duyệt trùng người đề xuất, bỏ bước trùng người duyệt bước liền trước;
        bước “người đề xuất tự chọn” tùy chọn mà không chọn ai thì bỏ qua; bước tự động không xác định được người duyệt thì chuyển Giám đốc.
        Bước có nhiều người duyệt: tuần tự (lần lượt), song song (cùng nhận, phải đồng ý hết) hoặc một người bất kỳ. SLA tính theo giờ làm việc;
        quá SLA hệ thống đánh dấu quá hạn và nhắc người duyệt.</div>
      <div data-steps></div></div></div>
    <div class="card"><div class="card-head">${icon('eye', 'sm')}<h3>Người theo dõi theo điều kiện</h3></div><div class="card-body">
      <div class="small muted mb">Khi gửi đề xuất, hệ thống thêm người theo dõi theo các quy tắc dưới đây (ngoài người theo dõi mặc định và người theo dõi do người đề xuất chọn).</div><div data-condf></div></div></div>
  </div>`);
  const general = renderFields($('[data-general]', el), [
    { name: 'name', label: 'Tên loại đề xuất', required: true, maxlength: 200 },
    { name: 'group_name', label: 'Danh mục', placeholder: 'VD: Ban QLDA, P.HCTH, Quan trọng' },
    { name: 'description', label: 'Mô tả, hướng dẫn', type: 'textarea', rows: 2 },
    { name: 'default_followers', label: 'Người theo dõi mặc định', type: 'users' },
    { name: 'is_active', label: 'Trạng thái', type: 'checkbox', checkLabel: 'Đang sử dụng (cho phép lập đề xuất)' },
    { type: 'section', label: 'Bộ đếm số phiếu' },
    { name: 'counter_enabled', label: 'Bộ đếm', type: 'checkbox', checkLabel: 'Cấp số phiếu khi gửi đề xuất' },
    { name: 'counter_pattern', label: 'Mẫu số phiếu', placeholder: meta.counterDefault, maxlength: 100,
      help: 'Dùng {counter} (số thứ tự), {day}, {month}, {year} (ngày gửi). VD: {counter}/{day}-{month}-{year} → 35/30-11-2026' },
    { name: 'counter_start', label: 'Số bắt đầu', type: 'number', min: 1,
      help: `Số cấp tiếp theo = số lớn hơn giữa (số đã cấp gần nhất + 1) và số bắt đầu. Đã cấp gần nhất: ${t.counter_value || 0}` },
    { type: 'section', label: 'Tài liệu đính kèm' },
    { name: 'attach_label', label: 'Nhãn mục tài liệu đính kèm', placeholder: 'VD: Văn bản, File danh sách VPP', maxlength: 200 },
    { name: 'attach_required', label: 'Bắt buộc', type: 'checkbox', checkLabel: 'Bắt buộc có tệp đính kèm khi gửi' },
    { type: 'section', label: 'Thời hạn xử lý, in phiếu' },
    { name: 'sla_editable', label: 'SLA', type: 'checkbox', checkLabel: 'Cho phép người đề xuất đặt lại SLA (số giờ) từng bước khi lập đề xuất' },
    { name: 'print_approved_only', label: 'In phiếu', type: 'checkbox', checkLabel: 'Chỉ cho in phiếu (kể cả mẫu Word) sau khi đề xuất được phê duyệt' },
    { type: 'section', label: 'Phạm vi sử dụng' },
    { type: 'html', html: html`<div class="small muted">Để trống cả ba mục: mọi người được lập đề xuất loại này. Chọn ít nhất một mục: chỉ người thuộc danh sách người,
      hoặc thuộc phòng/tổ đã chọn (kể cả phòng/tổ trực thuộc), hoặc có vai trò đã chọn mới được lập đề xuất.</div>` },
    { name: 'allow_users', label: 'Người được sử dụng', type: 'users' },
    { name: 'allow_depts', label: 'Phòng/tổ được sử dụng', type: 'checks', options: store.depts.map((d) => ({ value: d.id, label: d.name })) },
    { name: 'allow_roles', label: 'Vai trò được sử dụng', type: 'checks', options: (meta.roles || []).filter((r) => r.code !== 'admin').map((r) => ({ value: r.code, label: r.name })) },
  ], {
    ...t, is_active: !!t.is_active, counter_enabled: !!t.counter_enabled, attach_required: !!t.attach_required, sla_editable: !!t.sla_editable, print_approved_only: !!t.print_approved_only,
    counter_pattern: t.counter_pattern || '', counter_start: t.counter_start || 1, attach_label: t.attach_label || '',
    allow_users: t.allow_users || [], allow_depts: t.allow_depts || [], allow_roles: t.allow_roles || [],
  });
  const gi = $('[name=group_name]', el);
  if (gi) {
    gi.setAttribute('list', 'req-groups');
    gi.insertAdjacentHTML('afterend', String(html`<datalist id="req-groups">${groups.map((g) => html`<option value="${g}">`)}</datalist>`));
  }
  let steps = null; let fd = null; let condF = null;
  const refreshFields = debounce(() => { if (fd) fd.refresh(); }, 600);
  fd = fieldDesigner($('[data-fields]', el), t.fields, { meta, getSteps: () => (steps ? steps.list() : (t.steps || [])), onChange: () => { if (steps) steps.refresh(); if (condF) condF.refresh(); } });
  steps = stepsDesigner($('[data-steps]', el), t.steps, { getFields: fd.getFields, meta, onChange: refreshFields });
  condF = condFollowersEditor($('[data-condf]', el), t.cond_followers || [], { getFields: fd.getFields });
  on(el, 'click', '[data-act=preview]', () => previewForm(general.getValues().name, fd.getFields(), { hasTables: meta.hasTables }));
  on(el, 'click', '[data-act=print-tpls]', () => printTemplatesDialog({ title: `Mẫu in Word: ${t.name}`, listUrl: `/requests/types/${t.id}/print-templates`, sampleUrl: `/requests/types/${t.id}/print-templates/sample`, createUrl: `/requests/types/${t.id}/print-templates`, itemUrl: (pid) => `/requests/print-templates/${pid}` }));
  on(el, 'click', '[data-act=save]', async (e, b) => {
    const g = general.validate();
    if (!g) { toast('Vui lòng nhập tên loại đề xuất', 'warning'); return; }
    const err = fd.validate();
    if (err) { toast(err, 'warning'); return; }
    const st = steps.getSteps();
    if (!st.length) { toast('Luồng duyệt cần ít nhất một bước', 'warning'); return; }
    const bad = checkSteps(st);
    if (bad) { toast(bad, 'warning'); return; }
    if (g.counter_pattern && !g.counter_pattern.includes('{counter}')) { toast('Mẫu số phiếu phải chứa {counter}', 'warning'); return; }
    const cfErr = condF.validate();
    if (cfErr) { toast(cfErr, 'warning'); return; }
    const body = {
      ...g, is_active: !!g.is_active, counter_enabled: !!g.counter_enabled, attach_required: !!g.attach_required,
      sla_editable: !!g.sla_editable, print_approved_only: !!g.print_approved_only, cond_followers: condF.getValue(),
      counter_start: Number(g.counter_start) || 1, fields: fd.getFields(), steps: st,
      allow_users: g.allow_users || [], allow_depts: (g.allow_depts || []).map(Number), allow_roles: g.allow_roles || [],
    };
    b.disabled = true;
    try {
      if (isNew) await api.post('/requests/types', body); else await api.put(`/requests/types/${t.id}`, body);
      toast('Đã lưu loại đề xuất', 'success');
      ctx.navigate('/requests/types');
    } catch (err2) { toastError(err2); b.disabled = false; }
  });
}

// =====================================================================================================================
// Thống kê
// =====================================================================================================================
async function reportPage(el, ctx) {
  loadCss('/css/m-requests.css');
  ctx.setTitle('Thống kê đề xuất');
  const meta = await getMeta();
  const from = ctx.query.from || `${todayStr().slice(0, 4)}-01-01`;
  const to = ctx.query.to || todayStr();
  const dept = ctx.query.department_id || '';
  const [d, sla] = await Promise.all([
    api.get('/requests/report', { from, to, department_id: dept }),
    api.get('/requests/report/sla', { from, to, department_id: dept }).catch(() => null),
  ]);
  const T = d.totals;
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const rateCell = (r) => (r === null || r === undefined ? html`<span class="muted">—</span>`
    : html`<div style="min-width:120px">${progressBar(r, r >= 90 ? 'green' : r >= 70 ? '' : 'red')}<div class="small ${r < 70 ? 'text-danger' : 'muted'}">${fmtNum(r, 1)}%</div></div>`);
  const slaHtml = sla ? html`<div class="card mt"><div class="card-head">${icon('clock', 'sm')}<h3>Tỷ lệ duyệt đúng hạn theo SLA</h3>
      <div class="actions"><button class="btn sm" data-act="sla-csv-group">${icon('download', 'sm')} Excel theo nhóm</button><button class="btn sm" data-act="sla-csv-type">${icon('download', 'sm')} Excel theo loại</button><button class="btn sm" data-act="sla-csv-appr">${icon('download', 'sm')} Excel theo người duyệt</button></div></div>
    <div class="card-body">
      <div class="small muted mb">Chỉ tính các bước có cấu hình SLA: bước đúng hạn khi có kết quả (duyệt, từ chối, trả lại) trước hạn xử lý.
        Toàn kỳ: ${sla.totals.on_time} đúng hạn, ${sla.totals.late} trễ hạn${sla.totals.rate !== null ? `, tỷ lệ ${fmtNum(sla.totals.rate, 1)}%` : ''}, ${sla.totals.pending_overdue} bước đang quá hạn.</div>
      ${(sla.by_group || []).length ? html`<div class="section-title mb">Tỷ lệ quá hạn theo nhóm đề xuất</div><div class="table-wrap mb"><table class="table"><thead><tr><th>Nhóm đề xuất</th><th class="num">Đề xuất đã gửi</th>
        <th class="num">Có bước quá hạn</th><th>Tỷ lệ đề xuất quá hạn</th><th class="num">Bước có SLA</th><th class="num">Trễ hạn</th><th class="num">Đang quá hạn</th><th>Tỷ lệ bước đúng hạn</th></tr></thead><tbody>
        ${sla.by_group.map((r) => html`<tr><td class="bold">${r.group_name}</td><td class="num">${r.requests}</td><td class="num ${r.overdue_requests ? 'text-danger' : ''}">${r.overdue_requests}</td>
          <td>${r.overdue_pct === null ? html`<span class="muted">—</span>` : html`<div style="min-width:120px">${progressBar(r.overdue_pct, r.overdue_pct > 20 ? 'red' : '')}<div class="small muted">${fmtNum(r.overdue_pct, 1)}%</div></div>`}</td>
          <td class="num">${r.sla_steps}</td><td class="num">${r.late}</td><td class="num ${r.pending_overdue ? 'text-danger bold' : ''}">${r.pending_overdue}</td><td>${rateCell(r.rate)}</td></tr>`)}</tbody></table></div>` : ''}
      ${sla.by_type.length ? html`<div class="section-title mb">Theo loại đề xuất</div><div class="table-wrap mb"><table class="table"><thead><tr><th>Loại đề xuất</th><th class="num">Bước có SLA</th><th class="num">Đúng hạn</th><th class="num">Trễ hạn</th>
        <th>Tỷ lệ đúng hạn</th><th class="num">Đang chờ</th><th class="num">Đang quá hạn</th></tr></thead><tbody>
        ${sla.by_type.map((r) => html`<tr><td class="bold">${r.type_name}</td><td class="num">${r.sla_steps}</td><td class="num">${r.on_time}</td><td class="num ${r.late ? 'text-danger' : ''}">${r.late}</td>
          <td>${rateCell(r.rate)}</td><td class="num">${r.pending}</td><td class="num ${r.pending_overdue ? 'text-danger bold' : ''}">${r.pending_overdue}</td></tr>`)}</tbody></table></div>`
    : html`<div class="muted small mb">Chưa có loại đề xuất nào cấu hình SLA trong kỳ.</div>`}
      ${sla.by_approver.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Người duyệt</th><th class="num">Lượt đã xử lý</th><th class="num">Có SLA</th>
        <th class="num">Đúng hạn</th><th class="num">Trễ hạn</th><th>Tỷ lệ đúng hạn</th><th class="num">SLA TB</th><th class="num">Phản hồi TB</th><th class="num">Trễ TB so với SLA</th><th class="num">Ủy quyền xử lý thay</th><th class="num">Đang chờ</th><th class="num">Đang quá hạn</th></tr></thead><tbody>
        ${sla.by_approver.map((r) => html`<tr><td>${userCell(r.user_id)}</td><td class="num">${r.actions}</td><td class="num">${r.sla_actions}</td><td class="num">${r.on_time}</td>
          <td class="num ${r.late ? 'text-danger' : ''}">${r.late}</td><td>${rateCell(r.rate)}</td><td class="num nowrap">${fmtHours(r.avg_sla_hours)}</td>
          <td class="num nowrap">${fmtHours(r.avg_hours)}</td><td class="num nowrap ${r.avg_late_hours ? 'text-danger' : ''}">${r.avg_late_hours ? fmtHours(r.avg_late_hours) : '—'}</td><td class="num">${r.delegated || ''}</td><td class="num">${r.pending}</td><td class="num ${r.pending_overdue ? 'text-danger bold' : ''}">${r.pending_overdue}</td></tr>`)}</tbody></table></div>` : ''}
      <p class="small muted mt">Theo người duyệt: tính cho người được giao lượt duyệt; lượt do người được ủy quyền xử lý thay vẫn tính cho người giao. Thời gian phản hồi tính từ khi bước bắt đầu đến khi xử lý.</p>
    </div></div>` : '';
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/requests">Đề xuất – Phê duyệt</a>`, title: 'Thống kê đề xuất',
    sub: meta.canViewAll ? 'Toàn cơ quan' : (store.me.managedDeptIds.length ? 'Các đề xuất của phòng bạn quản lý và đề xuất bạn liên quan' : 'Các đề xuất bạn liên quan'),
    actions: html`<button class="btn" data-act="csv">${icon('download', 'sm')} Xuất Excel</button><button class="btn" data-act="print">${icon('printer', 'sm')} In</button>`,
  })}
  <div class="filters"><label>Từ <input type="date" value="${from}" data-f="from"></label><label>Đến <input type="date" value="${to}" data-f="to"></label>
    ${meta.canViewAll || store.me.managedDeptIds.length > 1 ? html`<select data-f="department_id"><option value="">Mọi phòng</option>${store.depts.map((x) => html`<option value="${x.id}" ${String(x.id) === dept ? raw('selected') : ''}>${x.name}</option>`)}</select>` : ''}</div>
  <div class="grid c4 mb">
    <div class="card stat"><div class="ic">${icon('send')}</div><div><div class="val">${T.total}</div><div class="lbl">Tổng số đề xuất đã gửi</div></div></div>
    <div class="card stat tone-violet"><div class="ic">${icon('clock')}</div><div><div class="val">${T.pending}</div><div class="lbl">Đang chờ duyệt</div></div></div>
    <div class="card stat tone-green"><div class="ic">${icon('check')}</div><div><div class="val">${T.approved}</div><div class="lbl">Đã duyệt (${pct(T.approved, T.total)}%)</div></div></div>
    <div class="card stat tone-red"><div class="ic">${icon('x')}</div><div><div class="val">${T.rejected + T.returned}</div><div class="lbl">Từ chối ${T.rejected}, Trả lại ${T.returned}</div></div></div></div>
  ${d.by_type.length ? html`<div class="table-wrap mb"><table class="table"><thead><tr><th>Loại đề xuất</th><th class="num">Tổng</th><th class="num">Chờ duyệt</th><th class="num">Đã duyệt</th><th class="num">Từ chối</th>
    <th class="num">Trả lại</th><th class="num">Đã hủy</th><th>Tỷ lệ duyệt</th><th class="num">TG xử lý TB</th></tr></thead><tbody>
    ${d.by_type.map((r) => html`<tr class="clickable" data-type="${r.type_id}"><td class="bold">${r.type_name}</td><td class="num">${r.total}</td><td class="num">${r.pending}</td><td class="num">${r.approved}</td>
      <td class="num">${r.rejected}</td><td class="num">${r.returned}</td><td class="num">${r.cancelled}</td>
      <td style="min-width:140px">${progressBar(pct(r.approved, r.total), 'green')}<div class="small muted">${pct(r.approved, r.total)}%</div></td><td class="num nowrap">${fmtHours(r.avg_hours)}</td></tr>`)}
  </tbody></table></div>
  <div class="card"><div class="card-head">${icon('pie-chart', 'sm')}<h3>Theo trạng thái</h3></div><div class="card-body">
    ${Object.entries(STATUS).filter(([k]) => k !== 'draft').map(([k, [l, c]]) => html`<div class="bar-row"><span>${badge(l, c)}</span>${progressBar(pct(T[k], T.total), c === 'red' ? 'red' : c === 'green' ? 'green' : '')}<span class="num">${T[k]}</span></div>`)}</div></div>`
    : html`<div class="card">${empty('Chưa có đề xuất nào trong kỳ', 'bar-chart')}</div>`}
  <p class="small muted mt">Thời gian xử lý trung bình tính từ lúc gửi đến khi có kết quả (đã duyệt / từ chối), gồm cả ngày nghỉ.</p>
  ${slaHtml}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-act=csv]', () => download(`/api/requests/report${qs({ from, to, department_id: dept, format: 'xlsx' })}`));
  on(el, 'click', '[data-act=sla-csv-type]', () => download(`/api/requests/report/sla${qs({ from, to, department_id: dept, format: 'xlsx' })}`));
  on(el, 'click', '[data-act=sla-csv-appr]', () => download(`/api/requests/report/sla${qs({ from, to, department_id: dept, format: 'xlsx', by: 'approver' })}`));
  on(el, 'click', '[data-act=sla-csv-group]', () => download(`/api/requests/report/sla${qs({ from, to, department_id: dept, format: 'xlsx', by: 'group' })}`));
  on(el, 'click', '[data-act=print]', () => window.print());
  const listScope = meta.canViewAll ? 'all' : (store.me.managedDeptIds.length ? 'dept' : 'mine');
  on(el, 'click', '[data-type]', (e, t) => ctx.navigate(`/requests${qs({ scope: listScope, type_id: t.dataset.type, from, to })}`));
}

export default {
  routes: [
    { path: '/requests', render: listPage },
    { path: '/requests/report', render: reportPage },
    { path: '/requests/types', render: typesPage },
    { path: '/requests/types/:id', render: typeEditPage },
    { path: '/requests/:id', render: detailPage },
  ],
};
