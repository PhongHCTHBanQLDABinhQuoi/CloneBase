// Thư viện giao diện dùng chung: dựng HTML an toàn (tự thoát ký tự), biểu tượng, định dạng ngày,
// hộp thoại, biểu mẫu động, thông báo nổi, menu thả xuống, phân trang.
import { store } from './store.js';

// ---------------------------------------------------------------- HTML an toàn
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
/** Đánh dấu chuỗi là HTML tin cậy (KHÔNG dùng cho dữ liệu người dùng nhập). */
export const raw = (s) => new Safe(String(s ?? ''));
function part(v) {
  if (v === null || v === undefined || v === false) return '';
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(part).join('');
  return esc(v);
}
/** Template literal tự thoát giá trị chèn vào: html`<b>${ten}</b>` */
export function html(strings, ...vals) {
  let out = '';
  for (let i = 0; i < strings.length; i++) { out += strings[i]; if (i < vals.length) out += part(vals[i]); }
  return new Safe(out);
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
/** Gắn sự kiện ủy quyền: on(el, 'click', '[data-act=save]', (e, target) => ...) */
export function on(root, event, selector, handler) {
  root.addEventListener(event, (e) => {
    const t = e.target.closest(selector);
    if (t && root.contains(t)) handler(e, t);
  });
}
export function setHTML(el, h) { el.innerHTML = String(h); return el; }
/** Tạo phần tử DOM từ html``. */
export function el(h) { const t = document.createElement('template'); t.innerHTML = String(h).trim(); return t.content.firstElementChild; }

/** Chuyển văn bản thường thành HTML: thoát ký tự, xuống dòng, tự nhận liên kết http(s). */
export function textToHtml(s) {
  const e = esc(s || '');
  return raw(e.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/(^|\s)@([a-z0-9_.]+)/gi, '$1<b class="mention">@$2</b>'));
}

// ---------------------------------------------------------------- Biểu tượng (nét, 24x24)
const ICONS = {
  home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  'user-check': '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><polyline points="17 11 19 13 23 9"/>',
  settings: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
  'check-square': '<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
  'file-text': '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/>',
  file: '<path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/>',
  inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  paperclip: '<path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
  message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  'log-out': '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  alert: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  'chevron-right': '<polyline points="9 18 15 12 9 6"/>', 'chevron-left': '<polyline points="15 18 9 12 15 6"/>',
  'chevron-down': '<polyline points="6 9 12 15 18 9"/>', 'chevron-up': '<polyline points="18 15 12 9 6 15"/>',
  'arrow-up': '<line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/>',
  'arrow-down': '<line x1="12" y1="5" x2="12" y2="19"/><polyline points="19 12 12 19 5 12"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  grid: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>',
  layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
  workflow: '<line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
  award: '<circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/>',
  'bar-chart': '<line x1="12" y1="20" x2="12" y2="10"/><line x1="18" y1="20" x2="18" y2="4"/><line x1="6" y1="20" x2="6" y2="16"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>',
  activity: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
  briefcase: '<rect x="2" y="7" width="20" height="14" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
  umbrella: '<path d="M23 12a11.05 11.05 0 0 0-22 0zm-5 7a3 3 0 0 1-6 0v-7"/>',
  rss: '<path d="M4 11a9 9 0 0 1 9 9"/><path d="M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1"/>',
  'thumbs-up': '<path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  unlock: '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
  key: '<path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/>',
  refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
  filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
  columns: '<path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7m0-18H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h7m0-18v18"/>',
  printer: '<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  menu: '<line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/>',
  'external-link': '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
  archive: '<polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/>',
  target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  'map-pin': '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
  car: '<path d="M4 16V12l2.2-5.1A2 2 0 0 1 8 5.7h8a2 2 0 0 1 1.8 1.2L20 12v4a1 1 0 0 1-1 1h-1M6 17H5a1 1 0 0 1-1-1"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="9" y1="17" x2="15" y2="17"/><circle cx="7.5" cy="17" r="1.6"/><circle cx="16.5" cy="17" r="1.6"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  'arrow-right': '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
  'arrow-left': '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
  undo: '<polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>',
  'pie-chart': '<path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/>',
  hash: '<line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/>',
  mail: '<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  clipboard: '<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  pin: '<line x1="12" y1="17" x2="12" y2="22"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24z"/>',
  'git-merge': '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M6 21V9a9 9 0 0 0 9 9"/>',
  smartphone: '<rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
};
export const icon = (name, cls = '') => raw(`<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ICONS.grid}</svg>`);

