// Tiện ích riêng của "Tài liệu soạn thảo".
// Bộ lọc HTML dùng CHUNG ở `utils/format.js` (đã đủ tiêu đề, bảng, liên kết và khớp
// danh sách trắng của backend `drive.rs`, mod `html`) — không giữ bản sao ở đây nữa.
import { escapeHtml, sanitizeHtml, SAFE_HREF } from '@/utils/format';

export { escapeHtml, SAFE_HREF };

/** Làm sạch HTML tài liệu (tên cũ, giữ để các view của Kho tệp gọi như trước). */
export const sanitizeDocHtml = (input) => sanitizeHtml(input);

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
