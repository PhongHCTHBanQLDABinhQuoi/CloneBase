// Giao diện module TÀI LIỆU: Tài liệu của tôi / phòng / chung cơ quan / được chia sẻ / yêu thích / gần đây / thùng rác;
// cây thư mục, tải lên nhiều tệp (kéo thả), xem trước, phiên bản, chia sẻ, di chuyển, sao chép, tìm kiếm, thống kê dung lượng,
// hạn mức dung lượng (người, phòng), "Tài liệu soạn thảo" (trình soạn trực tuyến tự viết: đậm, nghiêng, gạch chân, tiêu đề,
// danh sách, bảng, liên kết; tự lưu, phiên bản, khóa mềm, xuất Word, in), sửa trực tiếp tệp .txt, .md, .csv.
// Xuất dùng chung: mountRichEditor, cleanHtml (Bảng tin dùng cho trang Đơn vị, bài tri thức).
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, badge, userCell, fmtDateTime, relTime, fmtSize, pageHead, tabs, empty, loading, modal, formModal,
  confirmDialog, promptDialog, toast, toastError, dropdownMenu, qs, renderFields, progressBar, textToHtml, loadCss, debounce, fmtTime,
} from '../core/ui.js';

const L = { NONE: 0, VIEW: 1, ADD: 2, EDIT: 3, MANAGE: 4 };
const TABS = [
  { key: 'my', label: 'Tài liệu của tôi', icon: 'user' },
  { key: 'dept', label: 'Tài liệu phòng', icon: 'users' },
  { key: 'org', label: 'Tài liệu chung cơ quan', icon: 'briefcase' },
  { key: 'shared', label: 'Được chia sẻ với tôi', icon: 'link' },
  { key: 'favorites', label: 'Yêu thích', icon: 'star' },
  { key: 'recent', label: 'Gần đây', icon: 'clock' },
  { key: 'trash', label: 'Thùng rác', icon: 'trash' },
];
const IMG = /^image\/(png|jpe?g|gif|webp|bmp)$/i;
const TAB_PREVIEW = /^(application\/pdf|text\/plain|video\/mp4|audio\/mpeg)$/i;
const TEXT_EDIT = /\.(txt|md|csv)$/i;
const fileUrl = (fid, inline = false) => `/api/files/${fid}${inline ? '?inline=1' : ''}`;
const keyOf = (it) => `${it.type}:${it.id}`;
const parseKey = (k) => { const [type, id] = String(k).split(':'); return { type, id: Number(id) }; };
const UPLOAD_BATCH = 10;
const isDoc = (it) => it && it.type !== 'folder' && it.kind === 'doc';
const canTextEdit = (it) => it && it.type !== 'folder' && !isDoc(it) && TEXT_EDIT.test(it.name || '') && (it.size || 0) <= 2 * 1024 * 1024;
const downloadUrl = (it) => (isDoc(it) ? `/api/drive/docs/${it.id}/export` : fileUrl(it.current_file_id));
const internalLink = (it) => `${location.origin}/#${it.type === 'folder' ? `/drive?folder=${it.id}` : (isDoc(it) ? `/drive/doc/${it.id}` : `/drive?file=${it.id}`)}`;
function copyLink(it) {
  const url = internalLink(it);
  const done = () => toast('Đã sao chép liên kết nội bộ (chỉ người có quyền mới mở được)', 'success');
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, () => promptDialog({ title: 'Liên kết nội bộ', label: 'Sao chép liên kết dưới đây', value: url }));
  else promptDialog({ title: 'Liên kết nội bộ', label: 'Sao chép liên kết dưới đây', value: url });
}

// ================================================================== Trình soạn thảo có định dạng (dùng chung)
const RT_TAGS = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SUB', 'SUP', 'H1', 'H2', 'H3', 'H4', 'UL', 'OL', 'LI',
  'BLOCKQUOTE', 'PRE', 'CODE', 'HR', 'DIV', 'SPAN', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'A']);
