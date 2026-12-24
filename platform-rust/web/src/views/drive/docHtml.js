// Làm sạch HTML của "Tài liệu soạn thảo" theo ĐÚNG danh sách trắng của backend (`drive.rs`, mod `html`).
// `sanitizeHtml` dùng chung chỉ giữ B/I/U/P/UL/OL/LI: áp vào đây sẽ làm mất tiêu đề, bảng, liên kết khi lưu.

const ALLOWED = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SUB', 'SUP', 'H1', 'H2', 'H3', 'H4', 'UL', 'OL', 'LI',
  'BLOCKQUOTE', 'PRE', 'CODE', 'HR', 'DIV', 'SPAN', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'A']);
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'NOSCRIPT', 'TEMPLATE', 'TEXTAREA', 'SELECT', 'OPTION', 'SVG', 'MATH',
  'HEAD', 'TITLE', 'XML', 'FRAME', 'FRAMESET', 'APPLET', 'CANVAS', 'AUDIO', 'VIDEO', 'BUTTON', 'FORM']);

export const SAFE_HREF = /^(https?:\/\/|mailto:|tel:|#|\/(?!\/))/i;
const EXTERNAL = /^(https?:|mailto:|tel:)/i;

export function sanitizeDocHtml(input) {
  // DOMParser: tài liệu trơ — không chạy script, không tải tài nguyên
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${String(input || '')}</body>`, 'text/html');
  const walk = (node) => {
    for (const ch of [...node.childNodes]) {
      if (ch.nodeType === 3) continue;
      if (ch.nodeType !== 1) { ch.remove(); continue; }
      const tag = ch.tagName.toUpperCase();
      if (!ALLOWED.has(tag)) {
        if (DROP.has(tag)) { ch.remove(); continue; }
        walk(ch);
        ch.replaceWith(...ch.childNodes);
        continue;
      }
      const href = tag === 'A' ? (ch.getAttribute('href') || '').trim() : '';
      for (const a of [...ch.attributes]) {
        const n = a.name.toLowerCase();
        const keep = (tag === 'A' && (n === 'href' || n === 'title')) || ((tag === 'TD' || tag === 'TH') && (n === 'colspan' || n === 'rowspan'));
        if (!keep) ch.removeAttribute(a.name);
      }
      if (tag === 'A') {
        if (!SAFE_HREF.test(href)) ch.removeAttribute('href');
        else if (EXTERNAL.test(href)) {
          ch.setAttribute('target', '_blank');
          ch.setAttribute('rel', 'noopener noreferrer');
        }
      }
      walk(ch);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

export const escapeHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Mở cửa sổ in (A4). Trả false nếu trình duyệt chặn cửa sổ bật lên. */
export function printDoc(title, html) {
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>
    @page { size: A4; margin: 20mm 15mm 20mm 30mm; }
    body { font-family: 'Times New Roman', serif; font-size: 13pt; line-height: 1.45; color: #000; }
    h1 { font-size: 16pt; } h2 { font-size: 14pt; } h3, h4 { font-size: 13pt; }
    table { border-collapse: collapse; width: 100%; margin: 6pt 0; } td, th { border: 1px solid #555; padding: 4pt 6pt; vertical-align: top; }
    blockquote { margin: 6pt 0 6pt 18pt; padding-left: 8pt; border-left: 2px solid #999; } a { color: #000; }
  </style></head><body>${sanitizeDocHtml(html)}</body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => { try { w.print(); } catch { /* bỏ qua */ } }, 250);
  return true;
}
