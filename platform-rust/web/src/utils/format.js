export function normText(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

export function slugKey(s) {
  return normText(s)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'truong';
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function fmtDate(val, fallback = '—') {
  if (!val) return fallback;
  const s = String(val).slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export function fmtDateTime(val, fallback = '—') {
  if (!val) return fallback;
  const d = new Date(String(val).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return String(val);
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function relTime(val) {
  if (!val) return '';
  const d = new Date(String(val).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return String(val);
  const diff = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diff < 0) {
    const abs = -diff;
    if (abs < 60) return 'sắp tới';
    if (abs < 3600) return `còn ${Math.floor(abs / 60)} phút`;
    if (abs < 86400) return `còn ${Math.floor(abs / 3600)} giờ`;
    return `còn ${Math.floor(abs / 86400)} ngày`;
  }
  if (diff < 60) return 'vừa xong';
  if (diff < 3600) return `${Math.floor(diff / 60)} phút trước`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} ngày trước`;
  return fmtDate(val);
}

export function fmtSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function fmtNumber(val, decimals = null) {
  if (val === null || val === undefined || val === '') return '—';
  const n = Number(val);
  if (!Number.isFinite(n)) return String(val);
  if (decimals !== null) {
    return n.toLocaleString('vi-VN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  }
  return n.toLocaleString('vi-VN');
}

export function fmtMoney(val, fallback = '—') {
  if (val === null || val === undefined || val === '') return fallback;
  const n = Number(val);
  if (!Number.isFinite(n)) return String(val);
  return `${Math.round(n).toLocaleString('vi-VN')} đ`;
}

const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
const UNITS = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ'];

function readTriple(n, full) {
  const tram = Math.floor(n / 100);
  const chuc = Math.floor((n % 100) / 10);
  const dv = n % 10;
  const parts = [];
  if (tram > 0 || full) {
    parts.push(`${DIGITS[tram]} trăm`);
  }
  if (chuc > 1) {
    parts.push(`${DIGITS[chuc]} mươi`);
    if (dv === 1) parts.push('mốt');
    else if (dv === 4) parts.push('tư');
    else if (dv === 5) parts.push('lăm');
    else if (dv > 0) parts.push(DIGITS[dv]);
  } else if (chuc === 1) {
    parts.push('mười');
    if (dv === 5) parts.push('lăm');
    else if (dv > 0) parts.push(DIGITS[dv]);
  } else if (dv > 0) {
    if (tram > 0 || full) parts.push('lẻ');
    parts.push(DIGITS[dv]);
  }
  return parts.join(' ');
}

export function moneyToWords(amount) {
  const n = Math.round(Number(amount));
  if (!Number.isFinite(n)) return '';
  if (n === 0) return 'Không đồng';
  const neg = n < 0;
  let rem = Math.abs(n);
  const groups = [];
  while (rem > 0) {
    groups.push(rem % 1000);
    rem = Math.floor(rem / 1000);
  }
  const parts = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (g === 0) continue;
    const full = i < groups.length - 1;
    parts.push(`${readTriple(g, full)} ${UNITS[i] || ''}`.trim());
  }
  const out = `${neg ? 'Âm ' : ''}${parts.join(' ')} đồng`;
  return out.charAt(0).toUpperCase() + out.slice(1);
}

export function userInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'U';
  return parts.slice(-2).map((w) => w[0] || '').join('').toUpperCase();
}

export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function yearStartIso(year = new Date().getFullYear()) {
  return `${year}-01-01`;
}

// --- Làm sạch HTML dùng chung -------------------------------------------------
// Danh sách trắng BẰNG với danh sách của backend (`drive.rs`, mod `html`) để phân hệ
// Tài liệu, Bảng tin, Đề xuất, Quy trình dùng chung một bộ lọc: giữ tiêu đề, bảng,
// liên kết; chặn script/style/iframe, mọi thuộc tính `on*`, và `javascript:`/`data:`.
const HTML_ALLOWED = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SUB', 'SUP', 'H1', 'H2', 'H3', 'H4', 'UL', 'OL', 'LI',
  'BLOCKQUOTE', 'PRE', 'CODE', 'HR', 'DIV', 'SPAN', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'A']);
// Thẻ bị XÓA CẢ NỘI DUNG (thẻ ngoài danh sách trắng mà không nằm đây thì chỉ bị bóc vỏ, giữ chữ bên trong)
const HTML_DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'NOSCRIPT', 'TEMPLATE', 'TEXTAREA', 'SELECT', 'OPTION', 'SVG', 'MATH',
  'HEAD', 'TITLE', 'XML', 'FRAME', 'FRAMESET', 'APPLET', 'CANVAS', 'AUDIO', 'VIDEO', 'BUTTON', 'FORM', 'LINK', 'META', 'BASE']);
// Thuộc tính được giữ, theo từng thẻ. Mọi thuộc tính khác (kể cả `on*`, `style`, `srcset`) đều bị bỏ.
const HTML_KEEP_ATTRS = { A: ['href', 'title'], TD: ['colspan', 'rowspan'], TH: ['colspan', 'rowspan'] };

/** Đường dẫn được phép trong `href`/`src`: http(s), mailto, tel, neo trong trang, đường dẫn tuyệt đối cùng gốc. */
export const SAFE_HREF = /^(https?:\/\/|mailto:|tel:|#|\/(?!\/))/i;
const EXTERNAL_HREF = /^(https?:|mailto:|tel:)/i;

export function sanitizeHtml(input) {
  const raw = String(input || '');
  if (!raw) return '';
  // Ngoài trình duyệt (dựng bản, kiểm thử nút) thì bỏ hẳn thẻ cho chắc, không trả về HTML thô.
  if (typeof DOMParser === 'undefined') return raw.replace(/<[^>]*>/g, '');
  // DOMParser: tài liệu trơ — không chạy script, không tải tài nguyên
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${raw}</body>`, 'text/html');
  const walk = (node) => {
    for (const ch of [...node.childNodes]) {
      if (ch.nodeType === 3) continue; // văn bản
      if (ch.nodeType !== 1) { ch.remove(); continue; } // chú thích, CDATA...
      const tag = ch.tagName.toUpperCase();
      if (!HTML_ALLOWED.has(tag)) {
        if (HTML_DROP.has(tag)) { ch.remove(); continue; }
        walk(ch);
        ch.replaceWith(...ch.childNodes); // bóc vỏ, giữ chữ bên trong
        continue;
      }
      const keep = HTML_KEEP_ATTRS[tag] || [];
      const href = (ch.getAttribute('href') || '').trim();
      const src = (ch.getAttribute('src') || '').trim();
      for (const a of [...ch.attributes]) {
        if (!keep.includes(a.name.toLowerCase())) ch.removeAttribute(a.name);
      }
      if (keep.includes('href') && href) {
        if (!SAFE_HREF.test(href)) ch.removeAttribute('href');
        else ch.setAttribute('href', href);
      }
      if (keep.includes('src') && src) {
        if (!SAFE_HREF.test(src)) ch.removeAttribute('src');
        else ch.setAttribute('src', src);
      }
      if (tag === 'A' && ch.hasAttribute('href')) {
        if (EXTERNAL_HREF.test(ch.getAttribute('href'))) ch.setAttribute('target', '_blank');
        ch.setAttribute('rel', 'noopener noreferrer');
      }
      walk(ch);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

export function escapeHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(String(text || ''));
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = String(text || '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const s = String(r.result || '');
      const idx = s.indexOf(',');
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    r.onerror = () => reject(new Error('Không đọc được tệp'));
    r.readAsDataURL(file);
  });
}

export const WEEKDAYS_VI = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
export const PART_LABELS = { full: 'Cả ngày', am: 'Buổi sáng', pm: 'Buổi chiều' };
