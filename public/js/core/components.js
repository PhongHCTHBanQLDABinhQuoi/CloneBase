// Thành phần giao diện dùng chung có gọi API: tệp đính kèm, bình luận, dòng thời gian lịch sử.
import { api } from './api.js';
import { store } from './store.js';
import { html, raw, $, on, icon, avatar, fmtSize, relTime, fmtDateTime, textToHtml, toast, toastError, confirmDialog, empty } from './ui.js';

const PREVIEW = /^(image\/|application\/pdf|text\/plain)/;

export function fileLink(f) {
  const url = `/api/files/${f.id}`;
  return html`<div class="file-row">${icon('paperclip', 'sm')}
    <a class="name" href="${url}" title="${f.original_name}">${f.original_name}</a>
    <span class="muted small nowrap">${fmtSize(f.size)}</span>
    ${PREVIEW.test(f.mime || '') ? html`<a class="btn xs ghost" href="${url}?inline=1" target="_blank" rel="noopener" title="Xem">${icon('eye', 'sm')}</a>` : ''}
    ${f.canDelete ? html`<button class="btn xs ghost" data-del-file="${f.id}" title="Xóa">${icon('trash', 'sm')}</button>` : ''}</div>`;
}

/** Danh sách tệp đính kèm của một thực thể + nút tải lên. */
export async function mountAttachments(host, { entity, entityId, canUpload = true, title = 'Tệp đính kèm', onChange } = {}) {
  async function load() {
    let files = [];
    try { files = await api.get('/files', { entity, entity_id: entityId }); } catch (e) { host.innerHTML = String(html`<div class="muted small">${e.message}</div>`); return; }
    files.forEach((f) => { f.canDelete = canUpload && (f.uploaded_by === store.me.id || store.can('*')); });
    host.innerHTML = String(html`<div class="row between mb"><div class="bold">${icon('paperclip', 'sm')} ${title} (${files.length})</div>
      ${canUpload ? html`<label class="btn sm">${icon('upload', 'sm')} Tải lên<input type="file" multiple hidden data-up></label>` : ''}</div>
      <div class="files-list">${files.length ? files.map((f) => html`${fileLink(f)}<div class="small muted" style="margin:-2px 0 4px 26px">${f.uploaded_by_name || ''}, ${relTime(f.created_at)}</div>`) : html`<div class="muted small">Chưa có tệp</div>`}</div>`);
    const up = $('[data-up]', host);
    if (up) up.addEventListener('change', async () => {
      try { await api.upload(up.files, { entity, entity_id: entityId }); toast('Đã tải lên', 'success'); await load(); if (onChange) onChange(); } catch (e) { toastError(e); }
    });
  }
  on(host, 'click', '[data-del-file]', async (e, t) => {
    if (!(await confirmDialog('Xóa tệp này?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/files/${t.dataset.delFile}`); await load(); if (onChange) onChange(); } catch (err) { toastError(err); }
  });
  await load();
  return { reload: load };
}

/** Khung bình luận / trao đổi cho một thực thể. */
export async function mountComments(host, { entity, entityId, canComment = true, onPosted } = {}) {
  host.classList.add('comments');
  let pendingFiles = [];
  async function load() {
    let rows = [];
    try { rows = await api.get('/comments', { entity, entity_id: entityId }); } catch (e) { host.innerHTML = String(html`<div class="muted small">${e.message}</div>`); return; }
    host.innerHTML = String(html`<div class="bold mb">${icon('message', 'sm')} Trao đổi (${rows.length})</div>
      <div data-list>${rows.length ? rows.map((c) => html`<div class="cm">${avatar({ full_name: c.user_name, avatar_color: c.avatar_color })}
        <div class="cm-body"><div class="cm-head"><b>${c.user_name}</b> <span class="muted">· ${relTime(c.created_at)}${c.updated_at ? ' (đã sửa)' : ''}</span>
          ${c.user_id === store.me.id ? html`<button class="btn xs ghost" data-del-cm="${c.id}" title="Xóa">${icon('trash', 'sm')}</button>` : ''}</div>
          <div class="cm-text">${textToHtml(c.body)}</div>
          ${c.files && c.files.length ? html`<div class="files-list mt">${c.files.map(fileLink)}</div>` : ''}</div></div>`) : html`<div class="muted small">Chưa có trao đổi nào</div>`}</div>
      ${canComment ? html`<div class="comment-box">${avatar(store.me)}<div style="flex:1"><textarea rows="2" placeholder="Viết trao đổi… (gõ @tendangnhap để nhắc tên)" data-body></textarea>
        <div class="row mt"><label class="btn sm ghost">${icon('paperclip', 'sm')} Đính kèm<input type="file" multiple hidden data-cfile></label><span class="small muted" data-pending></span>
        <button class="btn primary sm ml-auto" data-send>${icon('send', 'sm')} Gửi</button></div></div></div>` : ''}`);
    pendingFiles = [];
    const fi = $('[data-cfile]', host);
    if (fi) fi.addEventListener('change', async () => {
      try { const res = await api.upload(fi.files); pendingFiles = pendingFiles.concat(res); $('[data-pending]', host).textContent = pendingFiles.map((f) => f.original_name).join(', '); } catch (e) { toastError(e); }
    });
    const ta = $('[data-body]', host);
    if (ta) ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(); });
  }
  async function send() {
    const ta = $('[data-body]', host);
    const body = ta.value.trim();
    if (!body && !pendingFiles.length) return;
    try {
      await api.post('/comments', { entity, entity_id: entityId, body, file_ids: pendingFiles.map((f) => f.id) });
      await load(); if (onPosted) onPosted();
    } catch (e) { toastError(e); }
  }
  on(host, 'click', '[data-send]', send);
  on(host, 'click', '[data-del-cm]', async (e, t) => {
    if (!(await confirmDialog('Xóa trao đổi này?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/comments/${t.dataset.delCm}`); await load(); } catch (err) { toastError(err); }
  });
  await load();
  return { reload: load };
}

/** Dòng thời gian lịch sử: items [{created_at, user_name, text}] */
export function historyTimeline(items) {
  if (!items || !items.length) return empty('Chưa có lịch sử', 'clock');
  return html`<div class="timeline">${items.map((h) => html`<div class="tl-item"><div><b>${h.user_name || 'Hệ thống'}</b> ${h.text || h.summary || ''}</div><div class="tl-time">${fmtDateTime(h.created_at)}</div></div>`)}</div>`;
}

/** Bảng đơn giản: columns [{label, render(row)|key, cls}] */
export function simpleTable(columns, rows, { onRowAttr, emptyText = 'Chưa có dữ liệu' } = {}) {
  if (!rows || !rows.length) return html`<div class="card">${empty(emptyText)}</div>`;
  return html`<div class="table-wrap"><table class="table"><thead><tr>${columns.map((c) => html`<th class="${c.cls || ''}">${c.label}</th>`)}</tr></thead>
    <tbody>${rows.map((r) => html`<tr ${onRowAttr ? raw(onRowAttr(r)) : ''}>${columns.map((c) => html`<td class="${c.cls || ''}">${c.render ? c.render(r) : r[c.key] ?? ''}</td>`)}</tr>`)}</tbody></table></div>`;
}
