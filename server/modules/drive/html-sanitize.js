'use strict';
/**
 * Làm sạch HTML có định dạng (danh sách trắng thẻ và thuộc tính) — dùng cho "Tài liệu soạn thảo" (module Tài liệu)
 * và nội dung có định dạng của Bảng tin (trang Đơn vị, bài tri thức). Không dùng thư viện ngoài.
 *
 * Cách làm: tách chuỗi thành các mảnh chữ / thẻ; chữ luôn được thoát lại; chỉ giữ thẻ trong danh sách cho phép với
 * thuộc tính cho phép (liên kết chỉ nhận http, https, mailto, tel, đường dẫn nội bộ bắt đầu bằng "/" hoặc "#");
 * bỏ hẳn phần nội dung của script, style, iframe, object…; bỏ chú thích HTML; tự đóng thẻ còn mở, bỏ thẻ đóng lạc.
 * Mọi thuộc tính sự kiện (on*), style, class, id, src… đều bị loại.
 */

const ALLOWED = {
  p: [], br: [], b: [], strong: [], i: [], em: [], u: [], s: [], strike: [], sub: [], sup: [],
  h1: [], h2: [], h3: [], h4: [], ul: [], ol: [], li: [], blockquote: [], pre: [], code: [], hr: [], div: [], span: [],
  table: [], thead: [], tbody: [], tr: [], th: ['colspan', 'rowspan'], td: ['colspan', 'rowspan'],
  a: ['href', 'title'],
};
const RENAME = { strike: 's' };
const VOID = new Set(['br', 'hr']);
const DROP_CONTENT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'noscript', 'template', 'textarea', 'select',
  'option', 'svg', 'math', 'head', 'title', 'xml', 'frame', 'frameset', 'applet', 'canvas', 'audio', 'video', 'button', 'form']);
const MAX_INPUT = 3 * 1024 * 1024;

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', copy: '©', reg: '®', deg: '°', middot: '·', bull: '•' };
/** Giải mã thực thể HTML (đủ cho kiểm tra liên kết và trích chữ). */
function decodeEntities(s) {
  return String(s || '').replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,31});?/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '';
      return String.fromCodePoint(code);
    }
    const v = NAMED[e.toLowerCase()];
    return v !== undefined ? v : m;
  });
}
const escText = (s) => String(s).replace(/&(?!(#\d{1,7}|#x[0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// eslint-disable-next-line no-control-regex
const stripCtl = (s) => String(s || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');

/** Liên kết an toàn: http(s), mailto, tel, đường dẫn nội bộ "/..." hoặc "#...". Trả về null nếu không hợp lệ. */
function safeHref(v) {
  // eslint-disable-next-line no-control-regex
  const s = decodeEntities(v).replace(/[\u0000- \u007f-\u009f]/g, '');
  if (!s || s.length > 2000) return null;
  if (/^(https?:\/\/|mailto:|tel:)/i.test(s)) return s;
  if (/^\/(?!\/)/.test(s) || s.startsWith('#')) return s;
  return null;
}

/**
 * Tách HTML thành mảnh: { type: 'text', text } | { type: 'open', tag, attrs:{}, selfClose } | { type: 'close', tag }.
 * Thẻ thuộc DROP_CONTENT bị bỏ kèm nội dung; chú thích, doctype bị bỏ; dấu "<" lẻ được coi là chữ.
 */
function tokenize(input) {
  const html = stripCtl(String(input || '').slice(0, MAX_INPUT));
  const out = [];
  let i = 0;
  const n = html.length;
  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/y;
  let text = '';
  const flush = () => { if (text) { out.push({ type: 'text', text }); text = ''; } };
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt < 0) { text += html.slice(i); break; }
    text += html.slice(i, lt);
    i = lt;
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      i = end < 0 ? n : end + 3;
      continue;
    }
    if (/^<[!?]/.test(html.slice(i, i + 2))) {
      const end = html.indexOf('>', i);
      i = end < 0 ? n : end + 1;
      continue;
    }
    tagRe.lastIndex = i;
    const m = tagRe.exec(html);
    if (!m) { text += '<'; i += 1; continue; }
    i = tagRe.lastIndex;
    const tag = m[2].toLowerCase();
    if (m[1]) { flush(); out.push({ type: 'close', tag }); continue; }
    if (DROP_CONTENT.has(tag)) {
      const close = new RegExp(`</${tag}\\s*>`, 'ig');
      close.lastIndex = i;
      const c = close.exec(html);
      i = c ? close.lastIndex : n;
      continue;
    }
    const attrs = {};
    const attrRe = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let a;
    while ((a = attrRe.exec(m[3] || ''))) {
      const name = a[1].toLowerCase();
      if (!(name in attrs)) attrs[name] = a[2] ?? a[3] ?? a[4] ?? '';
    }
    flush();
    out.push({ type: 'open', tag, attrs, selfClose: !!m[4] });
  }
  flush();
  return out;
}

/** Làm sạch HTML theo danh sách trắng. Trả về chuỗi HTML an toàn để hiển thị (vẫn nên hiển thị trong vùng không có script). */
function sanitizeHtml(input) {
  const toks = tokenize(input);
  const stack = [];
  let out = '';
  for (const t of toks) {
    if (t.type === 'text') { out += escText(t.text); continue; }
    const tag = RENAME[t.tag] || t.tag;
    if (!ALLOWED[t.tag]) continue;
    if (t.type === 'open') {
      let attrs = '';
      for (const name of ALLOWED[t.tag]) {
        if (!(name in t.attrs)) continue;
        let v = t.attrs[name];
        if (name === 'href') {
          v = safeHref(v);
          if (!v) continue;
        } else if (name === 'colspan' || name === 'rowspan') {
          const k = parseInt(v, 10);
          if (!Number.isInteger(k) || k < 1 || k > 50) continue;
          v = String(k);
        } else {
          v = decodeEntities(v).slice(0, 300);
        }
        attrs += ` ${name}="${escAttr(v)}"`;
      }
      if (tag === 'a') {
        const href = /href="([^"]*)"/.exec(attrs);
        if (href && /^(https?:|mailto:|tel:)/i.test(href[1])) attrs += ' target="_blank" rel="noopener noreferrer"';
      }
      if (VOID.has(tag)) { out += `<${tag}${attrs}>`; continue; }
      out += `<${tag}${attrs}>`;
      stack.push(tag);
    } else {
      if (VOID.has(tag)) continue;
      const idx = stack.lastIndexOf(tag);
      if (idx < 0) continue;
      while (stack.length > idx) out += `</${stack.pop()}>`;
    }
  }
  while (stack.length) out += `</${stack.pop()}>`;
  return out;
}

const BLOCK = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'li', 'tr', 'blockquote', 'pre', 'table', 'ul', 'ol', 'hr']);
/** Trích chữ thuần từ HTML (tìm kiếm, xem trước, xuất). */
function htmlToText(input) {
  let out = '';
  for (const t of tokenize(input)) {
    if (t.type === 'text') out += decodeEntities(t.text);
    else if (t.tag === 'br' || (BLOCK.has(t.tag) && t.type === 'close')) out += '\n';
    else if ((t.tag === 'td' || t.tag === 'th') && t.type === 'close') out += '\t';
  }
  return out.replace(/ /g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Văn bản thuần → HTML đoạn văn (dùng khi chuyển nội dung cũ sang soạn thảo có định dạng). */
function textToHtml(text) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return String(text || '').replace(/\r\n?/g, '\n').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
}

module.exports = { sanitizeHtml, htmlToText, textToHtml, tokenize, decodeEntities, safeHref, ALLOWED };
