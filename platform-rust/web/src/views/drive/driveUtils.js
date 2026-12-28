import { fmtSize, sanitizeHtml } from '@/utils/format';

export { fmtSize, sanitizeHtml };

export const IMG_MIME = /^image\/(png|jpe?g|gif|webp|bmp)$/i;
const TAB_MIME = /^(application\/pdf|text\/plain|video\/mp4|audio\/mpeg)$/i;
const TEXT_NAME = /\.(txt|md|csv)$/i;

export const isDoc = (it) => !!it && it.type !== 'folder' && it.kind === 'doc';
export const canTextOpen = (it) => !!it && it.type !== 'folder' && !isDoc(it) && TEXT_NAME.test(it.name || '') && (it.size || 0) <= 2 * 1024 * 1024;
export const canPreview = (it) => !!it && it.type !== 'folder' && !isDoc(it) && !!it.current_file_id && (IMG_MIME.test(it.mime || '') || TAB_MIME.test(it.mime || ''));
export const isPdf = (it) => !!it && it.type !== 'folder' && !isDoc(it) && !!it.current_file_id && (it.mime === 'application/pdf' || /\.pdf$/i.test(it.name || ''));
export const DRAG_TYPE = 'application/x-drive-items';
export const fileUrl = (fid, inline = false) => `/api/files/${fid}${inline ? '?inline=1' : ''}`;
export const itemKey = (it) => `${it.type}:${it.id}`;
export const asRef = (it) => ({ type: it.type, id: it.id });
export const itemIcon = (it) => (it.type === 'folder' ? 'folder' : isDoc(it) ? 'edit' : 'file');
export const typeLabel = (it) => (it.type === 'folder' ? 'thư mục' : isDoc(it) ? 'tài liệu' : 'tệp');

/** Mức quyền backend trả ở `level` (0..4). */
export function levelMeta(level) {
  if (level >= 4) return { label: 'Quản lý', tone: 'done' };
  if (level >= 3) return { label: 'Chỉnh sửa', tone: 'review' };
  if (level >= 2) return { label: 'Xem, thêm mới', tone: 'info' };
  if (level >= 1) return { label: 'Chỉ xem', tone: 'todo' };
  return { label: 'Không có quyền', tone: 'danger' };
}

export const hhmm = (s) => String(s || '').slice(11, 16);

/** Bấm một liên kết tải xuống (cùng nguồn, dùng cookie phiên). */
export function triggerDownload(url) {
  const a = document.createElement('a');
  a.href = url;
  a.download = '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Tách CSV đơn giản (dấu phẩy hoặc chấm phẩy, ngoặc kép). */
export function parseCsv(text) {
  const src = String(text || '');
  const first = src.split('\n')[0] || '';
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
      continue;
    }
    if (c === '"') q = true;
    else if (c === sep) { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