// ---------------------------------------------------------------- Ngày giờ, số
const pad = (n) => String(n).padStart(2, '0');
export function parseDate(s) {
  if (!s) return null;
  if (s instanceof Date) return s;
  const str = String(s);
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) { const [y, m, d] = str.split('-').map(Number); return new Date(y, m - 1, d); }
  const d = new Date(str.replace(' ', 'T'));
  return isNaN(d) ? null : d;
}
export function fmtDate(s) { const d = parseDate(s); return d ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : ''; }
export function fmtTime(s) { const d = parseDate(s); return d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : ''; }
export function fmtDateTime(s) {
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return fmtDate(s);
  const d = parseDate(s); return d ? `${fmtTime(d)} ${fmtDate(d)}` : '';
}
export function relTime(s) {
  const d = parseDate(s); if (!d) return '';
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return 'vừa xong';
  if (diff < 3600) return `${Math.floor(diff / 60)} phút trước`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`;
  if (diff < 172800) return `hôm qua ${fmtTime(d)}`;
  return fmtDateTime(d);
}
export const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayStr = () => ymd(new Date());
export function addDays(s, n) { const d = parseDate(s) || new Date(); d.setDate(d.getDate() + n); return ymd(d); }
export function toInputDateTime(s) { const d = parseDate(s); return d ? `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}` : ''; }
export const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
export function fmtNum(n, digits = 0) { if (n === null || n === undefined || n === '') return ''; return Number(n).toLocaleString('vi-VN', { maximumFractionDigits: digits, minimumFractionDigits: 0 }); }
export function fmtSize(b) { if (!b) return '0 B'; const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (b >= 1024 && i < 3) { b /= 1024; i++; } return `${b.toFixed(i ? 1 : 0)} ${u[i]}`; }
/** Số ngày còn lại tới hạn (âm = quá hạn). */
export function daysLeft(due) { const d = parseDate(due); if (!d) return null; const t = new Date(); t.setHours(0, 0, 0, 0); const x = new Date(d); x.setHours(0, 0, 0, 0); return Math.round((x - t) / 86400000); }
export function unaccent(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase(); }
export function debounce(fn, ms = 300) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

// ---------------------------------------------------------------- Người dùng
const PALETTE = ['#2563eb', '#0891b2', '#059669', '#65a30d', '#d97706', '#dc2626', '#db2777', '#7c3aed', '#4f46e5', '#0d9488'];
export function initials(name) {
  const p = String(name || '?').trim().split(/\s+/);
  return (p.length > 1 ? p[p.length - 2][0] + p[p.length - 1][0] : p[0].slice(0, 2)).toUpperCase();
}
function colorOf(name) { let h = 0; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; }
/** Đường dẫn ảnh đại diện của người dùng (nếu đã tải ảnh lên), chỉ nhận đường dẫn nội bộ /api/avatars/. */
function avatarSrc(u, name) {
  let url = u.avatar_url;
  if (url === undefined && Number.isInteger(u.id)) {
    const s = store.user(u.id);
    if (s && s.full_name === name) url = s.avatar_url; // đối tượng có id người dùng nhưng thiếu avatar_url
  }
  return typeof url === 'string' && url.startsWith('/api/avatars/') ? url : null;
}
/** Ảnh đại diện: nhận đối tượng người dùng hoặc id. Có ảnh thì hiện ảnh, không có (hoặc ảnh lỗi) thì hiện chữ viết tắt. */
export function avatar(u, size = '') {
  if (typeof u === 'number' || typeof u === 'string') u = store.user(u) || { full_name: '?' };
  if (!u) u = { full_name: '?' };
  const name = u.full_name || u.name || u.user_name || '?';
  const color = /^#[0-9a-f]{3,8}$/i.test(u.avatar_color || '') ? u.avatar_color : colorOf(name);
  const src = avatarSrc(u, name);
  if (src) return html`<span class="avatar photo ${size}" style="background:${color}" title="${name}">${initials(name)}<img src="${src}" alt="" decoding="async" data-avatar-img></span>`;
  return html`<span class="avatar ${size}" style="background:${color}" title="${name}">${initials(name)}</span>`;
}
// Ảnh đại diện tải lỗi (đã xóa, mất tệp) → gỡ ảnh, giữ chữ viết tắt bên dưới (không dùng onerror nội tuyến vì CSP)
if (typeof document !== 'undefined') {
  document.addEventListener('error', (e) => {
    const t = e.target;
    if (t && t.tagName === 'IMG' && t.hasAttribute('data-avatar-img')) t.remove();
  }, true);
}
export function userCell(u, sub) {
  if (typeof u === 'number' || typeof u === 'string') u = store.user(u);
  if (!u) return html`<span class="muted">—</span>`;
  return html`<span class="user-cell">${avatar(u, 'sm')}<span class="ellipsis">${u.full_name}${sub ? html`<div class="small muted">${sub}</div>` : ''}</span></span>`;
}
export function avatars(ids, max = 5) {
  ids = (ids || []).filter(Boolean);
  const more = ids.length - max;
  return html`<span class="avatars">${ids.slice(0, max).map((id) => avatar(id, 'sm'))}${more > 0 ? html`<span class="avatar sm" style="background:#94a3b8">+${more}</span>` : ''}</span>`;
}
export const userName = (id) => (store.user(id) || {}).full_name || '';

// ---------------------------------------------------------------- Nhãn
export const badge = (text, color = 'gray') => html`<span class="badge ${color}">${text}</span>`;
/** map: { giaTri: ['Nhãn', 'màu'] } */
export function statusBadge(map, value) { const m = map[value] || [value || '—', 'gray']; return badge(m[0], m[1]); }

// ---------------------------------------------------------------- Thông báo nổi
export function toast(msg, type = 'info', ms = 3800) {
  const root = document.getElementById('toast-root');
  const t = el(html`<div class="toast ${type}">${msg}</div>`);
  root.appendChild(t);
  const close = () => t.remove();
  t.addEventListener('click', close);
  setTimeout(close, ms);
}
export const toastError = (e) => toast(e && e.message ? e.message : String(e), 'error', 5500);

// ---------------------------------------------------------------- Hộp thoại
export function modal({ title, body = '', footer = null, size = '', onClose, closeOnBackdrop = false } = {}) {
  const root = document.getElementById('modal-root');
  const wrap = el(html`<div class="modal-backdrop"><div class="modal ${size}" role="dialog" aria-modal="true">
      <div class="modal-head"><h3>${title || ''}</h3><button class="icon-btn" data-close title="Đóng">${icon('x')}</button></div>
      <div class="modal-body">${body}</div>
      ${footer !== null ? html`<div class="modal-foot">${footer}</div>` : ''}
    </div></div>`);
  root.appendChild(wrap);
  let closed = false;
  const close = (v) => {
    if (closed) return; closed = true;
    wrap.remove(); document.removeEventListener('keydown', onKey);
    if (onClose) onClose(v);
  };
  const onKey = (e) => { if (e.key === 'Escape' && root.lastElementChild === wrap) close(); };
  document.addEventListener('keydown', onKey);
  wrap.addEventListener('mousedown', (e) => { if (closeOnBackdrop && e.target === wrap) close(); });
  on(wrap, 'click', '[data-close]', () => close());
  return { el: wrap, body: $('.modal-body', wrap), foot: $('.modal-foot', wrap), close, setTitle: (t) => { $('.modal-head h3', wrap).textContent = t; } };
}
export function confirmDialog(message, { title = 'Xác nhận', okText = 'Đồng ý', cancelText = 'Hủy', danger = false } = {}) {
  return new Promise((resolve) => {
    const m = modal({
      title, size: 'sm', body: html`<div class="pre">${message}</div>`,
      footer: html`<button class="btn" data-close>${cancelText}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${okText}</button>`,
      onClose: (v) => resolve(v === true),
    });
    $('[data-ok]', m.el).addEventListener('click', () => m.close(true));
    $('[data-ok]', m.el).focus();
  });
}
/** Hỏi một giá trị: trả về chuỗi hoặc null nếu hủy. */
export async function promptDialog({ title, label, value = '', required = false, multiline = false, placeholder = '', okText = 'Đồng ý', type = 'text' }) {
  const r = await formModal({ title, size: 'sm', submitText: okText, fields: [{ name: 'v', label, type: multiline ? 'textarea' : type, required, value, placeholder, full: true }] });
  return r ? r.v : null;
}

// ---------------------------------------------------------------- Biểu mẫu động
/**
 * Trường: { name, label, type, required, value, placeholder, help, options:[{value,label}], full, rows, min, max, step,
 *           checkLabel, multi, html, hidden, disabled }
 * type: text|email|password|number|date|time|datetime|month|textarea|select|multiselect|checkbox|checks|radio|
 *       user|users|department|files|color|html|section
 */
export function renderFields(container, fields, values = {}) {
  const widgets = {};
  const fieldHtml = (f) => {
    const v = values[f.name] !== undefined ? values[f.name] : f.value;
    const id = `f_${f.name}_${Math.random().toString(36).slice(2, 7)}`;
    const dis = f.disabled ? raw('disabled') : '';
    let input;
    switch (f.type) {
      case 'section': return html`<div class="full section-title">${f.label}</div>`;
      case 'html': return html`<div class="${f.full !== false ? 'full' : ''}">${f.html}</div>`;
      case 'hidden': return html`<input type="hidden" name="${f.name}" value="${v ?? ''}">`;
      case 'textarea': input = html`<textarea id="${id}" name="${f.name}" rows="${f.rows || 4}" placeholder="${f.placeholder || ''}" ${dis}>${v ?? ''}</textarea>`; break;
      case 'select': case 'department': {
        let opts = f.options || [];
        if (f.type === 'department') opts = store.depts.map((d) => ({ value: d.id, label: d.name }));
        input = html`<select id="${id}" name="${f.name}" ${dis}>${f.required && v !== undefined && v !== null && v !== '' ? '' : html`<option value="">${f.placeholder || '— Chọn —'}</option>`}
          ${opts.map((o) => html`<option value="${o.value}" ${String(o.value) === String(v ?? '') ? raw('selected') : ''}>${o.label}</option>`)}</select>`;
        break;
      }
      case 'checkbox': input = html`<label class="check"><input type="checkbox" name="${f.name}" ${v ? raw('checked') : ''} ${dis}> ${f.checkLabel || ''}</label>`; break;
      case 'checks': case 'multiselect': {
        const set = new Set((v || []).map(String));
        input = html`<div class="checks">${(f.options || []).map((o) => html`<label class="check"><input type="checkbox" name="${f.name}" value="${o.value}" ${set.has(String(o.value)) ? raw('checked') : ''} ${dis}> ${o.label}</label>`)}</div>`;
        break;
      }
      case 'radio': input = html`<div class="checks">${(f.options || []).map((o) => html`<label class="check"><input type="radio" name="${f.name}" value="${o.value}" ${String(o.value) === String(v ?? '') ? raw('checked') : ''} ${dis}> ${o.label}</label>`)}</div>`; break;
      case 'user': case 'users': case 'files': input = html`<div data-widget="${f.name}"></div>`; break;
      case 'datetime': input = html`<input id="${id}" type="datetime-local" name="${f.name}" value="${toInputDateTime(v)}" ${dis}>`; break;
      default: {
        const type = ['email', 'password', 'number', 'date', 'time', 'month', 'color', 'url', 'tel'].includes(f.type) ? f.type : 'text';
        input = html`<input id="${id}" type="${type}" name="${f.name}" value="${v ?? ''}" placeholder="${f.placeholder || ''}"
          ${f.min !== undefined ? raw(`min="${esc(f.min)}"`) : ''} ${f.max !== undefined ? raw(`max="${esc(f.max)}"`) : ''} ${f.step !== undefined ? raw(`step="${esc(f.step)}"`) : ''}
          ${f.maxlength ? raw(`maxlength="${Number(f.maxlength)}"`) : ''} ${dis} ${f.autocomplete ? raw(`autocomplete="${esc(f.autocomplete)}"`) : ''}>`;
      }
    }
    const full = f.full || ['textarea', 'checks', 'files', 'users'].includes(f.type) ? 'full' : '';
    return html`<div class="field ${full}" data-field="${f.name}" ${f.hidden ? raw('style="display:none"') : ''}>
      ${f.label && f.type !== 'checkbox' ? html`<label class="lbl" for="${id}">${f.label} ${f.required ? html`<span class="req">*</span>` : ''}</label>` : ''}
      ${f.type === 'checkbox' && f.label ? html`<label class="lbl">${f.label}</label>` : ''}
      ${input}${f.help ? html`<div class="help">${f.help}</div>` : ''}<div class="err"></div></div>`;
  };
  container.innerHTML = String(html`<div class="form-grid">${fields.map(fieldHtml)}</div>`);
  // Khởi tạo widget
  for (const f of fields) {
    const host = $(`[data-widget="${f.name}"]`, container);
    if (!host) continue;
    const v = values[f.name] !== undefined ? values[f.name] : f.value;
    if (f.type === 'user' || f.type === 'users') widgets[f.name] = userPicker(host, { multi: f.type === 'users', value: v, placeholder: f.placeholder, filter: f.filter, disabled: f.disabled });
    if (f.type === 'files') widgets[f.name] = fileInput(host, { initial: f.initial || [] });
  }
  function getValues() {
    const out = {};
    for (const f of fields) {
      if (['section', 'html'].includes(f.type)) continue;
      if (widgets[f.name]) { out[f.name] = widgets[f.name].getValue(); continue; }
      const nodes = $$(`[name="${f.name}"]`, container);
      if (!nodes.length) continue;
      if (f.type === 'checkbox') out[f.name] = nodes[0].checked;
      else if (f.type === 'checks' || f.type === 'multiselect') out[f.name] = nodes.filter((n) => n.checked).map((n) => n.value);
      else if (f.type === 'radio') { const c = nodes.find((n) => n.checked); out[f.name] = c ? c.value : null; }
      else if (f.type === 'number') out[f.name] = nodes[0].value === '' ? null : Number(nodes[0].value);
      else if (f.type === 'select' || f.type === 'department') {
        const val = nodes[0].value;
        out[f.name] = val === '' ? null : (f.numeric !== false && /^\d+$/.test(val) && (f.type === 'department' || f.numeric) ? Number(val) : val);
      } else out[f.name] = nodes[0].value.trim ? nodes[0].value.trim() : nodes[0].value;
    }
    return out;
  }
  function validate() {
    const vals = getValues();
    let ok = true;
    for (const f of fields) {
      const box = $(`[data-field="${f.name}"]`, container);
      if (!box) continue;
      const v = vals[f.name];
      let err = '';
      const hiddenNow = box.style.display === 'none';
      if (!hiddenNow && f.required && (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) || v === false && f.type === 'checkbox')) err = `Vui lòng nhập ${String(f.label || '').toLowerCase()}`;
      if (!err && !hiddenNow && f.validate) err = f.validate(v, vals) || '';
      box.classList.toggle('invalid', !!err);
      const e = $('.err', box); if (e) e.textContent = err;
      if (err) ok = false;
    }
    return ok ? vals : null;
  }
  function show(name, visible) { const b = $(`[data-field="${name}"]`, container); if (b) b.style.display = visible ? '' : 'none'; }
  /** Gán giá trị cho một trường (kể cả ô chọn người dùng). */
  function setValue(name, value) {
    if (widgets[name] && widgets[name].setValue) { widgets[name].setValue(value); return; }
    const f = fields.find((x) => x.name === name);
    const nodes = $$(`[name="${name}"]`, container);
    if (!nodes.length) return;
    if (f && f.type === 'checkbox') nodes[0].checked = !!value;
    else if (f && (f.type === 'checks' || f.type === 'multiselect')) { const s = new Set((value || []).map(String)); nodes.forEach((n) => { n.checked = s.has(n.value); }); }
    else if (f && f.type === 'radio') nodes.forEach((n) => { n.checked = String(n.value) === String(value ?? ''); });
    else if (f && f.type === 'datetime') nodes[0].value = toInputDateTime(value);
    else nodes[0].value = value ?? '';
  }
  return { getValues, validate, widgets, show, setValue, container };
}

/**
 * Hộp thoại biểu mẫu. onSubmit(values) có thể ném lỗi → hiển thị, giữ hộp thoại.
 * Trả về Promise: kết quả onSubmit (hoặc values) khi lưu; null khi hủy.
 */
export function formModal({ title, fields, values = {}, submitText = 'Lưu', size = '', onSubmit, intro, onChange, deleteText, onDelete }) {
  return new Promise((resolve) => {
    let done = false;
    const m = modal({
      title, size,
      body: html`${intro ? html`<div class="mb">${intro}</div>` : ''}<form novalidate><div data-fields></div><button type="submit" hidden></button></form>`,
      footer: html`${onDelete ? html`<button class="btn danger left" data-del type="button">${icon('trash', 'sm')} ${deleteText || 'Xóa'}</button>` : ''}
        <button class="btn" data-close type="button">Hủy</button><button class="btn primary" data-submit type="button">${submitText}</button>`,
      onClose: () => { if (!done) resolve(null); },
    });
    const form = renderFields($('[data-fields]', m.el), fields, values);
    if (onChange) {
      const fire = () => onChange(form.getValues(), form);
      m.body.addEventListener('change', fire); m.body.addEventListener('input', debounce(fire, 200));
      setTimeout(fire, 0);
    }
    const btn = $('[data-submit]', m.el);
    const submit = async (e) => {
      if (e) e.preventDefault();
      const vals = form.validate();
      if (!vals) return;
      btn.disabled = true;
      try {
        const r = onSubmit ? await onSubmit(vals, form) : vals;
        if (r === false) { btn.disabled = false; return; }
        done = true; m.close(); resolve(r === undefined ? vals : r);
      } catch (err) { toastError(err); btn.disabled = false; }
    };
    btn.addEventListener('click', submit);
    $('form', m.el).addEventListener('submit', submit);
    if (onDelete) $('[data-del]', m.el).addEventListener('click', async () => {
      try { const r = await onDelete(); if (r !== false) { done = true; m.close(); resolve({ deleted: true }); } } catch (err) { toastError(err); }
    });
    const first = $('input:not([type=hidden]), textarea, select', m.body); if (first) first.focus();
  });
}

// ---------------------------------------------------------------- Chọn người dùng
/**
 * Ô chọn người dùng. multi: chọn nhiều (có nút "Chọn theo nhóm": thêm toàn bộ thành viên đang hoạt động của một nhóm người dùng
 * hoặc một phòng ban, vẫn áp dụng filter). groups: false để ẩn nút này.
 */
export function userPicker(host, { multi = false, value = null, placeholder = 'Tìm theo tên…', filter, disabled = false, groups = true } = {}) {
  let selected = multi ? (value || []).map(Number).filter(Boolean) : (value ? [Number(value)] : []);
  const withGroups = multi && !disabled && groups !== false;
  host.innerHTML = String(html`<div class="picker"><div class="picker-box"><span data-chips></span><input type="text" placeholder="${placeholder}" ${disabled ? raw('disabled') : ''}></div></div>
    ${withGroups ? html`<div class="picker-tools"><button type="button" class="btn xs ghost" data-by-group>${icon('users', 'sm')} Chọn theo nhóm</button><span class="small muted" data-pick-count></span></div>` : ''}`);
  const input = $('input', host); const chips = $('[data-chips]', host); const box = $('.picker', host);
  let dd = null; let hl = 0; let items = [];
  const pool = () => store.users.filter((u) => u.status !== 'disabled' && (!filter || filter(u)));
  function renderChips() {
    chips.innerHTML = String(html`${selected.map((id) => { const u = store.user(id) || { full_name: `#${id}` }; return html`<span class="chip">${avatar(u, 'sm')} ${u.full_name}${u.is_guest ? html` <span class="badge guest">Khách</span>` : ''}${disabled ? '' : html`<span class="x" data-rm="${id}">×</span>`}</span>`; })}`);
    input.placeholder = selected.length && !multi ? '' : placeholder;
    const cnt = $('[data-pick-count]', host);
    if (cnt) cnt.textContent = selected.length > 1 ? `Đã chọn ${selected.length} người` : '';
  }
  /** Thêm nhiều người (theo nhóm, phòng ban); bỏ người đã chọn, đã nghỉ hoặc không thỏa filter. */
  function addMany(ids, label) {
    const ok = new Set(pool().map((u) => u.id));
    const add = [...new Set(ids.map(Number))].filter((id) => ok.has(id) && !selected.includes(id));
    selected = selected.concat(add);
    renderChips();
    host.dispatchEvent(new Event('change', { bubbles: true }));
    toast(add.length ? `Đã thêm ${add.length} người từ ${label}` : `Không có người nào mới để thêm từ ${label}`, add.length ? 'success' : 'info');
  }
  async function openGroupMenu(anchor) {
    let groups = [];
    try { groups = await store.loadGroups(); } catch (e) { toastError(e); }
    const depts = (store.depts || []).filter((d) => store.users.some((u) => u.department_id === d.id && u.status !== 'disabled'));
    const items = [];
    items.push({ header: groups.length ? 'Nhóm người dùng' : 'Chưa có nhóm người dùng' });
    for (const g of groups) {
      items.push({ label: `${g.name} (${g.member_count})`, icon: 'users', onClick: async () => {
        try { const ms = await api.get(`/groups/${g.id}/members`); addMany(ms.map((m) => m.user_id), `nhóm ${g.name}`); } catch (e) { toastError(e); }
      } });
    }
    if (depts.length) {
      items.push({ sep: true }, { header: 'Phòng ban' });
      for (const d of depts) items.push({ label: d.name, icon: 'layers', onClick: () => addMany(store.users.filter((u) => u.department_id === d.id).map((u) => u.id), d.name) });
    }
    const dd = dropdownMenu(anchor, items, { align: 'left', className: 'group-pick-menu' });
    dd.el.style.maxHeight = '360px'; dd.el.style.overflowY = 'auto';
  }
  if (withGroups) on(host, 'click', '[data-by-group]', (e, t) => { e.preventDefault(); openGroupMenu(t); });
  function closeDd() { if (dd) { dd.remove(); dd = null; } }
  function openDd() {
    // Khớp theo đầu từ: "huong" khớp "Hương" nhưng không khớp "Thường"
    const toks = unaccent(input.value.trim()).split(/\s+/).filter(Boolean);
    const matches = (u) => {
      const words = unaccent(`${u.full_name} ${u.username} ${u.department_name || ''} ${u.title || ''}`).split(/[\s\-–,.()]+/);
      return toks.every((tk) => words.some((w) => w.startsWith(tk)));
    };
    items = pool().filter((u) => !selected.includes(u.id) && (!toks.length || matches(u))).slice(0, 60);
    closeDd();
    dd = el(html`<div class="dropdown">${items.length ? items.map((u, i) => html`<div class="dd-item ${i === hl ? 'hl' : ''}" data-pick="${u.id}">${avatar(u, 'sm')}<div><div>${u.full_name}${u.is_guest ? html` <span class="badge guest">Khách</span>` : ''}</div><div class="small muted">${u.is_guest && u.guest_org ? u.guest_org : html`${u.title || u.position_name || ''}${u.department_name ? `, ${u.department_name}` : ''}`}</div></div></div>`) : html`<div class="muted small" style="padding:8px">Không tìm thấy</div>`}</div>`);
    box.appendChild(dd);
  }
  function pick(id) {
    id = Number(id);
    if (multi) selected.push(id); else selected = [id];
    input.value = ''; hl = 0; renderChips();
    host.dispatchEvent(new Event('change', { bubbles: true }));
    if (multi) openDd(); else { closeDd(); input.blur(); }
  }
  on(host, 'mousedown', '[data-pick]', (e, t) => { e.preventDefault(); pick(t.dataset.pick); });
  on(host, 'click', '[data-rm]', (e, t) => { selected = selected.filter((x) => x !== Number(t.dataset.rm)); renderChips(); host.dispatchEvent(new Event('change', { bubbles: true })); });
  $('.picker-box', host).addEventListener('click', () => input.focus());
  input.addEventListener('focus', () => { hl = 0; openDd(); });
  input.addEventListener('input', () => { hl = 0; openDd(); });
  input.addEventListener('blur', () => setTimeout(closeDd, 150));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { hl = Math.min(hl + 1, items.length - 1); openDd(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { hl = Math.max(hl - 1, 0); openDd(); e.preventDefault(); }
    else if (e.key === 'Enter') { if (items[hl]) pick(items[hl].id); e.preventDefault(); }
    else if (e.key === 'Backspace' && !input.value && selected.length) { selected.pop(); renderChips(); }
    else if (e.key === 'Escape') closeDd();
  });
  renderChips();
  return {
    getValue: () => (multi ? [...selected] : (selected[0] || null)),
    setValue: (v) => { selected = multi ? (v || []).map(Number) : (v ? [Number(v)] : []); renderChips(); },
  };
}

// ---------------------------------------------------------------- Ô chọn tệp (tải lên ngay, giữ id)
import { api } from './api.js';
export function fileInput(host, { initial = [] } = {}) {
  let files = [...initial];
  host.innerHTML = String(html`<div class="dropzone" data-dz>${icon('upload', 'sm')} Kéo thả tệp vào đây hoặc <a href="#" data-browse>chọn tệp</a><input type="file" multiple hidden></div><div class="files-list mt" data-list></div>`);
  const inp = $('input[type=file]', host); const dz = $('[data-dz]', host); const list = $('[data-list]', host);
  const render = () => { list.innerHTML = String(html`${files.map((f) => html`<div class="file-row">${icon('paperclip', 'sm')}<span class="name">${f.original_name}</span><span class="muted small">${fmtSize(f.size)}</span><button type="button" class="btn xs ghost" data-rmf="${f.id}">${icon('x', 'sm')}</button></div>`)}`); };
  async function upload(fl) {
    if (!fl || !fl.length) return;
    dz.classList.add('over');
    try { const res = await api.upload(fl); files = files.concat(res); render(); } catch (e) { toastError(e); } finally { dz.classList.remove('over'); }
  }
  on(host, 'click', '[data-browse]', (e) => { e.preventDefault(); inp.click(); });
  dz.addEventListener('click', (e) => { if (!e.target.closest('a')) inp.click(); });
  inp.addEventListener('change', () => { upload(inp.files); inp.value = ''; });
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('over'));
  dz.addEventListener('drop', (e) => { e.preventDefault(); dz.classList.remove('over'); upload(e.dataTransfer.files); });
  on(host, 'click', '[data-rmf]', (e, t) => { files = files.filter((f) => String(f.id) !== t.dataset.rmf); render(); });
  render();
  return { getValue: () => files.map((f) => f.id), getFiles: () => files, clear: () => { files = []; render(); } };
}

// ---------------------------------------------------------------- Menu thả xuống
/** items: [{label, icon, onClick, danger, sep, href}] */
export function dropdownMenu(anchor, items, { align = 'right', className = '' } = {}) {
  document.querySelectorAll('.dropdown.floating').forEach((d) => d.remove());
  const dd = el(html`<div class="dropdown floating ${className}">${items.filter(Boolean).map((it, i) => (it.sep ? raw('<div class="dd-sep"></div>')
    : it.header ? html`<div class="dd-label">${it.header}</div>`
      : it.href ? html`<a class="dd-item ${it.danger ? 'danger' : ''}" href="${it.href}" data-i="${i}">${it.icon ? icon(it.icon, 'sm') : ''} ${it.label}</a>`
        : html`<button class="dd-item ${it.danger ? 'danger' : ''}" data-i="${i}">${it.icon ? icon(it.icon, 'sm') : ''} ${it.label}</button>`))}</div>`);
  document.body.appendChild(dd);
  const r = anchor.getBoundingClientRect();
  dd.style.top = `${r.bottom + window.scrollY + 4}px`;
  if (align === 'right') dd.style.right = `${Math.max(8, document.documentElement.clientWidth - r.right)}px`; else dd.style.left = `${r.left}px`;
  const close = () => { dd.remove(); document.removeEventListener('mousedown', outside, true); };
  const outside = (e) => { if (!dd.contains(e.target) && !anchor.contains(e.target)) close(); };
  setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
  const list = items.filter(Boolean);
  on(dd, 'click', '[data-i]', (e, t) => { const it = list[Number(t.dataset.i)]; close(); if (it && it.onClick) { e.preventDefault(); it.onClick(); } });
  return { el: dd, close };
}

// ---------------------------------------------------------------- Khác
export const loading = (text = 'Đang tải…') => html`<div class="loading"><span class="spinner"></span> ${text}</div>`;
export const empty = (text = 'Chưa có dữ liệu', ic = 'inbox') => html`<div class="empty">${icon(ic)}<div>${text}</div></div>`;
export function pager({ page, size, total }) {
  const pages = Math.max(1, Math.ceil(total / size));
  return html`<div class="pager"><span>${fmtNum(total)} bản ghi, Trang ${page}/${pages}</span>
    <button class="btn sm" data-page="${page - 1}" ${page <= 1 ? raw('disabled') : ''}>${icon('chevron-left', 'sm')}</button>
    <button class="btn sm" data-page="${page + 1}" ${page >= pages ? raw('disabled') : ''}>${icon('chevron-right', 'sm')}</button></div>`;
}
export function progressBar(pct, color = '') { const p = Math.max(0, Math.min(100, Number(pct) || 0)); return html`<div class="progress ${color}" title="${p}%"><span style="width:${p}%"></span></div>`; }
export function pageHead({ title, sub, actions = '', crumbs }) {
  return html`<div class="page-head"><div>${crumbs ? html`<div class="breadcrumb">${crumbs}</div>` : ''}<h1>${title}</h1>${sub ? html`<div class="sub">${sub}</div>` : ''}</div><div class="actions">${actions}</div></div>`;
}
/** Thẻ tab: items [{key,label,count,href}] */
export function tabs(items, active) {
  return html`<div class="tabs">${items.map((t) => html`<a href="${t.href}" class="${t.key === active ? 'active' : ''}">${t.icon ? icon(t.icon, 'sm') : ''}${t.label}${t.count !== undefined && t.count !== null ? html`<span class="count">${t.count}</span>` : ''}</a>`)}</div>`;
}
// Phần tử vừa được bấm (để neo menu chọn định dạng xuất ngay cạnh nút "Xuất CSV" của mọi module)
let lastClicked = null;
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => { lastClicked = e.target && e.target.closest ? e.target.closest('button, a, [data-act]') : null; }, true);
}
/** Địa chỉ xuất dữ liệu dạng bảng (route dùng sendCsv): có ?format=csv hoặc đường dẫn kết thúc bằng /export… */
export function isTableExportUrl(url) {
  try {
    const u = new URL(url, location.origin);
    if (u.origin !== location.origin || !u.pathname.startsWith('/api/')) return false;
    return u.searchParams.get('format') === 'csv' || /\/export(-[\w-]+)?$/.test(u.pathname);
  } catch (_) { return false; }
}
function plainDownload(url) { const a = document.createElement('a'); a.href = url; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
/** Tên tệp trong Content-Disposition (ưu tiên filename*=UTF-8''…). */
function fileNameOf(res, fallback) {
  const cd = res.headers.get('content-disposition') || '';
  const m = /filename\*=UTF-8''([^;]+)/i.exec(cd) || /filename="?([^";]+)"?/i.exec(cd);
  try { return m ? decodeURIComponent(m[1]) : fallback; } catch (_) { return m ? m[1] : fallback; }
}
/**
 * Tải tệp xuất dữ liệu theo định dạng 'xlsx' | 'csv' (máy chủ: sendCsv trả .xlsx thật khi có format=xlsx).
 * Tải qua fetch để báo lỗi rõ ràng (hết phiên, không có quyền) thay vì mở trang lỗi.
 */
export async function exportFile(url, format = 'xlsx') {
  const u = new URL(url, location.origin);
  // Giữ nguyên format=csv của module (nhiều route chỉ xuất khi format=csv); as=xlsx để sendCsv trả tệp Excel thật
  if (format === 'xlsx') u.searchParams.set('as', 'xlsx');
  else { u.searchParams.delete('as'); if (u.searchParams.get('format') === 'xlsx') u.searchParams.set('format', 'csv'); }
  let res;
  try { res = await fetch(u.pathname + u.search, { credentials: 'same-origin', headers: { 'X-Requested-With': 'qtdh' } }); } catch (_) { toast('Không kết nối được máy chủ. Kiểm tra mạng.', 'error'); return false; }
  if (!res.ok) {
    let msg = `Lỗi ${res.status}`;
    try { const j = await res.json(); if (j && j.error) msg = j.error; } catch (_) { /* không phải JSON */ }
    toast(msg, 'error', 5500);
    return false;
  }
  const blob = await res.blob();
  const ct = res.headers.get('content-type') || '';
  const gotXlsx = ct.includes('spreadsheetml');
  const name = fileNameOf(res, `du-lieu.${gotXlsx ? 'xlsx' : 'csv'}`);
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = href; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30000);
  if (format === 'xlsx' && !gotXlsx) toast('Chức năng này chỉ xuất được tệp CSV; đã tải tệp CSV.', 'warning', 6000);
  return true;
}
/** Hỏi định dạng xuất (Excel mặc định, CSV) rồi tải. anchor: phần tử để neo menu; không có thì hiện hộp thoại nhỏ. */
export function chooseExportFormat(url, anchor = null) {
  const items = [
    { header: 'Chọn định dạng tệp xuất' },
    { label: 'Excel (.xlsx)', icon: 'download', onClick: () => exportFile(url, 'xlsx') },
    { label: 'CSV (văn bản, phân cách dấu phẩy)', icon: 'file-text', onClick: () => exportFile(url, 'csv') },
  ];
  if (anchor && anchor.isConnected && anchor.getBoundingClientRect().width) {
    const dd = dropdownMenu(anchor, items, { className: 'export-menu' });
    const first = dd.el.querySelector('[data-i="1"]');
    if (first) first.focus();
    return dd;
  }
  const m = modal({
    title: 'Xuất dữ liệu', size: 'sm',
    body: html`<p>Chọn định dạng tệp cần tải về.</p><div class="row wrap"><button class="btn primary" data-fmt="xlsx">${icon('download', 'sm')} Excel (.xlsx)</button><button class="btn" data-fmt="csv">${icon('file-text', 'sm')} CSV</button></div>`,
    footer: html`<button class="btn" data-close>Hủy</button>`,
  });
  on(m.el, 'click', '[data-fmt]', (e, t) => { m.close(); exportFile(url, t.dataset.fmt); });
  const b = $('[data-fmt="xlsx"]', m.el); if (b) b.focus();
  return m;
}
/**
 * Mở liên kết tải xuống (tệp). Địa chỉ xuất bảng dữ liệu (?format=csv, …/export) → cho chọn "Excel (.xlsx)" (mặc định) hoặc "CSV".
 * opts.format: 'xlsx' | 'csv' để tải thẳng không hỏi; opts.choose: false để tải nguyên địa chỉ; opts.anchor: phần tử neo menu.
 */
export function download(url, opts = {}) {
  if (opts.choose !== false && isTableExportUrl(url)) {
    if (opts.format) return exportFile(url, opts.format);
    return chooseExportFormat(url, opts.anchor || lastClicked);
  }
  return plainDownload(url);
}
export function copyText(t) { navigator.clipboard && navigator.clipboard.writeText(t).then(() => toast('Đã sao chép', 'success')); }
export function qs(obj) { const p = new URLSearchParams(); for (const [k, v] of Object.entries(obj || {})) if (v !== undefined && v !== null && v !== '') p.set(k, v); const s = p.toString(); return s ? `?${s}` : ''; }
/** Nạp tệp CSS riêng của module một lần (đặt tại public/css/m-<module>.css). */
export function loadCss(href) {
  if (document.querySelector(`link[data-css="${href}"]`)) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = href; l.dataset.css = href;
  document.head.appendChild(l);
}