const RT_DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'TEMPLATE', 'NOSCRIPT', 'TEXTAREA', 'SELECT', 'BUTTON', 'FORM', 'AUDIO', 'VIDEO', 'CANVAS']);
const SAFE_HREF = /^(https?:\/\/|mailto:|tel:|#|\/(?!\/))/i;
/**
 * Làm sạch HTML phía trình duyệt (lớp phòng vệ thứ hai — máy chủ đã làm sạch theo danh sách trắng trước khi lưu).
 * Phân tích bằng DOMParser (không chạy script, không tải ảnh), chỉ giữ thẻ và thuộc tính cho phép.
 */
export function cleanHtml(input) {
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${String(input || '')}</body>`, 'text/html');
  const walk = (node) => {
    for (const ch of [...node.childNodes]) {
      if (ch.nodeType === 3) continue;
      if (ch.nodeType !== 1) { ch.remove(); continue; }
      const tag = ch.tagName;
      if (!RT_TAGS.has(tag)) {
        if (RT_DROP.has(tag)) { ch.remove(); continue; }
        walk(ch); ch.replaceWith(...ch.childNodes); continue;
      }
      for (const a of [...ch.attributes]) {
        const n = a.name.toLowerCase();
        const ok = (tag === 'A' && (n === 'href' || n === 'title')) || ((tag === 'TD' || tag === 'TH') && (n === 'colspan' || n === 'rowspan'));
        if (!ok) ch.removeAttribute(a.name);
      }
      if (tag === 'A') {
        const h = (ch.getAttribute('href') || '').trim();
        if (!SAFE_HREF.test(h)) ch.removeAttribute('href');
        else if (/^(https?:|mailto:|tel:)/i.test(h)) { ch.setAttribute('target', '_blank'); ch.setAttribute('rel', 'noopener noreferrer'); }
      }
      walk(ch);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}
/** Hiển thị HTML có định dạng đã làm sạch (dùng raw sau khi đã làm sạch hai lớp). */
export const richView = (h) => html`<div class="rte-view">${raw(cleanHtml(h))}</div>`;

/**
 * Gắn trình soạn thảo có định dạng vào host. opts: { html, readOnly, placeholder, onChange(html), minHeight }.
 * Trả về { getHtml(), setHtml(h), setReadOnly(ro), focus(), isEmpty(), body }.
 */
export function mountRichEditor(host, { html: init = '', readOnly = false, placeholder = 'Nhập nội dung…', onChange, minHeight = 320 } = {}) {
  loadCss('/css/m-drive.css');
  const btn = (cmd, label, title) => html`<button type="button" class="btn xs ghost" data-cmd="${cmd}" title="${title}">${label}</button>`;
  host.innerHTML = String(html`<div class="rte ${readOnly ? 'ro' : ''}">
    <div class="rte-bar" role="toolbar" aria-label="Thanh công cụ định dạng">
      <select data-block title="Kiểu đoạn" aria-label="Kiểu đoạn"><option value="p">Đoạn văn</option><option value="h1">Tiêu đề 1</option><option value="h2">Tiêu đề 2</option><option value="h3">Tiêu đề 3</option><option value="blockquote">Trích dẫn</option></select>
      <span class="rte-sep"></span>
      ${btn('bold', raw('<b>B</b>'), 'Đậm (Ctrl+B)')}${btn('italic', raw('<i>I</i>'), 'Nghiêng (Ctrl+I)')}${btn('underline', raw('<u>U</u>'), 'Gạch chân (Ctrl+U)')}${btn('strikeThrough', raw('<s>S</s>'), 'Gạch ngang')}
      <span class="rte-sep"></span>
      ${btn('insertUnorderedList', html`${icon('list', 'sm')} Chấm`, 'Danh sách dấu chấm')}${btn('insertOrderedList', '1. Số', 'Danh sách đánh số')}
      ${btn('table', html`${icon('grid', 'sm')} Bảng`, 'Chèn bảng')}${btn('link', html`${icon('link', 'sm')} Liên kết`, 'Chèn liên kết')}${btn('unlink', 'Bỏ liên kết', 'Bỏ liên kết đang chọn')}
      ${btn('insertHorizontalRule', 'Kẻ ngang', 'Chèn đường kẻ ngang')}${btn('removeFormat', 'Xóa định dạng', 'Xóa định dạng chữ đang chọn')}
      <span class="rte-sep"></span>
      ${btn('undo', icon('undo', 'sm'), 'Hoàn tác (Ctrl+Z)')}${btn('redo', 'Làm lại', 'Làm lại (Ctrl+Y)')}
    </div>
    <div class="rte-body" data-placeholder="${placeholder}" style="min-height:${Number(minHeight) || 320}px" spellcheck="true"></div></div>`);
  const root = $('.rte', host);
  const body = $('.rte-body', host);
  const bar = $('.rte-bar', host);
  body.innerHTML = cleanHtml(init);
  let ro = false;
  function setReadOnly(v) {
    ro = !!v;
    body.contentEditable = ro ? 'false' : 'true';
    root.classList.toggle('ro', ro);
    $$('button,select', bar).forEach((b) => { b.disabled = ro; });
  }
  setReadOnly(readOnly);
  try { document.execCommand('defaultParagraphSeparator', false, 'p'); document.execCommand('styleWithCSS', false, false); } catch (_) { /* trình duyệt cũ */ }
  let saved = null;
  const saveSel = () => { const s = window.getSelection(); if (s.rangeCount && body.contains(s.anchorNode)) saved = s.getRangeAt(0).cloneRange(); };
  const restoreSel = () => { body.focus(); if (saved) { const s = window.getSelection(); s.removeAllRanges(); s.addRange(saved); } };
  const changed = () => { if (onChange) onChange(); };
  const exec = (cmd, val = null) => { restoreSel(); document.execCommand(cmd, false, val); saveSel(); changed(); };
  bar.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
  body.addEventListener('keyup', saveSel); body.addEventListener('mouseup', saveSel); body.addEventListener('blur', saveSel);
  body.addEventListener('input', changed);
  body.addEventListener('paste', (e) => {
    if (ro) return;
    e.preventDefault();
    const text = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
    document.execCommand('insertText', false, text);
    changed();
  });
  body.addEventListener('drop', (e) => { if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) e.preventDefault(); });
  body.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (a && (ro || e.ctrlKey || e.metaKey)) { e.preventDefault(); window.open(a.getAttribute('href'), '_blank', 'noopener'); }
  });
  $('[data-block]', bar).addEventListener('change', (e) => { exec('formatBlock', `<${e.target.value}>`); e.target.value = 'p'; });
  on(bar, 'click', '[data-cmd]', async (e, b) => {
    if (ro) return;
    const cmd = b.dataset.cmd;
    if (cmd === 'link') {
      saveSel();
      const url = await promptDialog({ title: 'Chèn liên kết', label: 'Địa chỉ (https://…, mailto:…, hoặc đường dẫn nội bộ như #/drive?folder=12)', required: true, placeholder: 'https://' });
      if (!url) return;
      const u = url.trim();
      if (!SAFE_HREF.test(u)) { toast('Liên kết không hợp lệ. Chỉ chấp nhận http, https, mailto, tel hoặc đường dẫn nội bộ', 'warning'); return; }
      const sel = saved && !saved.collapsed;
      if (sel) exec('createLink', u);
      else exec('insertHTML', `<a href="${u.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}">${u.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</a>&nbsp;`);
      return;
    }
    if (cmd === 'table') {
      saveSel();
      const r = await formModal({
        title: 'Chèn bảng', size: 'sm', submitText: 'Chèn', values: { rows: 3, cols: 3, head: true },
        fields: [{ name: 'rows', label: 'Số dòng', type: 'number', min: 1, max: 50, required: true }, { name: 'cols', label: 'Số cột', type: 'number', min: 1, max: 12, required: true },
          { name: 'head', label: 'Tiêu đề bảng', type: 'checkbox', checkLabel: 'Dòng đầu là tiêu đề cột' }],
      });
      if (!r) return;
      const rows = Math.min(50, Math.max(1, Number(r.rows) || 1)); const cols = Math.min(12, Math.max(1, Number(r.cols) || 1));
      let t = '<table><tbody>';
      for (let i = 0; i < rows; i++) { t += '<tr>'; for (let j = 0; j < cols; j++) t += r.head && i === 0 ? `<th>Cột ${j + 1}</th>` : '<td><br></td>'; t += '</tr>'; }
      exec('insertHTML', `${t}</tbody></table><p><br></p>`);
      return;
    }
    exec(cmd);
  });
  return {
    body,
    getHtml: () => cleanHtml(body.innerHTML),
    setHtml: (h) => { body.innerHTML = cleanHtml(h); },
    setReadOnly,
    focus: () => body.focus(),
    isEmpty: () => !body.textContent.trim() && !body.querySelector('table,hr'),
  };
}

/** Mở cửa sổ in nội dung (HTML đã làm sạch) qua trình duyệt. */
export function printHtml(title, h) {
  const w = window.open('', '_blank');
  if (!w) { toast('Trình duyệt đã chặn cửa sổ in. Hãy cho phép cửa sổ bật lên.', 'warning'); return; }
  const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  w.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    @page { size: A4; margin: 20mm 15mm 20mm 30mm; }
    body { font-family: 'Times New Roman', serif; font-size: 13pt; line-height: 1.45; color: #000; }
    h1 { font-size: 16pt; } h2 { font-size: 14pt; } h3, h4 { font-size: 13pt; }
    table { border-collapse: collapse; width: 100%; margin: 6pt 0; } td, th { border: 1px solid #555; padding: 4pt 6pt; vertical-align: top; }
    blockquote { margin: 6pt 0 6pt 18pt; padding-left: 8pt; border-left: 2px solid #999; } a { color: #000; }
  </style></head><body>${cleanHtml(h)}</body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => { try { w.print(); } catch (_) { /* bỏ qua */ } }, 250);
}

// ================================================================== Tiện ích
function levelBadge(level) {
  if (level >= L.MANAGE) return badge('Quản lý', 'green');
  if (level >= L.EDIT) return badge('Chỉnh sửa', 'orange');
  if (level >= L.ADD) return badge('Xem, thêm mới', 'cyan');
  if (level >= L.VIEW) return badge('Chỉ xem', 'gray');
  return badge('Không có quyền', 'red');
}
function itemIcon(it) {
  if (it.type === 'folder') return html`<span class="drv-ic folder">${icon('folder')}</span>`;
  if (isDoc(it)) return html`<span class="drv-ic doc">${icon('edit')}</span>`;
  return html`<span class="muted">${icon(IMG.test(it.mime || '') ? 'image' : 'file-text')}</span>`;
}
function previewFile(f) {
  const fid = f.current_file_id;
  if (IMG.test(f.mime || '')) {
    modal({
      title: f.name, size: 'xl',
      body: html`<div style="text-align:center;background:var(--surface-2);border-radius:8px;padding:8px"><img src="${fileUrl(fid, true)}" alt="${f.name}" style="max-width:100%;max-height:72vh"></div>`,
      footer: html`<a class="btn" href="${fileUrl(fid, true)}" target="_blank" rel="noopener">${icon('external-link', 'sm')} Mở tab mới</a><a class="btn primary" href="${fileUrl(fid)}">${icon('download', 'sm')} Tải xuống</a>`,
    });
  } else if (TAB_PREVIEW.test(f.mime || '')) {
    window.open(fileUrl(fid, true), '_blank', 'noopener');
  } else {
    toast('Định dạng này không xem trước được, hãy tải xuống để mở', 'warning');
  }
}
const canPreview = (f) => !isDoc(f) && (IMG.test(f.mime || '') || TAB_PREVIEW.test(f.mime || ''));
async function toggleFavorite(it, onDone) {
  try {
    const r = await api.post('/drive/favorites', { item_type: it.type, item_id: it.id, favorite: !it.favorite });
    it.favorite = r.favorite;
    toast(r.favorite ? 'Đã thêm vào Yêu thích' : 'Đã bỏ khỏi Yêu thích', 'success');
    if (onDone) onDone();
  } catch (e) { toastError(e); }
}
let quotaCache = null;
async function loadQuota(force = false) {
  if (!quotaCache || force) { try { quotaCache = await api.get('/drive/quota'); } catch (_) { quotaCache = null; } }
  return quotaCache;
}
/** Hạn mức áp dụng cho vị trí đích (chỉ biết được với Tài liệu của tôi và phòng mình truy cập được). */
function quotaFor(q, data) {
  if (!q || !data) return null;
  if (data.space === 'my' && (!data.folder || data.folder.owner_id === store.me.id)) return q.user;
  if (data.space === 'dept') return (q.depts || []).find((d) => d.id === data.dept_id) || null;
  return null;
}
function quotaBar(info, label) {
  if (!info) return '';
  if (info.unlimited) return html`<div class="drv-quota small muted">${icon('database', 'sm')} ${label}: đã dùng ${fmtSize(info.used)}, không giới hạn</div>`;
  const tone = info.pct >= 95 ? 'red' : info.pct >= 80 ? 'orange' : '';
  return html`<div class="drv-quota small">${icon('database', 'sm')}<span>${label}: đã dùng <b>${fmtSize(info.used)}</b> trên ${fmtSize(info.quota_bytes)}</span>
    <div class="drv-quota-bar">${progressBar(info.pct, tone)}</div><span class="${info.pct >= 95 ? 'text-danger' : 'muted'}">${String(info.pct).replace('.', ',')}%</span></div>`;
}

// ================================================================== Hộp thoại
async function openNewVersion(f) {
  return formModal({
    title: `Tải phiên bản mới — ${f.name}`, size: 'sm',
    intro: html`<div class="small muted">Phiên bản hiện tại (v${f.version}) được giữ trong lịch sử, có thể tải lại hoặc khôi phục bất cứ lúc nào.</div>`,
    fields: [
      { name: 'file_ids', label: 'Tệp phiên bản mới', type: 'files', required: true },
      { name: 'note', label: 'Ghi chú thay đổi', type: 'textarea', rows: 2, placeholder: 'VD: Cập nhật số liệu theo ý kiến Giám đốc' },
    ],
    onSubmit: async (v) => {
      if (v.file_ids.length > 1) throw new Error('Chỉ chọn MỘT tệp cho phiên bản mới');
      const r = await api.post(`/drive/files/${f.id}/versions`, { file_id: v.file_ids[0], note: v.note });
      toast(`Đã cập nhật lên phiên bản ${r.version}`, 'success');
      return r;
    },
  });
}

async function openShare(type, id, onChanged) {
  const m = modal({
    title: 'Chia sẻ', size: 'lg', body: loading(), footer: html`<button class="btn primary" data-close>Xong</button>`,
    onClose: () => { if (onChanged) onChanged(); },
  });
  async function load() {
    let s;
    try { s = await api.get('/drive/shares', { item_type: type, item_id: id }); } catch (e) { m.body.innerHTML = String(html`<div class="text-danger">${e.message}</div>`); return; }
    m.setTitle(`Chia sẻ ${type === 'folder' ? 'thư mục' : 'tệp'}: ${s.item.name}`);
    const who = (x) => (x.target_type === 'user' ? userCell(x.target_id) : html`<span class="row">${icon('users', 'sm')} ${x.target_name}</span>`);
    const permBadge = (p) => badge(p === 'edit' ? 'Chỉnh sửa' : 'Xem', p === 'edit' ? 'orange' : 'blue');
    m.body.innerHTML = String(html`<div class="section-title mb">Chia sẻ thêm cho người dùng / phòng ban</div>
      <div data-form></div>
      <div class="row mt"><span class="small muted">Người được chia sẻ sẽ nhận thông báo.</span><button class="btn primary ml-auto" data-share>${icon('send', 'sm')} Chia sẻ</button></div>
      <div class="section-title mt mb">Đang được chia sẻ</div>
      ${s.direct.length || s.inherited.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Người / phòng</th><th>Quyền</th><th>Ghi chú</th><th></th></tr></thead><tbody>
        ${s.direct.map((x) => html`<tr><td>${who(x)}</td>
          <td><select data-perm="${x.id}" style="width:auto"><option value="view" ${x.permission === 'view' ? raw('selected') : ''}>Xem</option><option value="edit" ${x.permission === 'edit' ? raw('selected') : ''}>Chỉnh sửa</option></select></td>
          <td class="small muted">${x.created_by_name || ''}, ${relTime(x.created_at)}</td>
          <td><button class="btn xs ghost" data-unshare="${x.id}" title="Ngừng chia sẻ">${icon('x', 'sm')}</button></td></tr>`)}
        ${s.inherited.map((x) => html`<tr><td>${who(x)}</td><td>${permBadge(x.permission)}</td><td class="small muted">Kế thừa từ thư mục “${x.from_folder_name}”</td><td></td></tr>`)}
      </tbody></table></div>` : html`<div class="muted small">Chưa chia sẻ riêng cho ai.</div>`}
      <p class="small muted mt"><b>Xem</b>: xem, tải xuống. <b>Chỉnh sửa</b>: thêm tệp/thư mục con, đổi tên, tải phiên bản mới, soạn thảo, di chuyển, xóa vào thùng rác.
      Chia sẻ một thư mục áp dụng cho toàn bộ tài liệu bên trong.</p>`);
    const form = renderFields($('[data-form]', m.body), [
      { name: 'user_ids', label: 'Người dùng', type: 'users', placeholder: 'Tìm theo tên, phòng…' },
      { name: 'dept_ids', label: 'Phòng ban (mọi thành viên phòng)', type: 'checks', options: store.depts.map((d) => ({ value: d.id, label: d.name })) },
      { name: 'permission', label: 'Quyền', type: 'radio', options: [{ value: 'view', label: 'Xem' }, { value: 'edit', label: 'Chỉnh sửa' }] },
    ], { permission: 'view' });
    $('[data-share]', m.body).addEventListener('click', async (e) => {
      const v = form.getValues();
      if (!(v.user_ids || []).length && !(v.dept_ids || []).length) { toast('Chọn người dùng hoặc phòng ban để chia sẻ', 'warning'); return; }
      e.target.disabled = true;
      try {
        const r = await api.post('/drive/shares', { item_type: type, item_id: id, user_ids: v.user_ids || [], dept_ids: (v.dept_ids || []).map(Number), permission: v.permission || 'view' });
        toast(`Đã chia sẻ cho ${r.count} người/phòng`, 'success'); await load();
      } catch (err) { toastError(err); e.target.disabled = false; }
    });
  }
  on(m.body, 'change', '[data-perm]', async (e, t) => {
    try { await api.put(`/drive/shares/${t.dataset.perm}`, { permission: t.value }); toast('Đã cập nhật quyền', 'success'); } catch (err) { toastError(err); }
  });
  on(m.body, 'click', '[data-unshare]', async (e, t) => {
    if (!(await confirmDialog('Ngừng chia sẻ với người / phòng này?', { danger: true, okText: 'Ngừng chia sẻ' }))) return;
    try { await api.del(`/drive/shares/${t.dataset.unshare}`); toast('Đã ngừng chia sẻ', 'success'); await load(); } catch (err) { toastError(err); }
  });
  await load();
}

/** Di chuyển (mode 'move') hoặc sao chép (mode 'copy') danh sách mục. */
async function openMove(items, onDone, mode = 'move') {
  let targets;
  try { targets = await api.get('/drive/targets'); } catch (e) { toastError(e); return; }
  if (!targets.length) { toast(`Không có vị trí nào bạn được phép ${mode === 'copy' ? 'sao chép' : 'chuyển'} tới`, 'warning'); return; }
  const copy = mode === 'copy';
  const r = await formModal({
    title: `${copy ? 'Sao chép' : 'Di chuyển'} ${items.length} mục`, size: 'lg', submitText: copy ? 'Sao chép' : 'Di chuyển',
    intro: copy
      ? html`<div class="small muted">Sao chép thư mục gồm toàn bộ thư mục con và tệp bên trong (phiên bản hiện hành). Bản sao do bạn tạo, không mang theo chia sẻ cũ. Dung lượng bản sao tính vào hạn mức của nơi nhận.</div>`
      : html`<div class="small muted">Chuyển sang không gian khác (ví dụ từ Tài liệu của tôi sang Tài liệu phòng) cần quyền quản lý đối với tài liệu.</div>`,
    fields: [{ name: 'target', label: copy ? 'Sao chép tới' : 'Chuyển tới', type: 'select', required: true, full: true, options: targets.map((t) => ({ value: t.key, label: t.label })) }],
    onSubmit: async (v) => {
      const t = targets.find((x) => x.key === v.target);
      return api.post(copy ? '/drive/copy' : '/drive/move', { items, folder_id: t.folder_id, space: t.space, dept_id: t.dept_id });
    },
  });
  if (!r) return;
  if (copy) toast(`Đã sao chép ${r.folders ? `${r.folders} thư mục, ` : ''}${r.files} tệp`, 'success');
  else toast(r.moved ? `Đã di chuyển ${r.moved} mục` : 'Tài liệu đã ở vị trí này', 'success');
  quotaCache = null;
  onDone();
}

async function openStats() {
  let s;
  try { s = await api.get('/drive/stats'); } catch (e) { toastError(e); return; }
  const rows = [...s.items, s.personal_total, s.total].filter(Boolean);
  const max = Math.max(1, ...rows.map((r) => r.all_size));
  const q = await loadQuota(true);
  modal({
    title: 'Thống kê dung lượng lưu trữ', size: 'lg',
    body: html`${q ? html`<div class="stack mb">${quotaBar(q.user, 'Tài liệu của tôi')}${(q.depts || []).map((d) => quotaBar(d, `Tài liệu phòng ${d.name}`))}</div>` : ''}
      <div class="table-wrap"><table class="table"><thead><tr><th>Không gian</th><th class="num">Số tệp</th><th class="num">Bản hiện hành</th><th class="num">Gồm phiên bản cũ</th><th style="min-width:130px"></th><th class="num">Thùng rác</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr><td>${r === s.total ? html`<b>${r.label}</b>` : r.label}</td><td class="num">${r.files}</td><td class="num">${fmtSize(r.size)}</td>
        <td class="num">${fmtSize(r.all_size)}</td><td>${progressBar(Math.round((r.all_size / max) * 100))}</td>
        <td class="num small">${r.trash_files ? `${r.trash_files} tệp, ${fmtSize(r.trash_size)}` : '—'}</td></tr>`)}</tbody></table></div>
      <p class="small muted mt">Dung lượng tính cả các phiên bản cũ và mục trong thùng rác (đến khi xóa vĩnh viễn). Tài liệu trong thùng rác tự động xóa vĩnh viễn sau 30 ngày.</p>`,
    footer: html`<button class="btn primary" data-close>Đóng</button>`,
  });
}

/** Quản trị hạn mức dung lượng (quyền drive.quota.manage). */
async function openQuotaAdmin() {
  const m = modal({ title: 'Hạn mức dung lượng Tài liệu', size: 'xl', body: loading(), footer: html`<button class="btn primary" data-close>Đóng</button>` });
  let data = null; let tab = 'users'; let q = '';
  const mbText = (n) => (n ? `${Number(n).toLocaleString('vi-VN')} MB` : 'Không giới hạn');
  function render() {
    const nq = q.trim().toLowerCase();
    const rows = (tab === 'users' ? data.users : data.depts).filter((r) => !nq || `${r.full_name || r.name} ${r.username || ''} ${r.department_name || ''}`.toLowerCase().includes(nq));
    m.body.innerHTML = String(html`<div class="card card-body mb">
        <div class="bold mb">Hạn mức mặc định</div>
        <div class="row wrap"><label class="small">Mỗi người (MB) <input type="number" min="0" data-def="user_mb" value="${data.defaults.user_mb}" style="width:140px"></label>
          <label class="small">Mỗi phòng (MB) <input type="number" min="0" data-def="dept_mb" value="${data.defaults.dept_mb}" style="width:140px"></label>
          <button class="btn sm primary" data-savedef>Lưu mặc định</button></div>
        <div class="small muted mt">Nhập 0 để không giới hạn. Hạn mức tính cả phiên bản cũ và mục trong thùng rác; Tài liệu chung cơ quan không giới hạn.</div></div>
      <div class="row wrap mb"><div class="btn-group"><button class="btn sm ${tab === 'users' ? 'active' : ''}" data-tab="users">Theo người (${data.users.length})</button><button class="btn sm ${tab === 'depts' ? 'active' : ''}" data-tab="depts">Theo phòng (${data.depts.length})</button></div>
        <input type="search" placeholder="Lọc theo tên…" value="${q}" data-q style="max-width:280px"></div>
      <div class="table-wrap" style="max-height:52vh"><table class="table"><thead><tr><th>${tab === 'users' ? 'Người dùng' : 'Phòng'}</th>${tab === 'users' ? html`<th>Phòng</th>` : ''}<th class="num">Đã dùng</th><th class="num">Hạn mức</th><th style="min-width:120px"></th><th></th></tr></thead>
      <tbody>${rows.length ? rows.map((r) => html`<tr><td>${r.full_name || r.name}</td>${tab === 'users' ? html`<td class="small">${r.department_name || ''}</td>` : ''}
        <td class="num">${fmtSize(r.used)}</td><td class="num">${mbText(r.quota_mb)}${r.custom ? html` ${badge('Riêng', 'violet')}` : ''}</td>
        <td>${r.unlimited ? '' : progressBar(r.pct, r.pct >= 95 ? 'red' : r.pct >= 80 ? 'orange' : '')}</td>
        <td class="nowrap"><button class="btn xs" data-edit="${r.id}">${icon('edit', 'sm')} Đổi</button></td></tr>`) : html`<tr><td colspan="6">${empty('Không có dữ liệu phù hợp')}</td></tr>`}</tbody></table></div>`);
  }
  async function load() { data = await api.get('/drive/quotas'); render(); }
  on(m.body, 'click', '[data-tab]', (e, t) => { tab = t.dataset.tab; render(); });
  on(m.body, 'input', '[data-q]', (e, t) => { q = t.value; const pos = t.selectionStart; render(); const i = $('[data-q]', m.body); i.focus(); i.setSelectionRange(pos, pos); });
  on(m.body, 'click', '[data-savedef]', async () => {
    try {
      await api.put('/drive/quotas/defaults', { user_mb: Number($('[data-def=user_mb]', m.body).value), dept_mb: Number($('[data-def=dept_mb]', m.body).value) });
      toast('Đã lưu hạn mức mặc định', 'success'); quotaCache = null; await load();
    } catch (e) { toastError(e); }
  });
  on(m.body, 'click', '[data-edit]', async (e, t) => {
    const scope = tab === 'users' ? 'user' : 'dept';
    const row = (tab === 'users' ? data.users : data.depts).find((x) => String(x.id) === t.dataset.edit);
    const r = await formModal({
      title: `Hạn mức: ${row.full_name || row.name}`, size: 'sm', values: { mode: row.custom ? 'custom' : 'default', quota_mb: row.quota_mb },
      fields: [
        { name: 'mode', label: 'Áp dụng', type: 'radio', options: [{ value: 'default', label: `Theo mặc định (${mbText(scope === 'user' ? data.defaults.user_mb : data.defaults.dept_mb)})` }, { value: 'custom', label: 'Đặt riêng' }] },
        { name: 'quota_mb', label: 'Hạn mức riêng (MB, 0 = không giới hạn)', type: 'number', min: 0 },
      ],
      onChange: (v, f) => f.show('quota_mb', v.mode === 'custom'),
      onSubmit: (v) => api.put('/drive/quotas', { scope, target_id: row.id, quota_mb: v.mode === 'custom' ? Number(v.quota_mb || 0) : null }),
    });
    if (r) { toast('Đã cập nhật hạn mức', 'success'); quotaCache = null; await load(); }
  });
  try { await load(); } catch (e) { m.body.innerHTML = String(html`<div class="text-danger">${e.message}</div>`); }
}

async function openFileDetail(id, { onChanged } = {}) {
  let f;
  try { f = await api.get(`/drive/files/${id}`); } catch (e) { toastError(e); return; }
  const isImg = IMG.test(f.mime || '');
  const live = !f.trashed;
  const doc = isDoc(f);
  const m = modal({
    title: f.name, size: 'lg',
    body: html`${f.trashed ? html`<div class="mb">${badge('Tệp đang ở thùng rác', 'red')}</div>` : ''}
      ${f.lock && !f.lock.mine ? html`<div class="mb">${badge(`${f.lock.user_name} đang sửa, khóa đến ${fmtTime(f.lock.expires_at)}`, 'orange')}</div>` : ''}
      ${isImg ? html`<div class="mb" style="text-align:center;background:var(--surface-2);border-radius:8px;padding:8px"><img src="${fileUrl(f.current_file_id, true)}" alt="" style="max-width:100%;max-height:45vh"></div>` : ''}
      <div class="detail-grid mb">
        <div class="k">Loại</div><div>${doc ? badge('Tài liệu soạn thảo', 'blue') : html`<span class="muted small">${f.mime || ''}</span>`}</div>
        <div class="k">Vị trí</div><div>${f.location}</div>
        <div class="k">Kích thước</div><div>${fmtSize(f.size)}</div>
        <div class="k">Phiên bản hiện hành</div><div>${badge(`v${f.version}`, 'blue')}</div>
        <div class="k">Người tạo</div><div>${f.created_by_name || '—'}, ${fmtDateTime(f.created_at)}</div>
        <div class="k">Cập nhật lần cuối</div><div>${f.updated_by_name || '—'}, ${fmtDateTime(f.updated_at)}</div>
        <div class="k">Mô tả</div><div class="pre">${f.description ? textToHtml(f.description) : html`<span class="muted">—</span>`}</div>
        <div class="k">Quyền của bạn</div><div>${levelBadge(f.level)}${f.shared ? html` ${badge('Đang được chia sẻ', 'violet')}` : ''}${f.favorite ? html` ${badge('Yêu thích', 'orange')}` : ''}</div>
      </div>
      <div class="section-title mb">Lịch sử phiên bản (${f.versions.length})</div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Phiên bản</th><th>${doc ? 'Ghi chú' : 'Tên tệp tải lên'}</th><th class="num">Kích thước</th><th>Người lưu</th><th>Thời gian</th>${doc ? '' : html`<th>Ghi chú</th>`}<th></th></tr></thead>
      <tbody>${f.versions.map((v) => html`<tr><td class="nowrap">${badge(`v${v.version}`, v.version === f.version ? 'green' : 'gray')}${v.version === f.version ? html` <span class="small muted">hiện hành</span>` : ''}</td>
        <td class="small">${doc ? (v.note || '') : (v.name || '')}</td><td class="num small">${fmtSize(v.size)}</td><td class="small">${v.created_by_name || ''}</td>
        <td class="small nowrap">${fmtDateTime(v.created_at)}</td>${doc ? '' : html`<td class="small">${v.note || ''}</td>`}
        <td class="nowrap">${doc ? '' : html`<a class="btn xs ghost" href="${fileUrl(v.file_id)}" title="Tải phiên bản này">${icon('download', 'sm')}</a>`}
          ${!doc && f.can.edit && live && v.version !== f.version ? html`<button class="btn xs ghost" data-restore-ver="${v.id}" title="Khôi phục thành phiên bản hiện hành">${icon('undo', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>
      ${doc ? html`<div class="small muted mt">Xem, khôi phục phiên bản tài liệu soạn thảo trong trình soạn thảo (nút “Lịch sử phiên bản”).</div>` : ''}`,
    footer: html`${f.can.manage && live ? html`<button class="btn left" data-x="share">${icon('users', 'sm')} Chia sẻ</button>` : ''}
      ${live ? html`<button class="btn ghost" data-x="fav" title="${f.favorite ? 'Bỏ khỏi Yêu thích' : 'Thêm vào Yêu thích'}">${icon('star', 'sm')} ${f.favorite ? 'Bỏ yêu thích' : 'Yêu thích'}</button>
        <button class="btn ghost" data-x="link" title="Sao chép liên kết nội bộ">${icon('link', 'sm')} Liên kết</button>` : ''}
      ${!doc && f.can.edit && live ? html`<button class="btn" data-x="version">${icon('upload', 'sm')} Tải phiên bản mới</button>` : ''}
      ${live && f.text_editable ? html`<a class="btn" href="#/drive/text/${f.id}" data-close>${icon('edit', 'sm')} ${f.can.edit ? 'Sửa trực tiếp' : 'Xem nội dung'}</a>` : ''}
      ${doc && live ? html`<a class="btn" href="#/drive/doc/${f.id}" data-close>${icon('edit', 'sm')} ${f.can.edit ? 'Mở trình soạn thảo' : 'Xem tài liệu'}</a>` : ''}
      ${canPreview(f) ? html`<button class="btn" data-x="preview">${icon('eye', 'sm')} Xem</button>` : ''}
      <a class="btn primary" href="${downloadUrl(f)}">${icon('download', 'sm')} ${doc ? 'Xuất Word' : 'Tải xuống'}</a>`,
  });
  const reopen = () => { if (onChanged) onChanged(); openFileDetail(f.id, { onChanged }); };
  on(m.el, 'click', '[data-x=share]', () => { m.close(); openShare('file', f.id, onChanged); });
  on(m.el, 'click', '[data-x=preview]', () => previewFile(f));
  on(m.el, 'click', '[data-x=fav]', () => { m.close(); toggleFavorite({ type: 'file', id: f.id, favorite: f.favorite }, reopen); });
  on(m.el, 'click', '[data-x=link]', () => copyLink({ type: 'file', id: f.id, kind: f.kind }));
  on(m.el, 'click', '[data-x=version]', async () => { m.close(); if (await openNewVersion(f)) reopen(); });
  on(m.el, 'click', '[data-restore-ver]', async (e, b) => {
    if (!(await confirmDialog('Khôi phục phiên bản này thành phiên bản hiện hành? (Phiên bản hiện tại vẫn được giữ trong lịch sử)', { okText: 'Khôi phục' }))) return;
    try { const r = await api.post(`/drive/files/${f.id}/versions/${b.dataset.restoreVer}/restore`); toast(`Đã khôi phục (phiên bản ${r.version})`, 'success'); m.close(); reopen(); } catch (err) { toastError(err); }
  });
}

// ================================================================== Bảng tài liệu
function itemsTable(folders, files, { mode = 'browse' } = {}) {
  if (!folders.length && !files.length) {
    const txt = {
      browse: 'Thư mục trống', shared: 'Chưa có tài liệu nào được chia sẻ với bạn', trash: 'Thùng rác trống', search: 'Không tìm thấy tài liệu phù hợp',
      favorites: 'Chưa có tài liệu yêu thích. Mở menu thao tác của tệp, thư mục và chọn “Thêm vào Yêu thích”.', recent: 'Chưa xem tài liệu nào gần đây',
    }[mode];
    return empty(txt, { trash: 'trash', favorites: 'star', recent: 'clock' }[mode] || 'folder');
  }
  const sel = (it) => html`<td style="width:30px"><input type="checkbox" data-sel="${keyOf(it)}"></td>`;
  const nameCell = (it) => html`<td style="min-width:220px"><div class="row">${itemIcon(it)}<span class="${it.type === 'folder' ? 'bold' : ''}" style="word-break:break-word">${it.name}</span>
      ${isDoc(it) ? badge('Soạn thảo', 'blue') : ''}${it.type === 'file' && it.version > 1 ? badge(`v${it.version}`, 'gray') : ''}
      ${it.favorite && mode !== 'favorites' ? html`<span class="drv-fav" title="Yêu thích">${icon('star', 'sm')}</span>` : ''}
      ${it.shared && mode !== 'shared' ? html`<span class="muted" title="Đang được chia sẻ">${icon('users', 'sm')}</span>` : ''}</div>
      ${it.description ? html`<div class="small muted ellipsis" style="max-width:460px;margin-left:26px">${it.description}</div>` : ''}
      ${['search', 'favorites', 'recent'].includes(mode) ? html`<div class="small muted" style="margin-left:26px">${it.location}</div>` : ''}</td>`;
  const size = (it) => (it.type === 'folder' ? `${it.item_count ?? 0} mục` : fmtSize(it.size));
  const menuBtn = (it) => html`<td><button class="btn xs ghost" data-menu="${keyOf(it)}" title="Thao tác">${icon('more')}</button></td>`;
  let head; let row;
  if (mode === 'trash') {
    head = html`<th></th><th>Tên</th><th>Vị trí gốc</th><th>Người xóa</th><th>Thời gian xóa</th><th>Tự xóa sau</th><th></th>`;
    row = (it) => html`<tr>${sel(it)}${nameCell(it)}<td class="small">${it.location}</td><td class="small">${it.deleted_by_name || ''}</td>
      <td class="small nowrap">${fmtDateTime(it.deleted_at)}</td><td class="small nowrap ${it.days_left <= 3 ? 'text-danger' : ''}">${it.days_left} ngày</td>
      <td class="nowrap">${it.can.restore ? html`<button class="btn xs" data-restore="${keyOf(it)}">${icon('undo', 'sm')} Khôi phục</button>` : ''}
        ${it.can.purge ? html`<button class="btn xs ghost" data-purge="${keyOf(it)}" title="Xóa vĩnh viễn">${icon('trash', 'sm')}</button>` : ''}</td></tr>`;
  } else if (mode === 'shared') {
    head = html`<th></th><th>Tên</th><th>Người chia sẻ</th><th>Quyền</th><th>Ngày chia sẻ</th><th class="num">Kích thước</th><th></th>`;
    row = (it) => html`<tr class="clickable" data-open="${keyOf(it)}">${sel(it)}${nameCell(it)}<td class="small">${it.shared_by_name || ''}${it.share_target === 'dept' ? html` <span class="muted">(qua phòng)</span>` : ''}</td>
      <td>${levelBadge(it.level)}</td><td class="small nowrap">${fmtDateTime(it.shared_at)}</td><td class="num small nowrap">${size(it)}</td>${menuBtn(it)}</tr>`;
  } else if (mode === 'recent' || mode === 'favorites') {
    const tk = mode === 'recent' ? 'viewed_at' : 'favorited_at';
    head = html`<th></th><th>Tên</th><th>Quyền</th><th>${mode === 'recent' ? 'Xem lúc' : 'Thêm lúc'}</th><th class="num">Kích thước</th><th></th>`;
    row = (it) => html`<tr class="clickable" data-open="${keyOf(it)}">${sel(it)}${nameCell(it)}<td>${levelBadge(it.level)}</td>
      <td class="small nowrap" title="${fmtDateTime(it[tk])}">${relTime(it[tk])}</td><td class="num small nowrap">${size(it)}</td>${menuBtn(it)}</tr>`;
  } else {
    head = html`<th><input type="checkbox" data-selall title="Chọn tất cả"></th><th>Tên</th><th>Người tạo</th><th>Cập nhật</th><th class="num">Kích thước</th><th></th>`;
    row = (it) => html`<tr class="clickable" data-open="${keyOf(it)}">${sel(it)}${nameCell(it)}<td class="small">${it.created_by_name || ''}</td>
      <td class="small nowrap" title="${fmtDateTime(it.updated_at)}">${relTime(it.updated_at)}${it.updated_by_name && it.type === 'file' ? html`<div class="muted">${it.updated_by_name}</div>` : ''}</td>
      <td class="num small nowrap">${size(it)}</td>${menuBtn(it)}</tr>`;
  }
  const list = mode === 'recent' ? [...folders, ...files].sort((a, b) => String(b.viewed_at).localeCompare(String(a.viewed_at))) : [...folders, ...files];
  return html`<div class="table-wrap" style="border:0;border-radius:0"><table class="table"><thead><tr>${head}</tr></thead><tbody>${list.map(row)}</tbody></table></div>`;
}

function treeCard(rows, { currentId, rootLabel, rootHref }) {
  const kids = new Map();
  for (const r of rows) { const k = r.parent_id || 0; if (!kids.has(k)) kids.set(k, []); kids.get(k).push(r); }
  const byId = new Map(rows.map((r) => [r.id, r]));
  const open = new Set();
  let c = byId.get(currentId); let guard = 0;
  while (c && guard++ < 64) { open.add(c.id); c = byId.get(c.parent_id); }
  const node = (r, depth) => html`<a class="list-item" href="#/drive?folder=${r.id}" style="padding:6px 10px 6px ${12 + depth * 16}px;${r.id === currentId ? 'background:var(--primary-50);color:var(--primary);font-weight:600' : ''}">
      <span class="drv-ic folder">${icon('folder', 'sm')}</span><span class="ellipsis">${r.name}</span>${(kids.get(r.id) || []).length && !open.has(r.id) ? html`<span class="muted small ml-auto">${(kids.get(r.id) || []).length}</span>` : ''}</a>
    ${open.has(r.id) ? (kids.get(r.id) || []).map((ch) => node(ch, depth + 1)) : ''}`;
  return html`<div class="card"><div class="card-head">${icon('layers', 'sm')}<h3>Cây thư mục</h3></div>
    <div class="card-body tight" style="max-height:70vh;overflow:auto"><div class="list">
      <a class="list-item" href="${rootHref}" style="padding:7px 10px;${!currentId ? 'background:var(--primary-50);color:var(--primary);font-weight:600' : ''}">${icon('home', 'sm')}<span class="ellipsis">${rootLabel}</span></a>
      ${(kids.get(0) || []).map((r) => node(r, 1))}</div></div></div>`;
}

// ================================================================== Trang chính
async function drivePage(el, ctx) {
  ctx.setTitle('Tài liệu');
  loadCss('/css/m-drive.css');
  const q = ctx.query;
  const spaces = await api.get('/drive/spaces');
  const isSearch = !!(q.q && q.q.trim());
  let space = TABS.some((t) => t.key === q.space) ? q.space : 'my';
  let deptParam = q.dept || '';
  if (space === 'dept' && !deptParam && !spaces.default_dept && spaces.depts.length) deptParam = String(spaces.depts[0].id);
  let data = null; let err = null; let results = [];
  if (isSearch) {
    results = await api.get('/drive/search', { q: q.q.trim() });
  } else {
    try { data = await api.get('/drive/list', { space, dept: deptParam, folder: q.folder }); } catch (e) { err = e; }
  }
  const tab = isSearch ? 'search' : (data ? data.tab : space);
  if (data) space = data.space;
  const browse = data && ['my', 'dept', 'org'].includes(tab);
  const canAdd = !!(data && data.can_add && !isSearch && ['my', 'dept', 'org', 'shared'].includes(tab) && (tab !== 'shared' || data.folder));
  let tree = [];
  if (browse) tree = await api.get('/drive/tree', { space: data.space, dept: data.space === 'dept' ? data.dept_id : '' }).catch(() => []);
  const quota = await loadQuota(true);
  const qInfo = quotaFor(quota, data);

  // Đường dẫn breadcrumb
  let rootLabel = ''; let rootHref = '#/drive';
  if (data) {
    if (tab === 'shared') { rootLabel = 'Được chia sẻ với tôi'; rootHref = '#/drive?space=shared'; }
    else if (data.space === 'dept') { rootLabel = `Tài liệu phòng: ${data.dept_name || ''}`; rootHref = `#/drive?space=dept&dept=${data.dept_id}`; }
    else if (data.space === 'org') { rootLabel = 'Tài liệu chung cơ quan'; rootHref = '#/drive?space=org'; }
    else if (data.space === 'my') { rootLabel = data.folder ? data.space_name : 'Tài liệu của tôi'; rootHref = '#/drive?space=my'; }
    if (tab === 'trash') rootLabel = 'Thùng rác';
    if (tab === 'favorites') rootLabel = 'Yêu thích';
    if (tab === 'recent') rootLabel = 'Mới xem gần đây';
  }
  const crumbs = data && data.crumbs.length ? html`<a href="${rootHref}">${rootLabel}</a>${data.crumbs.map((c, i) => (i === data.crumbs.length - 1
    ? html` › <b>${c.name}</b>` : html` › <a href="#/drive?folder=${c.id}">${c.name}</a>`))}` : html`<b>${rootLabel}</b>`;

  const allItems = data ? [...data.folders, ...data.files] : results;
  const itemMap = new Map(allItems.map((it) => [keyOf(it), it]));
  const tabItems = TABS.filter((t) => t.key !== 'dept' || spaces.depts.length)
    .map((t) => ({ key: t.key, label: t.label, icon: t.icon, href: `#/drive?space=${t.key}${t.key === 'dept' && deptParam ? `&dept=${deptParam}` : ''}` }));
  const counts = data ? `${data.folders.length} thư mục, ${data.files.length} tệp` : '';

  let body;
  if (isSearch) {
    body = html`<div class="card"><div class="card-head">${icon('search', 'sm')}<h3>Kết quả tìm kiếm “${q.q}” (${results.length})</h3>
      <div class="actions"><button class="btn sm" data-act="clear-search">${icon('x', 'sm')} Xóa tìm kiếm</button></div></div>
      <div class="card-body tight">${itemsTable(results.filter((x) => x.type === 'folder'), results.filter((x) => x.type === 'file'), { mode: 'search' })}</div></div>`;
  } else if (err) {
    body = html`<div class="card card-body"><b class="text-danger">${icon('alert', 'sm')} ${err.message}</b></div>`;
  } else if (tab === 'trash') {
    body = html`<div class="card"><div class="card-head">${icon('trash', 'sm')}<h3>Thùng rác</h3><div class="actions"><span class="small muted">Tự động xóa vĩnh viễn sau ${data.trash_days || 30} ngày, ${counts}</span></div></div>
      <div class="card-body tight">${itemsTable(data.folders, data.files, { mode: 'trash' })}</div></div>`;
  } else if (tab === 'favorites' || tab === 'recent') {
    body = html`<div class="card"><div class="card-head">${icon(tab === 'favorites' ? 'star' : 'clock', 'sm')}<h3>${rootLabel}</h3><div class="actions"><span class="small muted">${counts}</span></div></div>
      <div class="card-body tight">${itemsTable(data.folders, data.files, { mode: tab })}</div></div>`;
  } else {
    const content = html`<div class="card" data-drop>
      <div class="card-head"><div class="breadcrumb" style="margin:0;font-size:13px">${crumbs}</div><div class="actions"><span class="small muted">${counts}</span>${data.folder ? levelBadge(data.level) : ''}
        ${data.folder ? html`<button class="btn xs ghost" data-act="favfolder" title="${data.folder.favorite ? 'Bỏ khỏi Yêu thích' : 'Thêm thư mục vào Yêu thích'}"><span class="${data.folder.favorite ? 'drv-fav' : ''}">${icon('star', 'sm')}</span></button>
          <button class="btn xs ghost" data-act="linkfolder" title="Sao chép liên kết nội bộ">${icon('link', 'sm')}</button>` : ''}</div></div>
      ${data.folder && data.folder.description ? html`<div class="small muted" style="padding:8px 16px 0">${data.folder.description}</div>` : ''}
      ${tab === 'org' && !canAdd ? html`<div class="small muted" style="padding:8px 16px 0">${icon('lock', 'sm')} Bạn có quyền xem, tải tài liệu chung. Việc cập nhật do Văn thư / Tổ chức – Nhân sự / Ban Giám đốc thực hiện.</div>` : ''}
      ${canAdd ? html`<div style="padding:10px 16px 0"><div class="dropzone" data-dz>${icon('upload', 'sm')} Kéo thả tệp vào đây để tải lên (nhiều tệp cùng lúc) hoặc <a href="#" data-act="upload">chọn tệp</a></div></div>` : ''}
      <div class="card-body tight">${itemsTable(data.folders, data.files, { mode: tab === 'shared' && !data.folder ? 'shared' : 'browse' })}</div></div>`;
    body = browse
      ? html`<div class="grid side"><div>${content}</div><div>${treeCard(tree, { currentId: data.folder ? data.folder.id : null, rootLabel, rootHref })}</div></div>`
      : content;
  }
  const quotaLine = qInfo ? quotaBar(qInfo, data.space === 'my' ? 'Tài liệu của tôi' : `Tài liệu phòng ${data.dept_name || ''}`) : '';

  el.innerHTML = String(html`${pageHead({
    title: 'Tài liệu', sub: 'Lưu trữ, soạn thảo, chia sẻ tài liệu cá nhân, của phòng và của cơ quan',
    actions: html`<button class="btn" data-act="stats">${icon('pie-chart', 'sm')} Dung lượng</button>
      ${quota && quota.can_manage ? html`<button class="btn" data-act="quota">${icon('database', 'sm')} Hạn mức</button>` : ''}
      ${canAdd ? html`<button class="btn" data-act="mkdir">${icon('folder', 'sm')} Tạo thư mục</button><button class="btn" data-act="newdoc">${icon('edit', 'sm')} Tài liệu soạn thảo</button><button class="btn primary" data-act="upload">${icon('upload', 'sm')} Tải lên</button>` : ''}`,
  })}
    ${tabs(tabItems, tab)}
    <div class="filters">
      ${tab === 'dept' && data && !data.folder && spaces.depts.length > 1 ? html`<select data-dept>${spaces.depts.map((d) => html`<option value="${d.id}" ${String(d.id) === String(data.dept_id) ? raw('selected') : ''}>${d.name}${d.mine ? ' (phòng tôi)' : ''}</option>`)}</select>` : ''}
      <input type="search" placeholder="Tìm tài liệu theo tên trong phạm vi bạn được xem…" value="${q.q || ''}" data-search>
      ${tab === 'trash' && allItems.some((x) => x.can.purge) ? html`<button class="btn sm danger ml-auto" data-act="empty-trash">${icon('trash', 'sm')} Dọn sạch thùng rác</button>` : ''}
    </div>
    ${quotaLine ? html`<div class="mb">${quotaLine}</div>` : ''}
    <div data-bulk></div>
    ${body}
    <input type="file" multiple hidden data-file-input>`);

  const reload = () => ctx.setQuery({}, { replace: true });
  const target = data ? { folder_id: data.folder ? data.folder.id : null, space: data.space, dept_id: data.dept_id || null } : null;

  // ---------------- Tải lên (nhiều tệp, kéo thả) — kiểm tra trước hạn mức của nơi nhận
  async function uploadFiles(fileList) {
    const list = [...(fileList || [])].filter((f) => f.size > 0 || f.type);
    if (!list.length) return;
    if (!canAdd) { toast('Bạn không có quyền tải tài liệu lên đây', 'warning'); return; }
    const total = list.reduce((s, f) => s + f.size, 0);
    if (qInfo && !qInfo.unlimited && qInfo.used + total > qInfo.quota_bytes) {
      toast(`Vượt hạn mức dung lượng: còn trống ${fmtSize(Math.max(0, qInfo.quota_bytes - qInfo.used))}, cần ${fmtSize(total)}. Hãy dọn bớt tài liệu (kể cả thùng rác) hoặc đề nghị nâng hạn mức.`, 'error', 7000);
      return;
    }
    const dz = $('[data-dz]', el);
    if (dz) { dz.classList.add('over'); dz.textContent = `Đang tải lên ${list.length} tệp…`; }
    let done = 0;
    try {
      for (let i = 0; i < list.length; i += UPLOAD_BATCH) {
        const up = await api.upload(list.slice(i, i + UPLOAD_BATCH));
        await api.post('/drive/files', { ...target, file_ids: up.map((f) => f.id) });
        done += up.length;
      }
      toast(`Đã tải lên ${done} tệp`, 'success');
    } catch (e) { toastError(e); if (done) toast(`Đã tải lên ${done}/${list.length} tệp`, 'warning'); }
    reload();
  }
  const fileInput = $('[data-file-input]', el);
  fileInput.addEventListener('change', () => { uploadFiles(fileInput.files); fileInput.value = ''; });
  on(el, 'click', '[data-act=upload]', (e) => { e.preventDefault(); fileInput.click(); });
  const dropEl = $('[data-drop]', el);
  if (dropEl && canAdd) {
    const dz = $('[data-dz]', el);
    dz.addEventListener('click', (e) => { if (!e.target.closest('a')) fileInput.click(); });
    dropEl.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
    dropEl.addEventListener('dragleave', (e) => { if (!dropEl.contains(e.relatedTarget)) dz.classList.remove('over'); });
    dropEl.addEventListener('drop', (e) => { e.preventDefault(); dz.classList.remove('over'); uploadFiles(e.dataTransfer.files); });
  }

  // ---------------- Thao tác chung
  on(el, 'click', '[data-act=stats]', () => openStats());
  on(el, 'click', '[data-act=quota]', () => openQuotaAdmin());
  on(el, 'click', '[data-act=mkdir]', async () => {
    const name = await promptDialog({ title: 'Tạo thư mục', label: 'Tên thư mục', required: true, okText: 'Tạo' });
    if (!name) return;
    try { await api.post('/drive/folders', { name, parent_id: target.folder_id, space: target.space, dept_id: target.dept_id }); toast('Đã tạo thư mục', 'success'); reload(); } catch (e) { toastError(e); }
  });
  on(el, 'click', '[data-act=newdoc]', async () => {
    const name = await promptDialog({ title: 'Tạo tài liệu soạn thảo', label: 'Tên tài liệu', required: true, okText: 'Tạo và soạn thảo', placeholder: 'VD: Dự thảo kế hoạch công tác tháng 12' });
    if (!name) return;
    try { const r = await api.post('/drive/docs', { name, folder_id: target.folder_id, space: target.space, dept_id: target.dept_id }); ctx.navigate(`/drive/doc/${r.id}`); } catch (e) { toastError(e); }
  });
  on(el, 'click', '[data-act=favfolder]', () => toggleFavorite({ type: 'folder', id: data.folder.id, favorite: data.folder.favorite }, reload));
  on(el, 'click', '[data-act=linkfolder]', () => copyLink({ type: 'folder', id: data.folder.id }));
  const search = $('[data-search]', el);
  search.addEventListener('change', () => ctx.setQuery({ q: search.value.trim() }));
  on(el, 'click', '[data-act=clear-search]', () => ctx.setQuery({ q: '' }));
  const deptSel = $('[data-dept]', el);
  if (deptSel) deptSel.addEventListener('change', () => ctx.setQuery({ space: 'dept', dept: deptSel.value, folder: '' }));

  const openItem = (it) => {
    if (it.type === 'folder') ctx.navigate(`/drive?folder=${it.id}`);
    else if (isDoc(it)) ctx.navigate(`/drive/doc/${it.id}`);
    else openFileDetail(it.id, { onChanged: reload });
  };
  on(el, 'click', '[data-open]', (e, t) => {
    if (e.target.closest('input,button,a,select,label')) return;
    const it = itemMap.get(t.dataset.open);
    if (it) openItem(it);
  });

  const rename = async (it) => {
    const name = await promptDialog({ title: `Đổi tên ${it.type === 'folder' ? 'thư mục' : 'tệp'}`, label: 'Tên mới', value: it.name, required: true, okText: 'Lưu' });
    if (!name || name === it.name) return;
    try { await api.put(`/drive/${it.type === 'folder' ? 'folders' : 'files'}/${it.id}`, { name }); toast('Đã đổi tên', 'success'); reload(); } catch (e) { toastError(e); }
  };
  const describe = async (it) => {
    const d = await promptDialog({ title: 'Mô tả', label: `Mô tả cho “${it.name}”`, value: it.description || '', multiline: true, okText: 'Lưu' });
    if (d === null) return;
    try { await api.put(`/drive/${it.type === 'folder' ? 'folders' : 'files'}/${it.id}`, { description: d }); toast('Đã lưu mô tả', 'success'); reload(); } catch (e) { toastError(e); }
  };
  const trash = async (items) => {
    if (!(await confirmDialog(`Chuyển ${items.length === 1 ? `“${itemMap.get(keyOf(items[0])).name}”` : `${items.length} mục`} vào thùng rác?\nCó thể khôi phục trong vòng 30 ngày.`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.post('/drive/trash', { items }); toast('Đã chuyển vào thùng rác', 'success'); reload(); } catch (e) { toastError(e); }
  };
  const restore = async (items) => {
    try { const r = await api.post('/drive/restore', { items }); toast(`Đã khôi phục ${r.count} mục`, 'success'); reload(); } catch (e) { toastError(e); }
  };
  const purge = async (items) => {
    if (!(await confirmDialog(`Xóa VĨNH VIỄN ${items.length} mục (kèm toàn bộ nội dung bên trong và mọi phiên bản)?\nThao tác này KHÔNG thể hoàn tác.`, { danger: true, okText: 'Xóa vĩnh viễn' }))) return;
    try { const r = await api.post('/drive/purge', { items }); toast(`Đã xóa vĩnh viễn ${r.count} mục`, 'success'); reload(); } catch (e) { toastError(e); }
  };
  const asItem = (it) => ({ type: it.type, id: it.id });

  on(el, 'click', '[data-menu]', (e, b) => {
    const it = itemMap.get(b.dataset.menu);
    if (!it) return;
    const c = it.can;
    const fav = { label: it.favorite ? 'Bỏ khỏi Yêu thích' : 'Thêm vào Yêu thích', icon: 'star', onClick: () => toggleFavorite(it, reload) };
    const link = { label: 'Sao chép liên kết nội bộ', icon: 'link', onClick: () => copyLink(it) };
    const copy = { label: 'Sao chép tới…', icon: 'copy', onClick: () => openMove([asItem(it)], reload, 'copy') };
    const items = it.type === 'folder' ? [
      { label: 'Mở thư mục', icon: 'folder', onClick: () => openItem(it) },
      fav, link,
      c.edit ? { label: 'Đổi tên', icon: 'edit', onClick: () => rename(it) } : null,
      c.edit ? { label: 'Sửa mô tả', icon: 'file-text', onClick: () => describe(it) } : null,
      c.edit ? { label: 'Di chuyển…', icon: 'arrow-right', onClick: () => openMove([asItem(it)], reload) } : null,
      copy,
      c.manage ? { label: 'Chia sẻ…', icon: 'users', onClick: () => openShare('folder', it.id, reload) } : null,
      c.edit ? { sep: true } : null,
      c.edit ? { label: 'Xóa (vào thùng rác)', icon: 'trash', danger: true, onClick: () => trash([asItem(it)]) } : null,
    ] : [
      isDoc(it) ? { label: c.edit ? 'Mở trình soạn thảo' : 'Xem tài liệu', icon: 'edit', onClick: () => ctx.navigate(`/drive/doc/${it.id}`) } : null,
      canTextEdit(it) ? { label: c.edit ? 'Sửa trực tiếp' : 'Xem nội dung', icon: 'edit', onClick: () => ctx.navigate(`/drive/text/${it.id}`) } : null,
      canPreview(it) ? { label: 'Xem trước', icon: 'eye', onClick: () => previewFile(it) } : null,
      { label: isDoc(it) ? 'Xuất Word (.docx)' : 'Tải xuống', icon: 'download', href: downloadUrl(it) },
      { label: 'Chi tiết & lịch sử phiên bản', icon: 'clock', onClick: () => openFileDetail(it.id, { onChanged: reload }) },
      fav, link,
      c.edit && !isDoc(it) ? { label: 'Tải phiên bản mới…', icon: 'upload', onClick: async () => { if (await openNewVersion(it)) reload(); } } : null,
      c.edit ? { label: 'Đổi tên', icon: 'edit', onClick: () => rename(it) } : null,
      c.edit ? { label: 'Sửa mô tả', icon: 'file-text', onClick: () => describe(it) } : null,
      c.edit ? { label: 'Di chuyển…', icon: 'arrow-right', onClick: () => openMove([asItem(it)], reload) } : null,
      copy,
      c.manage ? { label: 'Chia sẻ…', icon: 'users', onClick: () => openShare('file', it.id, reload) } : null,
      c.edit ? { sep: true } : null,
      c.edit ? { label: 'Xóa (vào thùng rác)', icon: 'trash', danger: true, onClick: () => trash([asItem(it)]) } : null,
    ];
    dropdownMenu(b, items);
  });
  on(el, 'click', '[data-restore]', (e, b) => restore([parseKey(b.dataset.restore)]));
  on(el, 'click', '[data-purge]', (e, b) => purge([parseKey(b.dataset.purge)]));
  on(el, 'click', '[data-act=empty-trash]', async () => {
    if (!(await confirmDialog('Xóa VĨNH VIỄN toàn bộ tài liệu bạn có quyền xóa trong thùng rác?\nThao tác này KHÔNG thể hoàn tác.', { danger: true, okText: 'Dọn sạch' }))) return;
    try { const r = await api.post('/drive/purge', { all: true }); toast(`Đã xóa vĩnh viễn ${r.count} mục`, 'success'); reload(); } catch (e) { toastError(e); }
  });

  // ---------------- Chọn nhiều
  const bulk = $('[data-bulk]', el);
  const selected = () => $$('[data-sel]:checked', el).map((c) => itemMap.get(c.dataset.sel)).filter(Boolean);
  function renderBulk() {
    const s = selected();
    if (!s.length) { bulk.innerHTML = ''; return; }
    const canEditAll = s.every((x) => x.can.edit);
    bulk.innerHTML = String(html`<div class="card card-body mb row wrap" style="padding:8px 14px">${icon('check-square', 'sm')} <b>Đã chọn ${s.length} mục</b>
      ${tab === 'trash' ? html`${s.every((x) => x.can.restore) ? html`<button class="btn sm" data-bulk-act="restore">${icon('undo', 'sm')} Khôi phục</button>` : ''}
        ${s.every((x) => x.can.purge) ? html`<button class="btn sm danger" data-bulk-act="purge">${icon('trash', 'sm')} Xóa vĩnh viễn</button>` : ''}`
    : html`<button class="btn sm" data-bulk-act="copy">${icon('copy', 'sm')} Sao chép</button>
        ${canEditAll ? html`<button class="btn sm" data-bulk-act="move">${icon('arrow-right', 'sm')} Di chuyển</button><button class="btn sm" data-bulk-act="trash">${icon('trash', 'sm')} Xóa</button>` : html`<span class="small muted">Bạn không có quyền chỉnh sửa tất cả mục đã chọn</span>`}`}
      <button class="btn sm ghost ml-auto" data-bulk-act="clear">Bỏ chọn</button></div>`);
  }
  on(el, 'change', '[data-sel]', renderBulk);
  on(el, 'change', '[data-selall]', (e, t) => { $$('[data-sel]', el).forEach((c) => { c.checked = t.checked; }); renderBulk(); });
  on(el, 'click', '[data-bulk-act]', (e, b) => {
    const s = selected().map(asItem);
    const a = b.dataset.bulkAct;
    if (a === 'clear') { $$('[data-sel],[data-selall]', el).forEach((c) => { c.checked = false; }); renderBulk(); return; }
    if (a === 'move') openMove(s, reload);
    if (a === 'copy') openMove(s, reload, 'copy');
    if (a === 'trash') trash(s);
    if (a === 'restore') restore(s);
    if (a === 'purge') purge(s);
  });

  // Mở chi tiết tệp từ liên kết (thông báo, Tổng quan, tìm kiếm toàn cục)
  if (q.file) {
    history.replaceState(null, '', `#/drive${qs({ ...q, file: '' })}`);
    openFileDetail(Number(q.file), { onChanged: reload });
  }
}

// ================================================================== Phiên sửa có khóa mềm (dùng chung cho soạn thảo và tệp văn bản)
const postKeepalive = (url, body) => fetch(url, {
  method: 'POST', keepalive: true, credentials: 'same-origin',
  headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'qtdh' }, body: JSON.stringify(body || {}),
}).catch(() => {});
/** Theo dõi rời trang (đổi địa chỉ, đóng tab) để lưu nốt và mở khóa. Trả về hàm hủy theo dõi. */
function onLeave(host, fn) {
  let done = false;
  const run = () => { if (done) return; done = true; window.removeEventListener('hashchange', check); window.removeEventListener('pagehide', run); clearInterval(t); fn(); };
  const check = () => { setTimeout(() => { if (!host.isConnected) run(); }, 50); };
  window.addEventListener('hashchange', check);
  window.addEventListener('pagehide', run);
  const t = setInterval(() => { if (!host.isConnected && document.body.contains(document.getElementById('view'))) run(); }, 5000);
  return run;
}

// ================================================================== Trang soạn thảo /drive/doc/:id
async function docPage(el, ctx) {
  loadCss('/css/m-drive.css');
  const id = Number(ctx.params.id);
  let d = await api.get(`/drive/docs/${id}`);
  ctx.setTitle(d.name);
  const canEdit = !!(d.can && d.can.edit);
  const st = { rev: d.rev, dirty: false, saving: false, lock: null, ro: true, err: null, lastSaved: d.saved_at, lastVersion: d.version };
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/drive">Tài liệu</a> › <a href="#${d.folder_link || '/drive'}">${d.location}</a>`,
    title: html`<span data-title>${d.name}</span>`,
    sub: html`<span data-status class="small"></span>`,
    actions: html`${canEdit ? html`<button class="btn" data-act="rename" title="Đổi tên tài liệu">${icon('edit', 'sm')} Đổi tên</button>` : ''}
      <button class="btn" data-act="versions">${icon('clock', 'sm')} Lịch sử phiên bản</button>
      ${canEdit ? html`<button class="btn" data-act="snapshot">${icon('check', 'sm')} Lưu phiên bản</button>` : ''}
      <button class="btn ghost" data-act="fav" title="Yêu thích"><span class="${d.favorite ? 'drv-fav' : ''}">${icon('star', 'sm')}</span></button>
      <button class="btn ghost" data-act="link" title="Sao chép liên kết nội bộ">${icon('link', 'sm')}</button>
      <button class="btn" data-act="print">${icon('printer', 'sm')} In</button>
      <a class="btn primary" href="/api/drive/docs/${id}/export">${icon('download', 'sm')} Xuất Word</a>`,
  })}
    <div data-banner></div>
    <div class="card drv-doc"><div data-editor></div></div>
    <div class="small muted mt">Nội dung được tự lưu sau mỗi lần sửa. Liên kết trong tài liệu mở bằng Ctrl + nhấp chuột. Khi bạn đang sửa, người khác chỉ xem được (khóa tự hết hạn sau ${d.lock_minutes} phút không thao tác).</div>`);
  const statusEl = $('[data-status]', el);
  const banner = $('[data-banner]', el);
  const editor = mountRichEditor($('[data-editor]', el), { html: d.html, readOnly: true, minHeight: 480, onChange: () => { st.dirty = true; paint(); saveSoon(); } });
  function paint() {
    let s;
    if (st.err) s = html`<span class="text-danger">${st.err}</span>`;
    else if (st.ro) s = html`<span class="muted">${canEdit ? 'Chỉ đọc' : 'Bạn có quyền xem'}, phiên bản ${st.lastVersion}${st.lastSaved ? `, lưu lần cuối ${fmtDateTime(st.lastSaved)}` : ''}</span>`;
    else if (st.saving) s = html`<span class="muted">Đang lưu…</span>`;
    else if (st.dirty) s = html`<span class="muted">Có thay đổi chưa lưu</span>`;
    else s = html`<span class="text-success">${icon('check', 'sm')} Đã lưu ${st.lastSaved ? fmtTime(st.lastSaved) : ''}</span>`;
    statusEl.innerHTML = String(s);
  }
  function lockedBanner(lock, msg) {
    banner.innerHTML = String(html`<div class="card card-body mb row drv-banner warn">${icon('lock', 'sm')}<div>${msg || (lock ? `${lock.user_name} đang sửa tài liệu này. Khóa tự hết hạn lúc ${fmtTime(lock.expires_at)} nếu không còn thao tác.` : 'Tài liệu đang được người khác sửa.')} Bạn đang xem ở chế độ chỉ đọc.</div>
      <button class="btn sm ml-auto" data-act="retry">${icon('refresh', 'sm')} Thử sửa lại</button></div>`);
  }
  async function tryLock() {
    if (!canEdit) { st.ro = true; paint(); return; }
    try {
      const r = await api.post(`/drive/files/${id}/lock`);
      st.lock = r.lock; st.ro = false; st.err = null; banner.innerHTML = '';
      // Nạp lại nội dung mới nhất trước khi sửa
      const fresh = await api.get(`/drive/docs/${id}`);
      if (fresh.rev !== st.rev) { editor.setHtml(fresh.html); st.rev = fresh.rev; st.lastSaved = fresh.saved_at; st.lastVersion = fresh.version; }
      editor.setReadOnly(false);
    } catch (e) {
      st.ro = true; editor.setReadOnly(true);
      lockedBanner(null, e.message);
    }
    paint();
  }
  async function save({ keepalive = false } = {}) {
    if (st.ro || !st.dirty) return;
    if (st.saving) { saveSoon(); return; }
    const htmlNow = editor.getHtml();
    if (keepalive) {
      fetch(`/api/drive/docs/${id}/content`, { method: 'PUT', keepalive: true, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'qtdh' }, body: JSON.stringify({ html: htmlNow, rev: st.rev }) }).catch(() => {});
      st.dirty = false;
      return;
    }
    st.saving = true; st.dirty = false; paint();
    try {
      const r = await api.put(`/drive/docs/${id}/content`, { html: htmlNow, rev: st.rev });
      st.rev = r.rev; st.lastSaved = r.saved_at; if (r.version) st.lastVersion = r.version; st.err = null;
      if (r.sanitized !== undefined && !st.dirty) editor.setHtml(r.sanitized);
    } catch (e) {
      st.dirty = true;
      if (e.status === 409) { st.ro = true; editor.setReadOnly(true); lockedBanner(null, e.message); } else st.err = `Chưa lưu được: ${e.message}`;
      if (e.status === 413) toast(e.message, 'error', 8000);
    } finally { st.saving = false; paint(); }
  }
  const saveSoon = debounce(() => save(), 1500);
  // Gia hạn khóa định kỳ khi đang sửa
  const beat = setInterval(async () => {
    if (!el.isConnected) { clearInterval(beat); return; }
    if (st.ro || document.visibilityState !== 'visible') return;
    try { const r = await api.post(`/drive/files/${id}/lock`); st.lock = r.lock; } catch (e) { st.ro = true; editor.setReadOnly(true); lockedBanner(null, e.message); paint(); }
  }, 60000);
  onLeave(el, () => {
    clearInterval(beat);
    if (!st.ro) { if (st.dirty) save({ keepalive: true }); setTimeout(() => postKeepalive(`/api/drive/files/${id}/unlock`), st.dirty ? 400 : 0); }
  });
  on(el, 'click', '[data-act=retry]', () => tryLock());
  on(el, 'click', '[data-act=print]', () => printHtml(d.name, editor.getHtml()));
  on(el, 'click', '[data-act=link]', () => copyLink({ type: 'file', id, kind: 'doc' }));
  on(el, 'click', '[data-act=fav]', (e, b) => toggleFavorite({ type: 'file', id, favorite: d.favorite }, () => { d.favorite = !d.favorite; $('span', b).className = d.favorite ? 'drv-fav' : ''; }));
  on(el, 'click', '[data-act=rename]', async () => {
    const name = await promptDialog({ title: 'Đổi tên tài liệu', label: 'Tên mới', value: d.name, required: true, okText: 'Lưu' });
    if (!name || name === d.name) return;
    try { await api.put(`/drive/files/${id}`, { name }); d.name = name; $('[data-title]', el).textContent = name; ctx.setTitle(name); toast('Đã đổi tên', 'success'); } catch (e) { toastError(e); }
  });
  on(el, 'click', '[data-act=snapshot]', async () => {
    await save();
    const note = await promptDialog({ title: 'Lưu phiên bản', label: 'Ghi chú phiên bản (không bắt buộc)', placeholder: 'VD: Bản trình Giám đốc lần 1', okText: 'Lưu phiên bản' });
    if (note === null) return;
    try { const r = await api.post(`/drive/docs/${id}/versions`, { note }); st.lastVersion = r.version; paint(); toast(`Đã lưu phiên bản ${r.version}`, 'success'); } catch (e) { toastError(e); }
  });
  on(el, 'click', '[data-act=versions]', async () => {
    await save();
    const m = modal({ title: 'Lịch sử phiên bản', size: 'lg', body: loading(), footer: html`<button class="btn primary" data-close>Đóng</button>` });
    const load = async () => {
      const rows = await api.get(`/drive/docs/${id}/versions`);
      m.body.innerHTML = String(rows.length ? html`<div class="table-wrap" style="max-height:60vh"><table class="table"><thead><tr><th>Phiên bản</th><th>Ghi chú</th><th class="num">Kích thước</th><th>Người lưu</th><th>Thời gian</th><th></th></tr></thead>
        <tbody>${rows.map((v, i) => html`<tr><td>${badge(`v${v.version}`, i === 0 ? 'green' : 'gray')}</td><td class="small">${v.note || ''}</td><td class="num small">${fmtSize(v.size)}</td>
          <td class="small">${v.created_by_name || ''}</td><td class="small nowrap">${fmtDateTime(v.created_at)}</td>
          <td class="nowrap"><button class="btn xs" data-view="${v.id}">${icon('eye', 'sm')} Xem</button>
            ${canEdit && !st.ro && i > 0 ? html`<button class="btn xs ghost" data-rest="${v.id}" title="Khôi phục phiên bản này">${icon('undo', 'sm')} Khôi phục</button>` : ''}</td></tr>`)}</tbody></table></div>`
        : empty('Chưa có phiên bản', 'clock'));
    };
    on(m.body, 'click', '[data-view]', async (e, b) => {
      try {
        const v = await api.get(`/drive/docs/${id}/versions/${b.dataset.view}`);
        modal({ title: `Phiên bản ${v.version}, ${v.created_by_name || ''}, ${fmtDateTime(v.created_at)}`, size: 'xl', body: html`<div class="drv-doc-preview">${richView(v.html)}</div>`, footer: html`<button class="btn primary" data-close>Đóng</button>` });
      } catch (err) { toastError(err); }
    });
    on(m.body, 'click', '[data-rest]', async (e, b) => {
      if (!(await confirmDialog('Khôi phục phiên bản này thành nội dung hiện hành? Nội dung hiện tại vẫn được giữ trong lịch sử.', { okText: 'Khôi phục' }))) return;
      try {
        const r = await api.post(`/drive/docs/${id}/versions/${b.dataset.rest}/restore`);
        const fresh = await api.get(`/drive/docs/${id}`);
        editor.setHtml(fresh.html); st.rev = fresh.rev; st.lastSaved = fresh.saved_at; st.lastVersion = r.version; st.dirty = false; paint();
        toast(`Đã khôi phục (phiên bản ${r.version})`, 'success'); await load();
      } catch (err) { toastError(err); }
    });
    try { await load(); } catch (e) { m.body.innerHTML = String(html`<div class="text-danger">${e.message}</div>`); }
  });
  paint();
  await tryLock();
}

// ================================================================== Sửa trực tiếp tệp văn bản /drive/text/:id
async function textPage(el, ctx) {
  loadCss('/css/m-drive.css');
  const id = Number(ctx.params.id);
  const f = await api.get(`/drive/files/${id}/text`);
  const meta = await api.get(`/drive/files/${id}`).catch(() => null);
  ctx.setTitle(f.name);
  const csv = /\.csv$/i.test(f.name);
  const st = { ro: true, dirty: false, version: f.version };
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/drive">Tài liệu</a>${meta ? html` › <a href="#${meta.folder_link || '/drive'}">${meta.location}</a>` : ''}`,
    title: f.name, sub: html`<span data-status class="small"></span>`,
    actions: html`${csv ? html`<button class="btn" data-act="preview">${icon('grid', 'sm')} Xem dạng bảng</button>` : ''}
      <a class="btn" href="/api/files/${meta ? meta.current_file_id : ''}">${icon('download', 'sm')} Tải xuống</a>
      ${f.can_edit ? html`<button class="btn primary" data-act="save" disabled>${icon('check', 'sm')} Lưu (Ctrl+S)</button>` : ''}`,
  })}
    <div data-banner></div>
    <div class="card"><textarea class="drv-text" data-text spellcheck="false" readonly></textarea></div>
    <div class="small muted mt">Mỗi lần lưu tạo một phiên bản mới (xem, khôi phục trong “Chi tiết và lịch sử phiên bản”). Tệp ${csv ? 'CSV dùng dấu phẩy phân cách cột' : 'văn bản thuần, mã UTF-8'}.</div>`);
  const ta = $('[data-text]', el);
  ta.value = f.text;
  const statusEl = $('[data-status]', el);
  const saveBtn = $('[data-act=save]', el);
  const banner = $('[data-banner]', el);
  const paint = () => {
    statusEl.innerHTML = String(st.ro ? html`<span class="muted">Chỉ đọc, phiên bản ${st.version}</span>` : st.dirty ? html`<span class="muted">Có thay đổi chưa lưu</span>` : html`<span class="text-success">${icon('check', 'sm')} Đã lưu, phiên bản ${st.version}</span>`);
    if (saveBtn) saveBtn.disabled = st.ro || !st.dirty;
  };
  async function tryLock() {
    if (!f.can_edit) { paint(); return; }
    try { await api.post(`/drive/files/${id}/lock`); st.ro = false; ta.readOnly = false; banner.innerHTML = ''; } catch (e) {
      st.ro = true; ta.readOnly = true;
      banner.innerHTML = String(html`<div class="card card-body mb row drv-banner warn">${icon('lock', 'sm')}<div>${e.message}</div><button class="btn sm ml-auto" data-act="retry">${icon('refresh', 'sm')} Thử sửa lại</button></div>`);
    }
    paint();
  }
  ta.addEventListener('input', () => { if (!st.ro) { st.dirty = true; paint(); } });
  async function save() {
    if (st.ro || !st.dirty) return;
    const note = await promptDialog({ title: 'Lưu phiên bản mới', label: 'Ghi chú thay đổi (không bắt buộc)', okText: 'Lưu' });
    if (note === null) return;
    try {
      const r = await api.put(`/drive/files/${id}/text`, { text: ta.value, note, bom: f.bom, version: st.version });
      st.version = r.version; st.dirty = false; paint(); toast(`Đã lưu phiên bản ${r.version}`, 'success');
    } catch (e) { toastError(e); }
  }
  if (saveBtn) saveBtn.addEventListener('click', save);
  ta.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } });
  on(el, 'click', '[data-act=retry]', () => tryLock());
  on(el, 'click', '[data-act=preview]', () => {
    const rows = parseCsv(ta.value).slice(0, 500);
    modal({ title: `Xem dạng bảng: ${f.name}`, size: 'xl', body: rows.length ? html`<div class="table-wrap" style="max-height:65vh"><table class="table">${rows.map((r, i) => html`<tr>${r.map((c) => (i === 0 ? html`<th>${c}</th>` : html`<td class="small">${c}</td>`))}</tr>`)}</table></div>${rows.length >= 500 ? html`<div class="small muted mt">Chỉ hiển thị 500 dòng đầu</div>` : ''}` : empty('Tệp trống'), footer: html`<button class="btn primary" data-close>Đóng</button>` });
  });
  const beat = setInterval(async () => {
    if (!el.isConnected) { clearInterval(beat); return; }
    if (st.ro || document.visibilityState !== 'visible') return;
    try { await api.post(`/drive/files/${id}/lock`); } catch (_) { /* bỏ qua */ }
  }, 60000);
  onLeave(el, () => { clearInterval(beat); if (!st.ro) postKeepalive(`/api/drive/files/${id}/unlock`); });
  paint();
  await tryLock();
}
/** Tách CSV đơn giản (dấu phẩy hoặc chấm phẩy, ngoặc kép). */
function parseCsv(text) {
  const src = String(text || '');
  const first = src.split('\n')[0] || '';
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = []; let cur = ''; let q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '"' && src[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; continue; }
    if (c === '"') q = true;
    else if (c === sep) { row.push(cur); cur = ''; } else if (c === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; } else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

export default {
  routes: [
    { path: '/drive', render: drivePage },
    { path: '/drive/doc/:id', render: docPage },
    { path: '/drive/text/:id', render: textPage },
  ],
};
