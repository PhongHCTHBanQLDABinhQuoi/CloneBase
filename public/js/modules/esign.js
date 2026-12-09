// Giao diện module KÝ ĐIỆN TỬ NỘI BỘ: danh sách hồ sơ ký theo vai trò, trình ký (đặt vị trí chữ ký trên trang PDF
// hiển thị bằng pdf.js), ký / ký nháy / xác nhận (xác thực lại bằng mật khẩu), chữ ký của tôi (vẽ / tải ảnh), xác minh tệp.
// Module khác gọi: import('./esign.js').then((m) => m.openSignFlow({ fileId, title, sourceType, sourceId }))
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, avatar, avatars, userCell, badge, statusBadge, fmtDateTime, relTime, pageHead, tabs, empty,
  modal, confirmDialog, promptDialog, formModal, toast, toastError, qs, dropdownMenu, userName, fmtSize, pager, loading, userPicker,
  loadCss, fmtDate, todayStr, download,
} from '../core/ui.js';
import { mountComments, historyTimeline } from '../core/components.js';

const STATUS = { pending: ['Chờ ký', 'orange'], completed: ['Hoàn thành', 'green'], rejected: ['Đã từ chối', 'red'], voided: ['Đã vô hiệu', 'gray'] };
const ROLE = { sign: ['Ký', 'blue'], initial: ['Ký nháy', 'violet'], approve: ['Xác nhận', 'cyan'], number: ['Cấp số, ngày ban hành', 'orange'] };
const SIGNER_STATUS = {
  waiting: ['Chưa đến lượt', 'gray'], pending: ['Đến lượt', 'orange'], signed: ['Đã ký', 'green'], approved: ['Đã xác nhận', 'green'],
  rejected: ['Từ chối', 'red'], skipped: ['Không thực hiện', 'gray'],
};
const SOURCES = { esign: 'Ký điện tử', request: 'Đề xuất', workflow: 'Quy trình', docs: 'Văn bản' };
const COLORS = ['#2563eb', '#db2777', '#059669', '#d97706', '#7c3aed', '#0891b2', '#dc2626', '#65a30d', '#4f46e5', '#0d9488'];
const DEF_BOX = { sign: { w: 0.26, h: 0.085 }, initial: { w: 0.15, h: 0.055 }, number: { w: 0.34, h: 0.026 }, numberDate: { w: 0.47, h: 0.026 } };
const DISCLAIMER_SHORT = 'Chữ ký điện tử NỘI BỘ (mật khẩu đăng nhập + ảnh chữ ký + dấu thời gian + mã băm SHA-256) — KHÔNG thay thế chữ ký số CA (MISA eSign) cho văn bản phát hành ra ngoài cơ quan.';

let META = null;
async function meta(force = false) { if (!META || force) META = await api.get('/esign/meta'); return META; }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ------------------------------------------------------------------ pdf.js (cùng nguồn, không eval → hợp CSP)
let pdfjsP = null;
function loadPdfjs() {
  if (!pdfjsP) {
    pdfjsP = import('/vendor/pdfjs/pdf.min.mjs').then((m) => {
      m.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
      return m;
    }).catch((e) => { pdfjsP = null; throw e; });
  }
  return pdfjsP;
}
/**
 * Hiển thị toàn bộ trang PDF vào host. Mỗi trang có lớp phủ (layer) để vẽ ô chữ ký theo tọa độ tương đối.
 * Trả về { pages: [{ no, wrap, layer }], numPages }.
 */
async function renderPdf(host, fileId, { maxWidth = 780 } = {}) {
  host.innerHTML = String(loading('Đang tải tài liệu PDF…'));
  let doc;
  try {
    const pdfjs = await loadPdfjs();
    doc = await pdfjs.getDocument({ url: `/api/files/${fileId}?inline=1`, isEvalSupported: false, withCredentials: true }).promise;
  } catch (e) {
    host.innerHTML = String(html`<div class="card card-body text-danger">Không hiển thị được PDF: ${e.message || e}</div>`);
    throw e;
  }
  host.innerHTML = '';
  const width = Math.max(300, Math.min(maxWidth, (host.clientWidth || maxWidth) - 28));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
    const cap = document.createElement('div');
    cap.className = 'small muted';
    cap.style.cssText = `width:${vp.width}px;margin:0 auto 4px`;
    cap.textContent = `Trang ${i}/${doc.numPages}`;
    const wrap = document.createElement('div');
    wrap.dataset.page = String(i);
    wrap.style.cssText = `position:relative;width:${vp.width}px;height:${vp.height}px;margin:0 auto 14px;background:#fff;box-shadow:0 1px 4px rgba(16,24,40,.2)`;
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width * dpr); canvas.height = Math.floor(vp.height * dpr);
    canvas.style.cssText = `width:${vp.width}px;height:${vp.height}px;display:block`;
    const layer = document.createElement('div');
    layer.dataset.layer = String(i);
    layer.style.cssText = 'position:absolute;inset:0';
    wrap.append(canvas, layer);
    host.append(cap, wrap);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined }).promise;
    pages.push({ no: i, wrap, layer });
  }
  return { pages, numPages: doc.numPages };
}
/** Ô chữ ký vẽ trên lớp phủ trang. */
function boxEl(p, { label, color, removeKey, dashed = true, strong = false }) {
  const b = document.createElement('div');
  b.style.cssText = `position:absolute;left:${p.x * 100}%;top:${p.y * 100}%;width:${p.w * 100}%;height:${p.h * 100}%;`
    + `border:2px ${dashed ? 'dashed' : 'solid'} ${color};background:${color}${strong ? '33' : '1a'};border-radius:4px;box-sizing:border-box;`
    + `color:${color};font-size:11px;line-height:1.2;display:flex;align-items:center;justify-content:center;text-align:center;padding:2px;overflow:hidden;font-weight:600`;
  b.textContent = label;
  if (removeKey) {
    const x = document.createElement('button');
    x.type = 'button'; x.dataset.rmbox = removeKey; x.title = 'Xóa vị trí này'; x.textContent = '×';
    x.style.cssText = `position:absolute;top:-1px;right:1px;border:0;background:transparent;color:${color};font-size:15px;font-weight:700;cursor:pointer;line-height:1`;
    b.appendChild(x);
  }
  return b;
}

// ------------------------------------------------------------------ Khung chung của module
function moduleTabs(active, m = META) {
  loadCss('/css/m-esign.css');
  return tabs([
    { key: 'docs', label: 'Hồ sơ ký', href: '#/esign', icon: 'file-text' },
    { key: 'signatures', label: 'Chữ ký của tôi', href: '#/esign/signatures', icon: 'edit' },
    { key: 'verify', label: 'Xác minh tài liệu', href: '#/esign/verify', icon: 'shield' },
    m && m.perms && m.perms.report ? { key: 'report', label: 'Báo cáo ký', href: '#/esign/report', icon: 'bar-chart' } : null,
  ].filter(Boolean), active);
}
const disclaimerBox = (text) => html`<div class="card card-body mb small" style="border-left:4px solid var(--warning);background:var(--warning-50)">${icon('alert', 'sm')} <b>Lưu ý pháp lý:</b> ${text || DISCLAIMER_SHORT}</div>`;
const fontWarnBox = (m) => (m && m.font && !m.font.ok ? html`<div class="card card-body mb small text-danger" style="border-left:4px solid var(--danger-600)">${icon('alert', 'sm')} ${m.font.warning}</div>` : '');
const roleBadge = (r) => statusBadge(ROLE, r);
function docStatus(d) {
  return html`${statusBadge(STATUS, d.status)}${d.overdue ? html` ${badge('Quá hạn ký', 'red')}` : ''}`;
}
function sourceBadge(group) { return group && group !== 'esign' ? badge(SOURCES[group] || group, 'cyan') : ''; }

// =====================================================================================================
// DANH SÁCH
// =====================================================================================================
async function listPage(el, ctx) {
  ctx.setTitle('Ký điện tử');
  liveReload = null;
  const q = ctx.query;
  const box = q.box || 'all';
  const [m, counts] = await Promise.all([meta(), api.get('/esign/counts')]);
  const page = Number(q.page) || 1;
  const data = await api.get('/esign', { box, status: q.status, source: q.source, q: q.q, page, size: 30 });
  const batchable = box === 'my_turn' ? data.items.filter((d) => d.status === 'pending' && d.my_status === 'pending' && ['sign', 'initial'].includes(d.my_role)) : [];
  const link = (patch) => `#/esign${qs({ ...q, page: '', ...patch })}`;
  const boxes = [
    { key: 'all', label: m.perms.viewAll ? 'Tất cả (toàn cơ quan)' : 'Tất cả' },
    { key: 'my_turn', label: 'Đến lượt tôi ký', count: counts.my_turn || null },
    { key: 'my_confirm', label: 'Chờ tôi xác nhận', count: counts.my_confirm || null },
    { key: 'waiting', label: 'Chưa đến lượt tôi', count: counts.waiting || null },
    { key: 'created', label: 'Tôi đã tạo', count: counts.created || null },
    { key: 'signed', label: 'Tôi đã ký' },
    { key: 'rejected', label: 'Đã từ chối' },
    { key: 'voided', label: 'Đã vô hiệu' },
    { key: 'following', label: 'Tôi theo dõi', count: counts.following || null },
  ];
  el.innerHTML = String(html`${pageHead({
    title: 'Ký điện tử nội bộ', sub: 'Trình ký tệp PDF – ký, ký nháy, xác nhận – lưu vết, mã băm, xác minh',
    actions: html`${m.perms.settings ? html`<button class="btn" data-act="settings">${icon('settings', 'sm')} Thiết lập</button>` : ''}
      <button class="btn primary" data-act="new">${icon('plus', 'sm')} Trình ký</button>`,
  })}
    ${moduleTabs('docs')}
    ${fontWarnBox(m)}
    ${tabs(boxes.map((b) => ({ ...b, href: link({ box: b.key }) })), box)}
    <div class="filters">
      <input type="search" placeholder="Tìm theo tiêu đề, mã hồ sơ…" value="${q.q || ''}" data-f="q">
      <select data-f="status"><option value="">Mọi trạng thái</option>${Object.entries(STATUS).map(([k, [l]]) => html`<option value="${k}" ${q.status === k ? raw('selected') : ''}>${l}</option>`)}</select>
      <select data-f="source"><option value="">Mọi nơi ký</option>${Object.entries(SOURCES).map(([k, l]) => html`<option value="${k}" ${q.source === k ? raw('selected') : ''}>${l}</option>`)}</select>
      <span class="ml-auto small muted">${data.total} hồ sơ</span>
      ${batchable.length ? html`<button class="btn sm primary" data-act="batch" disabled>${icon('edit', 'sm')} Ký các hồ sơ đã chọn</button>` : ''}
    </div>
    ${data.items.length ? html`<div class="table-wrap"><table class="table"><thead><tr>${batchable.length ? html`<th class="esg-chk"><input type="checkbox" data-chkall title="Chọn tất cả"></th>` : ''}<th>Tài liệu</th><th>Người trình</th><th>Người ký</th><th>Hạn ký</th><th>Hạn lượt</th><th>Trạng thái</th><th>Cập nhật</th></tr></thead>
      <tbody>${data.items.map((d) => html`<tr class="clickable" data-id="${d.id}">
        ${batchable.length ? html`<td class="esg-chk">${batchable.some((x) => x.id === d.id) ? html`<input type="checkbox" data-chk="${d.id}">` : ''}</td>` : ''}
        <td><div class="bold">${d.title}</div><div class="small muted">${d.code}, ${d.page_count || '?'} trang ${sourceBadge(d.source_group)}${d.replaces_id ? html` ${badge('Hồ sơ thay thế', 'cyan')}` : ''}${d.provider && d.provider !== 'internal' ? html` ${badge('Chữ ký số', 'blue')}` : ''}</div></td>
        <td class="small">${userCell(d.created_by)}</td>
        <td>${avatars(d.signer_ids, 5)}<div class="small muted">${d.done_count}/${d.signer_count}, ${d.sign_order === 'parallel' ? 'song song' : 'tuần tự'}</div></td>
        <td class="small nowrap">${d.due_date ? html`<span class="${d.overdue ? 'text-danger bold' : ''}">${fmtDateTime(d.due_date)}</span>` : html`<span class="muted">—</span>`}</td>
        <td class="small nowrap">${d.status === 'pending' ? slaCell(d.sla_due_at, d.sla_overdue) : html`<span class="muted">—</span>`}</td>
        <td>${docStatus(d)}${d.status === 'pending' && d.my_status === 'pending' ? html`<div class="mt0">${badge(d.my_role === 'approve' ? 'Đến lượt bạn xác nhận' : 'Đến lượt bạn ký', 'violet')}</div>` : ''}
          ${d.status === 'pending' && d.pending_ids.length ? html`<div class="small muted">Đang chờ: ${d.pending_ids.map(userName).join(', ')}</div>` : ''}</td>
        <td class="small muted nowrap">${relTime(d.updated_at || d.created_at)}</td></tr>`)}</tbody></table></div>
      ${data.total > data.size ? pager({ page: data.page, size: data.size, total: data.total }) : ''}`
    : html`<div class="card">${empty(box === 'my_turn' ? 'Không có tài liệu nào đến lượt bạn ký' : 'Chưa có hồ sơ ký', 'edit')}</div>`}`);

  const apply = () => { const patch = { page: '' }; $$('[data-f]', el).forEach((i) => { patch[i.dataset.f] = i.value; }); ctx.setQuery(patch, { replace: true }); };
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', apply));
  on(el, 'click', '[data-id]', (e, t) => { if (e.target.closest('.esg-chk')) return; ctx.navigate(`/esign/${t.dataset.id}`); });
  on(el, 'click', '[data-page]', (e, t) => ctx.setQuery({ page: t.dataset.page }, { replace: true }));
  const picked = () => $$('[data-chk]', el).filter((i) => i.checked).map((i) => batchable.find((x) => String(x.id) === i.dataset.chk)).filter(Boolean);
  const syncBatch = () => { const b = $('[data-act=batch]', el); if (b) { const n = picked().length; b.disabled = !n; b.textContent = n ? `Ký ${n} hồ sơ đã chọn` : 'Ký các hồ sơ đã chọn'; } };
  on(el, 'change', '[data-chk]', syncBatch);
  on(el, 'change', '[data-chkall]', (e, t) => { $$('[data-chk]', el).forEach((i) => { i.checked = t.checked; }); syncBatch(); });
  on(el, 'click', '[data-act=batch]', () => { const items = picked(); if (items.length) openBatchSign(items, () => ctx.setQuery({}, { replace: true })); });
  on(el, 'click', '[data-act=new]', async () => { const r = await openSignFlow(); if (r && r.id) ctx.navigate(`/esign/${r.id}`); });
  on(el, 'click', '[data-act=settings]', () => openSettings(m, () => ctx.setQuery({}, { replace: true })));
  if (q.new === '1') { history.replaceState(null, '', link({ new: '' })); const r = await openSignFlow(); if (r && r.id) ctx.navigate(`/esign/${r.id}`); }
}

// =====================================================================================================
// TRÌNH KÝ (dùng chung cho module khác)
// =====================================================================================================
/** Chọn tệp PDF đã đính kèm ở đề xuất / quy trình / văn bản mà người dùng được xem. */
function pickSourceFile() {
  return new Promise((resolve) => {
    let picked = null;
    const dlg = modal({
      title: 'Chọn tệp PDF từ đề xuất / quy trình / văn bản', size: 'lg',
      body: html`<div class="filters"><select data-group><option value="">Mọi nguồn</option><option value="request">Đề xuất</option><option value="workflow">Quy trình</option><option value="docs">Văn bản</option></select>
        <span class="small muted">Chỉ hiện tệp PDF thuộc mục bạn có quyền xem (60 tệp gần nhất)</span></div><div data-list>${loading()}</div>`,
      footer: html`<button class="btn" data-close>Đóng</button>`,
      onClose: () => resolve(picked),
    });
    let rows = [];
    const load = async () => {
      const host = $('[data-list]', dlg.el);
      host.innerHTML = String(loading());
      try { rows = await api.get('/esign/source-files', { group: $('[data-group]', dlg.el).value }); } catch (e) { host.innerHTML = String(html`<div class="text-danger">${e.message}</div>`); return; }
      host.innerHTML = String(rows.length ? html`<div class="list">${rows.map((f, i) => html`<div class="list-item"><span class="avatar sm" style="background:var(--danger-600)">PDF</span>
        <div class="grow" style="min-width:0"><div class="title ellipsis">${f.original_name}</div><div class="small muted ellipsis">${f.source_label} #${f.source_id}${f.source_title ? ` – ${f.source_title}` : ''}, ${fmtSize(f.size)}, ${relTime(f.created_at)}</div></div>
        <button class="btn sm primary" data-pick="${i}">Chọn</button></div>`)}</div>` : empty('Không có tệp PDF phù hợp', 'file'));
    };
    $('[data-group]', dlg.el).addEventListener('change', load);
    on(dlg.el, 'click', '[data-pick]', (e, b) => { picked = rows[Number(b.dataset.pick)]; dlg.close(); });
    load();
  });
}

/**
 * Hộp thoại trình ký điện tử. Dùng được từ module khác:
 *   const r = await openSignFlow({ fileId, title, sourceType, sourceId }); // r = { id, code } hoặc null khi hủy
 */
export async function openSignFlow({ fileId = null, title = '', sourceType = null, sourceId = null, fileName = '', replacesId = null, replacesCode = '', signers = null } = {}) {
  let m;
  try { m = await meta(); } catch (e) { toastError(e); return null; }
  return new Promise((resolve) => {
    let done = false; let seq = 0;
    const st = { fileId: fileId ? Number(fileId) : null, fileName, sourceType, sourceId, numPages: 0, view: null, signers: [], cur: null };
    const newSigner = (uid = null, role = 'sign') => ({ key: `s${++seq}`, user_id: uid, role, placements: [], color: COLORS[(seq - 1) % COLORS.length] });
    if (Array.isArray(signers) && signers.length) signers.forEach((x) => st.signers.push(newSigner(x.user_id, ROLE[x.role] ? x.role : 'sign')));
    else st.signers.push(newSigner());
    const roleOpts = Object.entries(ROLE).filter(([k]) => k !== 'number' || (m.numberUsers || []).length);
    const dlg = modal({
      title: replacesId ? `Trình ký hồ sơ thay thế cho ${replacesCode}` : 'Trình ký điện tử', size: 'xl',
      body: html`<div class="small mb" style="color:var(--warning)">${icon('alert', 'sm')} ${m.disclaimer}</div>${fontWarnBox(m)}
        ${replacesId ? html`<div class="small mb esg-replace-note">${icon('refresh', 'sm')} Hồ sơ mới sẽ mang nhãn “Thay thế cho ${replacesCode}”; hồ sơ cũ bị vô hiệu ngay khi trình ký hồ sơ mới.</div>` : ''}
        <div class="grid side">
          <div style="min-width:0">
            <div class="row wrap mb" data-placebar><b class="small">Đặt vị trí chữ ký cho:</b> <select data-cur></select>
              <span class="small muted">Bấm lên trang PDF để đặt ô chữ ký (đặt được nhiều vị trí, VD ký nháy từng trang); bấm × trên ô để xóa.</span></div>
            <div data-viewer style="height:68vh;overflow:auto;background:var(--surface-2);padding:12px;border-radius:8px"></div>
          </div>
          <div class="stack" style="max-height:76vh;overflow:auto;padding-right:4px">
            <div data-file></div>
            <div class="field"><label class="lbl">Tiêu đề tài liệu <span class="req">*</span></label><input data-title maxlength="300" value="${title || ''}" placeholder="VD: Tờ trình phê duyệt dự toán…"></div>
            <div class="field"><label class="lbl">Thứ tự ký</label><div class="checks">
              <label class="check"><input type="radio" name="esign_order" value="sequential" checked> Tuần tự (lần lượt từ trên xuống)</label>
              <label class="check"><input type="radio" name="esign_order" value="parallel"> Song song (cùng lúc)</label></div></div>
            <div><div class="row between mb"><b>Người ký / xác nhận</b><button class="btn sm" type="button" data-addsigner>${icon('plus', 'sm')} Thêm</button></div><div data-signers></div>
              <div class="small muted">Ký: đặt chữ ký đầy đủ, Ký nháy: chữ ký tắt, Xác nhận: đọc và xác nhận, không đặt chữ ký.</div></div>
            <div class="field"><label class="lbl">Người theo dõi</label><div data-watchers></div></div>
            <div class="field"><label class="lbl">Hạn ký</label><input type="datetime-local" data-due></div>
            <div class="field"><label class="lbl">Thời hạn mỗi lượt ký (giờ làm việc)</label><input type="number" min="1" max="720" step="1" data-sla placeholder="${m.slaHours}"><div class="help">Để trống: theo thiết lập chung (${m.slaHours} giờ làm việc). Quá hạn hệ thống nhắc người ký và người trình.</div></div>
            <div class="field"><label class="lbl">Hình thức ký</label><div class="checks">${(m.providers || []).map((p) => html`<label class="check"><input type="radio" name="esign_provider" value="${p.code}" ${p.code === 'internal' ? raw('checked') : ''} ${p.configured ? '' : raw('disabled')}> ${p.name}${p.configured ? '' : ' (chưa cấu hình)'}</label>`)}</div></div>
            <div class="field"><label class="lbl">Ghi chú / nội dung trình</label><textarea rows="3" data-desc maxlength="5000"></textarea></div>
          </div>
        </div>`,
      footer: html`<button class="btn" data-close type="button">Hủy</button><button class="btn primary" data-submit type="button">${icon('send', 'sm')} Trình ký</button>`,
      onClose: () => { if (!done) resolve(null); },
    });
    const E = dlg.el;
    const watchers = userPicker($('[data-watchers]', E), { multi: true, placeholder: 'Chọn người theo dõi…' });
    const pickers = new Map();

    // ---- Tệp
    function renderFile() {
      const host = $('[data-file]', E);
      host.innerHTML = String(html`<div class="card card-body">
        ${st.fileId ? html`<div class="row"><span class="avatar sm" style="background:var(--danger-600)">PDF</span><div class="grow" style="min-width:0"><div class="bold ellipsis">${st.fileName || `Tệp #${st.fileId}`}</div>
            <div class="small muted">${st.numPages ? `${st.numPages} trang` : 'Đang tải…'}${st.sourceType ? `, từ ${m.sourceTypes[st.sourceType] || st.sourceType} #${st.sourceId}` : ''}</div></div></div>` : html`<div class="small muted mb">Chọn tệp PDF cần trình ký</div>`}
        ${fileId ? '' : html`<div class="row wrap mt"><label class="btn sm">${icon('upload', 'sm')} Tải PDF lên<input type="file" accept="application/pdf,.pdf" hidden data-upload></label>
          <button class="btn sm" type="button" data-fromsrc>${icon('paperclip', 'sm')} Chọn từ đề xuất / quy trình / văn bản</button></div>`}</div>`);
      const up = $('[data-upload]', host);
      if (up) up.addEventListener('change', async () => {
        const f = up.files[0]; if (!f) return;
        if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') { toast('Chỉ chọn tệp PDF', 'warning'); return; }
        try {
          const [res] = await api.upload([f]);
          setFile(res.id, res.original_name, null, null);
        } catch (e) { toastError(e); }
      });
    }
    async function setFile(id, name, sType, sId, sTitle) {
      st.fileId = id; st.fileName = name; st.sourceType = sType; st.sourceId = sId; st.numPages = 0;
      st.signers.forEach((s) => { s.placements = []; });
      const ti = $('[data-title]', E);
      if (!ti.value.trim()) ti.value = (sTitle || String(name || '').replace(/\.pdf$/i, '')).slice(0, 300);
      renderFile();
      await loadViewer();
    }
    on(E, 'click', '[data-fromsrc]', async () => {
      const f = await pickSourceFile();
      if (f) setFile(f.id, f.original_name, f.source_type, f.source_id, f.source_title);
    });

    // ---- Xem PDF & đặt vị trí
    async function loadViewer() {
      const host = $('[data-viewer]', E);
      if (!st.fileId) { host.innerHTML = String(empty('Chưa chọn tệp PDF', 'file')); return; }
      try {
        st.view = await renderPdf(host, st.fileId, { maxWidth: 760 });
        st.numPages = st.view.numPages;
        renderFile(); drawBoxes();
      } catch (_) { st.view = null; }
    }
    function drawBoxes() {
      if (!st.view) return;
      for (const pg of st.view.pages) pg.layer.innerHTML = '';
      for (const s of st.signers) {
        if (s.role === 'approve') continue;
        const name = s.user_id ? userName(s.user_id) : 'Chưa chọn người';
        s.placements.forEach((p, i) => {
          const pg = st.view.pages[p.page - 1];
          const lbl = s.role === 'number' ? `${i === 0 ? 'Ô Số' : 'Ô Ngày ban hành'}: ${name}` : `${ROLE[s.role][0]}: ${name}`;
          if (pg) pg.layer.appendChild(boxEl(p, { label: lbl, color: s.color, removeKey: `${s.key}:${i}`, strong: s.key === st.cur }));
        });
      }
    }
    function renderCur() {
      const sel = $('[data-cur]', E);
      const opts = st.signers.filter((s) => s.role !== 'approve');
      if (!opts.some((s) => s.key === st.cur)) st.cur = opts.length ? opts[0].key : null;
      sel.innerHTML = String(opts.length ? html`${opts.map((s) => html`<option value="${s.key}" ${s.key === st.cur ? raw('selected') : ''}>${ROLE[s.role][0]} – ${s.user_id ? userName(s.user_id) : '(chưa chọn người)'} (${s.placements.length} vị trí)</option>`)}`
        : html`<option value="">— Không có người ký cần đặt vị trí —</option>`);
    }
    $('[data-cur]', E).addEventListener('change', (e) => { st.cur = e.target.value; drawBoxes(); });
    $('[data-viewer]', E).addEventListener('click', (e) => {
      const rm = e.target.closest('[data-rmbox]');
      if (rm) {
        const [key, idx] = rm.dataset.rmbox.split(':');
        const s = st.signers.find((x) => x.key === key);
        if (s) s.placements.splice(Number(idx), 1);
        drawBoxes(); renderCur(); renderSigners(false); return;
      }
      const layer = e.target.closest('[data-layer]');
      if (!layer) return;
      const s = st.signers.find((x) => x.key === st.cur);
      if (!s) { toast('Hãy thêm người ký (vai trò Ký / Ký nháy) trước khi đặt vị trí', 'warning'); return; }
      if (s.role === 'number' && s.placements.length >= 2) { toast('Bước cấp số đặt tối đa 2 ô: ô Số và ô Ngày ban hành (bấm × để đặt lại)', 'warning'); return; }
      const r = layer.getBoundingClientRect();
      const box = s.role === 'number' && s.placements.length === 1 ? DEF_BOX.numberDate : (DEF_BOX[s.role] || DEF_BOX.sign);
      const x = clamp((e.clientX - r.left) / r.width - box.w / 2, 0, 1 - box.w);
      const y = clamp((e.clientY - r.top) / r.height - box.h / 2, 0, 1 - box.h);
      s.placements.push({ page: Number(layer.dataset.layer), x: +x.toFixed(4), y: +y.toFixed(4), w: box.w, h: box.h });
      drawBoxes(); renderCur(); renderSigners(false);
    });

    // ---- Người ký
    function renderSigners(full = true) {
      const host = $('[data-signers]', E);
      const par = $('input[name=esign_order]:checked', E).value === 'parallel';
      if (full) {
        pickers.clear();
        host.innerHTML = String(html`${st.signers.map((s, i) => html`<div data-sk="${s.key}" style="border:1px solid var(--border);border-left:4px solid ${s.color};border-radius:8px;padding:8px;margin-bottom:8px">
          <div class="row"><b style="min-width:18px">${par ? '•' : `${i + 1}.`}</b><div data-up style="flex:1;min-width:0"></div></div>
          <div class="row mt"><select data-role>${roleOpts.map(([k, [l]]) => html`<option value="${k}" ${k === s.role ? raw('selected') : ''}>${l}</option>`)}</select>
            <span class="small muted" data-pc></span>
            <span class="ml-auto"></span>
            <button class="btn xs ghost" type="button" data-mv="-1" title="Lên" ${i === 0 ? raw('disabled') : ''}>${icon('arrow-up', 'sm')}</button>
            <button class="btn xs ghost" type="button" data-mv="1" title="Xuống" ${i === st.signers.length - 1 ? raw('disabled') : ''}>${icon('arrow-down', 'sm')}</button>
            <button class="btn xs ghost" type="button" data-rms title="Bỏ">${icon('trash', 'sm')}</button></div></div>`)}`);
        for (const s of st.signers) {
          const box = $(`[data-sk="${s.key}"]`, host);
          pickers.set(s.key, userPicker($('[data-up]', box), { value: s.user_id, placeholder: 'Chọn người…' }));
        }
      }
      for (const s of st.signers) {
        const pc = $(`[data-sk="${s.key}"] [data-pc]`, host);
        if (pc) pc.textContent = s.role === 'approve' ? 'không đặt chữ ký' : s.role === 'number' ? (s.placements.length ? `${s.placements.length}/2 ô (Số, Ngày)` : 'chưa đặt ô, tự đặt ở đầu trang 1') : (s.placements.length ? `${s.placements.length} vị trí` : 'chưa đặt vị trí');
      }
    }
    const signerOf = (node) => st.signers.find((s) => s.key === node.closest('[data-sk]').dataset.sk);
    on(E, 'change', '[data-sk] [data-up]', (e, t) => {
      const s = signerOf(t);
      s.user_id = pickers.get(s.key).getValue();
      renderCur(); drawBoxes();
    });
    on(E, 'change', '[data-sk] [data-role]', (e, t) => {
      const s = signerOf(t);
      s.role = t.value;
      if (s.role === 'approve' || s.role === 'number') s.placements = [];
      else { const b = DEF_BOX[s.role]; s.placements = s.placements.map((p) => ({ ...p, w: b.w, h: b.h, x: Math.min(p.x, 1 - b.w), y: Math.min(p.y, 1 - b.h) })); }
      renderSigners(false); renderCur(); drawBoxes();
    });
    on(E, 'click', '[data-sk] [data-mv]', (e, t) => {
      const s = signerOf(t); const i = st.signers.indexOf(s); const j = i + Number(t.dataset.mv);
      if (j < 0 || j >= st.signers.length) return;
      [st.signers[i], st.signers[j]] = [st.signers[j], st.signers[i]];
      renderSigners(); renderCur();
    });
    on(E, 'click', '[data-sk] [data-rms]', (e, t) => {
      const s = signerOf(t);
      st.signers = st.signers.filter((x) => x !== s);
      renderSigners(); renderCur(); drawBoxes();
    });
    on(E, 'click', '[data-addsigner]', () => { const s = newSigner(); st.signers.push(s); st.cur = s.key; renderSigners(); renderCur(); });
    $$('input[name=esign_order]', E).forEach((r) => r.addEventListener('change', () => renderSigners()));

    // ---- Gửi
    const btn = $('[data-submit]', E);
    btn.addEventListener('click', async () => {
      const titleV = $('[data-title]', E).value.trim();
      if (!st.fileId) { toast('Vui lòng chọn tệp PDF', 'warning'); return; }
      if (!titleV) { toast('Vui lòng nhập tiêu đề tài liệu', 'warning'); $('[data-title]', E).focus(); return; }
      const list = st.signers.filter((s) => s.user_id);
      if (!list.length) { toast('Vui lòng chọn ít nhất một người ký / xác nhận', 'warning'); return; }
      if (list.length !== st.signers.length) { toast('Có dòng người ký chưa chọn người — chọn người hoặc bỏ dòng đó', 'warning'); return; }
      const ids = list.map((s) => s.user_id);
      if (new Set(ids).size !== ids.length) { toast('Một người được chọn trùng nhiều lần', 'warning'); return; }
      if (list.filter((s) => s.role === 'number').length > 1) { toast('Chỉ một người làm bước cấp số, ngày ban hành', 'warning'); return; }
      if (list.some((s) => s.role === 'number') && !list.some((s) => s.role === 'sign')) { toast('Bước cấp số phải sau ít nhất một người ký', 'warning'); return; }
      const noPlace = list.filter((s) => !['approve', 'number'].includes(s.role) && !s.placements.length);
      if (noPlace.length && !(await confirmDialog(`${noPlace.map((s) => userName(s.user_id)).join(', ')} chưa được đặt vị trí chữ ký.\nHệ thống sẽ tự đặt ở cuối trang cuối của tài liệu. Tiếp tục trình ký?`, { okText: 'Tiếp tục' }))) return;
      const due = $('[data-due]', E).value;
      const body = {
        file_id: st.fileId, title: titleV, description: $('[data-desc]', E).value.trim() || null,
        sign_order: $('input[name=esign_order]:checked', E).value,
        signers: list.map((s) => ({ user_id: s.user_id, role: s.role, placements: s.role === 'approve' ? [] : s.placements })),
        watchers: watchers.getValue(), due_date: due ? due.replace('T', ' ') : null,
        source_type: st.sourceType || null, source_id: st.sourceId || null,
        sla_hours: $('[data-sla]', E).value ? Number($('[data-sla]', E).value) : null,
        provider: ($('input[name=esign_provider]:checked', E) || {}).value || 'internal', replaces_id: replacesId || null,
      };
      btn.disabled = true;
      try {
        const r = await api.post('/esign', body);
        toast(`Đã trình ký — mã hồ sơ ${r.code}`, 'success');
        done = true; dlg.close(); resolve(r);
      } catch (e) { toastError(e); btn.disabled = false; }
    });

    renderFile(); renderSigners(); renderCur(); loadViewer();
  });
}

// =====================================================================================================
// CHI TIẾT HỒ SƠ KÝ
// =====================================================================================================
let liveReload = null;
window.addEventListener('qtdh:esign', (e) => {
  const d = e.detail && e.detail.data;
  if (liveReload && d) liveReload(d.id);
});

function versionLabel(v) {
  if (v.kind === 'original') return 'Bản gốc';
  if (v.kind === 'final') return 'Bản cuối (có trang xác nhận)';
  return `Sau khi ${v.user_name || ''} ${v.role === 'initial' ? 'ký nháy' : 'ký'}`;
}

async function detailPage(el, ctx) {
  const [m, d] = await Promise.all([meta(), api.get(`/esign/${ctx.params.id}`)]);
  ctx.setTitle(d.title);
  const p = d.perm;
  const reload = () => ctx.setQuery({}, { replace: true });
  liveReload = (id) => {
    if (Number(id) !== d.id || !ctx.isCurrent() || document.querySelector('#modal-root .modal-backdrop')) return;
    toast('Hồ sơ ký vừa được cập nhật', 'info'); reload();
  };
  const latest = d.versions[d.versions.length - 1];
  const act = async (fn, ok) => { try { const r = await fn(); if (ok) toast(ok, 'success'); if (r && r.warning) toast(r.warning, 'warning', 8000); reload(); } catch (e) { toastError(e); } };
  const actions = [
    p.sign ? html`<button class="btn success" data-act="sign">${icon('edit', 'sm')} ${d.me.role === 'initial' ? 'Ký nháy' : 'Ký'}</button>` : '',
    p.approve ? html`<button class="btn success" data-act="approve">${icon('check', 'sm')} Xác nhận</button>` : '',
    p.number ? html`<button class="btn success" data-act="number">${icon('hash', 'sm')} Điền số, ngày ban hành</button>` : '',
    p.reject ? html`<button class="btn warning" data-act="reject">${icon('x', 'sm')} Từ chối</button>` : '',
    p.finalize ? html`<button class="btn primary" data-act="finalize">${icon('refresh', 'sm')} Hoàn tất lại</button>` : '',
    d.final_file_id ? html`<a class="btn primary" href="/api/files/${d.final_file_id}">${icon('download', 'sm')} Tải bản đã ký</a>` : '',
    html`<button class="btn ghost" data-act="more">${icon('more')}</button>`,
  ];
  const stepCls = (s) => (['signed', 'approved'].includes(s.status) ? 'done' : s.status === 'pending' ? 'current' : s.status === 'rejected' ? 'rejected' : '');
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/esign">Ký điện tử</a>`, title: d.title,
    sub: html`${d.code}, Trình bởi ${d.creator_name}, ${relTime(d.created_at)} ${sourceBadge(d.source_group)}`, actions,
  })}
  ${disclaimerBox(d.disclaimer)}
  ${d.replaces ? html`<div class="card card-body mb esg-replace-note">${icon('refresh', 'sm')} <b>Thay thế cho</b> hồ sơ ${d.replaces.can_view ? html`<a href="#/esign/${d.replaces.id}">${d.replaces.code}</a>` : d.replaces.code}: ${d.replaces.title} (hồ sơ cũ đã bị vô hiệu)</div>` : ''}
  ${d.replaced_by ? html`<div class="card card-body mb esg-replaced-note">${icon('lock', 'sm')} Hồ sơ này <b>đã được thay thế</b> bởi hồ sơ ${d.replaced_by.can_view ? html`<a href="#/esign/${d.replaced_by.id}">${d.replaced_by.code}</a>` : d.replaced_by.code}: ${d.replaced_by.title}</div>` : ''}
  ${p.number ? html`<div class="card card-body mb esg-turn-note">${icon('bell', 'sm')} <b>Đến lượt bạn điền số, ngày ban hành.</b> Lãnh đạo đã ký; ô “Số” và ô “Ngày ban hành” được tô đậm trên tài liệu.</div>` : ''}
  ${p.sign || p.approve ? html`<div class="card card-body mb" style="border-left:4px solid var(--violet)">${icon('bell', 'sm')} <b>Đến lượt bạn ${p.approve ? 'xác nhận' : d.me.role === 'initial' ? 'ký nháy' : 'ký'}.</b> ${p.approve ? 'Đọc tài liệu rồi bấm “Xác nhận”.' : 'Vị trí chữ ký của bạn được tô đậm trên tài liệu.'}</div>` : ''}
  ${d.status === 'rejected' ? html`<div class="card card-body mb" style="border-left:4px solid var(--danger-600)">${icon('x', 'sm')} <b>Đã từ chối</b> bởi ${d.rejected_by_name} lúc ${fmtDateTime(d.rejected_at)}: ${d.reject_reason}</div>` : ''}
  ${d.status === 'voided' ? html`<div class="card card-body mb" style="border-left:4px solid var(--muted)">${icon('lock', 'sm')} <b>Đã thu hồi / vô hiệu</b> bởi ${d.voided_by_name} lúc ${fmtDateTime(d.voided_at)}: ${d.void_reason}</div>` : ''}
  ${d.status === 'completed' ? html`<div class="card card-body mb" style="border-left:4px solid var(--success)">${icon('check', 'sm')} <b>Hoàn thành ký</b> lúc ${fmtDateTime(d.completed_at)}. Bản cuối có trang xác nhận và mã QR xác minh.
    <div class="small muted mt">SHA-256 bản cuối: <code style="word-break:break-all">${d.final_sha256}</code></div></div>` : ''}
  <div class="card card-body mb"><div class="steps">${d.signers.map((s, i) => html`<div class="step ${stepCls(s)}"><span class="n">${stepCls(s) === 'done' ? '✓' : stepCls(s) === 'rejected' ? '!' : d.sign_order === 'parallel' ? '•' : i + 1}</span>${s.full_name} (${ROLE[s.role][0]})</div>`)}</div></div>
  <div class="grid side"><div class="stack">
    <div class="card"><div class="card-head">${icon('file-text', 'sm')}<h3>Tài liệu</h3><div class="actions">
      <select data-ver>${d.versions.map((v) => html`<option value="${v.file_id}" ${v.id === latest.id ? raw('selected') : ''}>v${v.version} – ${versionLabel(v)}</option>`)}</select>
      <a class="btn sm" data-dl href="/api/files/${latest.file_id}" title="Tải phiên bản đang xem">${icon('download', 'sm')}</a></div></div>
      <div data-viewer style="height:78vh;overflow:auto;background:var(--surface-2);padding:12px"></div></div>
    <div class="card card-body" data-comments></div>
  </div>
  <div class="stack">
    <div class="card card-body"><div class="detail-grid">
      <div class="k">Mã hồ sơ</div><div class="bold">${d.code}</div>
      <div class="k">Trạng thái</div><div>${docStatus(d)}</div>
      <div class="k">Người trình</div><div>${userCell(d.created_by)}</div>
      <div class="k">Thời điểm trình</div><div>${fmtDateTime(d.created_at)}</div>
      <div class="k">Thứ tự ký</div><div>${d.sign_order === 'parallel' ? 'Song song' : 'Tuần tự'}</div>
      <div class="k">Hạn ký</div><div>${d.due_date ? html`<span class="${d.overdue ? 'text-danger bold' : ''}">${fmtDateTime(d.due_date)}</span>` : '—'}</div>
      <div class="k">Số trang</div><div>${d.page_count}</div>
      <div class="k">Hình thức ký</div><div>${d.provider_name || 'Chữ ký điện tử nội bộ'}</div>
      <div class="k">Thời hạn mỗi lượt</div><div>${d.sla_hours} giờ làm việc</div>
      ${d.number_text ? html`<div class="k">Số, ngày ban hành</div><div class="bold">${d.number_text}, ${fmtDate(d.number_date)}</div>` : ''}
      <div class="k">Nơi ký</div><div>${d.source ? (d.source.can_view && d.source.link ? html`<a href="#${d.source.link}">${d.source.label} #${d.source.id}${d.source.title ? ` – ${d.source.title}` : ''}</a>` : `${d.source.label} #${d.source.id}`) : 'Ký điện tử (tải lên trực tiếp)'}</div>
      <div class="k">Theo dõi</div><div>${d.watchers.length ? avatars(d.watchers, 8) : html`<span class="muted">—</span>`}</div>
      ${d.description ? html`<div class="k">Nội dung trình</div><div class="pre small">${d.description}</div>` : ''}
    </div></div>
    <div class="card"><div class="card-head">${icon('users', 'sm')}<h3>Người ký / xác nhận</h3></div><div class="card-body tight"><div class="list">${d.signers.map((s, i) => html`<div class="list-item">
      ${avatar({ full_name: s.full_name, avatar_color: s.avatar_color }, 'sm')}
      <div class="grow" style="min-width:0"><div class="title">${d.sign_order === 'parallel' ? '' : `${i + 1}. `}${s.full_name}</div>
        <div class="small muted">${s.signer_title || s.user_title || s.position_name || ''}</div>
        ${s.acted_at ? html`<div class="small">${fmtDateTime(s.acted_at)}${s.ip ? html`, <span class="muted">IP ${s.ip}</span>` : ''}</div>` : ''}
        ${s.status === 'pending' && s.sla_due_at ? html`<div class="small">Hạn lượt: ${slaCell(s.sla_due_at, s.sla_due_at < nowStamp())}</div>` : ''}
        ${s.delegated_from ? html`<div class="small muted">Nhận bàn giao từ ${userName(s.delegated_from)}</div>` : ''}
        ${s.note ? html`<div class="small muted">“${s.note}”</div>` : ''}
        ${s.auto_placed && s.status !== 'signed' ? html`<div class="small muted">Vị trí ký đặt tự động (cuối trang cuối)</div>` : ''}</div>
      <div style="text-align:right">${roleBadge(s.role)}<div class="mt0">${statusBadge(SIGNER_STATUS, s.status)}</div></div></div>`)}</div></div></div>
    <div class="card"><div class="card-head">${icon('layers', 'sm')}<h3>Phiên bản & mã băm</h3></div><div class="card-body">${d.versions.map((v) => html`<div class="mb small">
      <div class="row"><b>v${v.version}</b> ${versionLabel(v)} <a class="ml-auto" href="/api/files/${v.file_id}" title="Tải">${icon('download', 'sm')}</a></div>
      <div class="muted">${fmtDateTime(v.created_at)}, ${fmtSize(v.size)}</div>
      <code class="muted" style="word-break:break-all;font-size:11px">${v.sha256}</code></div>`)}</div></div>
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử</h3></div><div class="card-body" style="max-height:420px;overflow:auto">${historyTimeline(d.history)}</div></div>
  </div></div>`);

  mountComments($('[data-comments]', el), { entity: 'esign_doc', entityId: d.id });

  // ---- Xem tài liệu + vị trí chữ ký còn chờ
  const viewer = $('[data-viewer]', el);
  const showVersion = async (fid) => {
    let view;
    try { view = await renderPdf(viewer, fid, { maxWidth: 820 }); } catch (_) { return; }
    if (d.status !== 'pending' || Number(fid) !== latest.file_id) return;
    d.signers.forEach((s, i) => {
      if (s.role === 'approve' || !['waiting', 'pending'].includes(s.status)) return;
      const mine = s.user_id === store.me.id;
      s.placements.forEach((pl, k) => {
        const pg = view.pages[pl.page - 1];
        const what = s.role === 'number' ? (k === 0 ? 'Ô Số' : 'Ô Ngày ban hành') : ROLE[s.role][0];
        if (pg) pg.layer.appendChild(boxEl(pl, { label: `${mine ? 'Vị trí của bạn' : s.full_name} (${what})`, color: mine ? '#6d28d9' : COLORS[i % COLORS.length], dashed: !mine, strong: mine }));
      });
    });
  };
  const verSel = $('[data-ver]', el);
  verSel.addEventListener('change', () => { $('[data-dl]', el).href = `/api/files/${verSel.value}`; showVersion(verSel.value); });
  showVersion(latest.file_id);

  // ---- Thao tác
  on(el, 'click', '[data-act=sign]', async () => { if (await openSignDialog(d, m)) reload(); });
  on(el, 'click', '[data-act=number]', async () => { if (await openNumberDialog(d, m)) reload(); });
  on(el, 'click', '[data-act=approve]', async () => {
    const r = await formModal({
      title: 'Xác nhận tài liệu', size: 'sm', submitText: 'Xác nhận',
      intro: html`<div class="small muted mb">Xác nhận bạn đã đọc và đồng ý nội dung tài liệu “${d.title}”. Nhập lại mật khẩu đăng nhập để xác thực.</div><div class="small" style="color:var(--warning)">${DISCLAIMER_SHORT}</div>`,
      fields: [{ name: 'password', label: 'Mật khẩu đăng nhập', type: 'password', required: true, full: true, autocomplete: 'current-password' },
        { name: 'note', label: 'Ý kiến (không bắt buộc)', type: 'textarea', rows: 2, full: true }],
      onSubmit: (v) => api.post(`/esign/${d.id}/approve`, v),
    });
    if (r) { toast(r.status === 'completed' ? 'Đã xác nhận — hồ sơ hoàn thành ký' : 'Đã xác nhận', 'success'); if (r.warning) toast(r.warning, 'warning', 8000); reload(); }
  });
  on(el, 'click', '[data-act=reject]', async () => {
    const reason = await promptDialog({ title: 'Từ chối ký', label: 'Lý do từ chối (bắt buộc)', required: true, multiline: true, okText: 'Từ chối' });
    if (reason) act(() => api.post(`/esign/${d.id}/reject`, { reason }), 'Đã từ chối ký');
  });
  on(el, 'click', '[data-act=finalize]', () => act(() => api.post(`/esign/${d.id}/finalize`), 'Đã tạo bản cuối'));
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    p.remind ? { label: 'Nhắc người đang đến lượt', icon: 'bell', onClick: () => act(() => api.post(`/esign/${d.id}/remind`), 'Đã gửi nhắc ký') } : null,
    p.watchers ? { label: 'Sửa người theo dõi', icon: 'users', onClick: async () => {
      const r = await formModal({ title: 'Người theo dõi', size: 'sm', values: { watchers: d.watchers }, fields: [{ name: 'watchers', label: 'Người theo dõi', type: 'users' }], onSubmit: (v) => api.put(`/esign/${d.id}/watchers`, v) });
      if (r) reload();
    } } : null,
    { label: 'Tải phiên bản hiện tại', icon: 'download', href: `/api/files/${d.current_file_id}` },
    { label: 'Biên bản ký (PDF)', icon: 'file-text', href: `/api/esign/${d.id}/record.pdf` },
    { label: 'Biên bản ký (bản in)', icon: 'printer', href: `#/esign/${d.id}/record` },
    p.replace ? { label: 'Tạo hồ sơ thay thế', icon: 'refresh', onClick: async () => {
      const r = await openSignFlow({ title: d.title, replacesId: d.id, replacesCode: d.code, signers: d.signers.map((s) => ({ user_id: s.user_id, role: s.role })) });
      if (r && r.id) ctx.navigate(`/esign/${r.id}`);
    } } : null,
    { label: 'Mở trang xác minh', icon: 'shield', href: `#/esign/verify?code=${encodeURIComponent(d.verify_token)}` },
    { label: 'Sao chép liên kết', icon: 'link', onClick: () => { navigator.clipboard.writeText(`${location.origin}/#/esign/${d.id}`); toast('Đã sao chép liên kết', 'success'); } },
    p.void ? { sep: true } : null,
    p.void ? { label: 'Thu hồi / vô hiệu hồ sơ', icon: 'lock', danger: true, onClick: async () => {
      const reason = await promptDialog({ title: 'Thu hồi, vô hiệu hồ sơ ký', label: 'Lý do thu hồi (bắt buộc) — các chữ ký đã có không còn giá trị', required: true, multiline: true, okText: 'Thu hồi' });
      if (reason) act(() => api.post(`/esign/${d.id}/void`, { reason }), 'Đã thu hồi hồ sơ ký');
    } } : null,
  ]));
}

/** Hộp thoại ký: chọn mẫu chữ ký + nhập lại mật khẩu đăng nhập. */
async function openSignDialog(d, m) {
  let sigs = [];
  try { sigs = await api.get('/esign/signatures'); } catch (e) { toastError(e); return false; }
  const want = d.me.role === 'initial' ? 'initial' : 'signature';
  return new Promise((resolve) => {
    let done = false; let selected = null;
    const dlg = modal({
      title: d.me.role === 'initial' ? 'Ký nháy tài liệu' : 'Ký tài liệu', size: 'lg',
      body: html`<div class="small mb">Tài liệu: <b>${d.title}</b> (${d.code}) — chữ ký sẽ được đóng vào ${d.me.placements.length} vị trí đã đặt, kèm dòng
          “${d.me.role === 'initial' ? 'Đã ký nháy' : 'Đã ký'}: ${store.me.full_name}${store.me.title ? ` – ${store.me.title}` : ''} – giờ:phút ngày/tháng/năm”.</div>
        <div class="row between mb"><b>Chọn mẫu chữ ký</b><button class="btn sm" type="button" data-newsig>${icon('plus', 'sm')} Tạo chữ ký mới</button></div>
        <div data-sigs class="grid c3 mb"></div>
        <div class="field"><label class="lbl">Mật khẩu đăng nhập (xác thực ký) <span class="req">*</span></label><input type="password" data-pw autocomplete="current-password"></div>
        <div class="field mt"><label class="lbl">Ý kiến (không bắt buộc)</label><textarea rows="2" data-note maxlength="1000"></textarea></div>
        <div class="small mt" style="color:var(--warning)">${icon('alert', 'sm')} ${DISCLAIMER_SHORT}</div>
        ${fontWarnBox(m)}`,
      footer: html`<button class="btn" data-close type="button">Hủy</button><button class="btn success" data-ok type="button">${icon('edit', 'sm')} Ký</button>`,
      onClose: () => { if (!done) resolve(false); },
    });
    const E = dlg.el;
    const renderSigs = () => {
      if (!sigs.some((s) => s.id === selected)) {
        const pick = sigs.find((s) => s.kind === want && s.is_default) || sigs.find((s) => s.kind === want) || sigs.find((s) => s.is_default) || sigs[0];
        selected = pick ? pick.id : null;
      }
      $('[data-sigs]', E).innerHTML = String(sigs.length ? html`${sigs.map((s) => html`<label class="card card-body" style="cursor:pointer;${s.id === selected ? 'outline:2px solid var(--success)' : ''}">
        <div class="row"><input type="radio" name="esign_sig" value="${s.id}" ${s.id === selected ? raw('checked') : ''}> <span class="small bold">${s.name}</span> ${badge(s.kind === 'initial' ? 'Ký nháy' : 'Chữ ký', s.kind === 'initial' ? 'violet' : 'blue')}</div>
        <div style="height:70px;display:flex;align-items:center;justify-content:center;margin-top:6px;background:repeating-conic-gradient(#f3f5f9 0% 25%, #fff 0% 50%) 50% / 14px 14px"><img src="/api/files/${s.file_id}?inline=1" alt="" style="max-height:66px;max-width:100%"></div></label>`)}`
        : html`<div class="muted small" style="grid-column:1/-1">Bạn chưa có mẫu chữ ký — bấm “Tạo chữ ký mới”.</div>`);
    };
    on(E, 'change', 'input[name=esign_sig]', (e, t) => { selected = Number(t.value); renderSigs(); });
    on(E, 'click', '[data-newsig]', async () => {
      if (await openSignatureCreator({ kind: want })) { sigs = await api.get('/esign/signatures'); selected = null; renderSigs(); }
    });
    const ok = $('[data-ok]', E);
    const submit = async () => {
      const password = $('[data-pw]', E).value;
      if (!selected) { toast('Vui lòng chọn hoặc tạo mẫu chữ ký', 'warning'); return; }
      if (!password) { toast('Vui lòng nhập mật khẩu đăng nhập để xác thực', 'warning'); $('[data-pw]', E).focus(); return; }
      ok.disabled = true;
      try {
        const r = await api.post(`/esign/${d.id}/sign`, { password, signature_id: selected, note: $('[data-note]', E).value.trim() || null });
        toast(r.status === 'completed' ? 'Đã ký — hồ sơ hoàn thành, đã tạo bản cuối có trang xác nhận' : `Đã ký (phiên bản ${r.version})`, 'success');
        if (r.warning) toast(r.warning, 'warning', 8000);
        done = true; dlg.close(); resolve(true);
      } catch (e) { toastError(e); ok.disabled = false; $('[data-pw]', E).value = ''; $('[data-pw]', E).focus(); }
    };
    ok.addEventListener('click', submit);
    $('[data-pw]', E).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    renderSigs();
    setTimeout(() => $('[data-pw]', E).focus(), 50);
  });
}

// =====================================================================================================
// CHỮ KÝ CỦA TÔI
// =====================================================================================================
/** Cắt sát vùng có nét vẽ (pixel không trong suốt), chừa lề nhỏ. */
function cropCanvas(cv) {
  const g = cv.getContext('2d');
  const { width: w, height: h } = cv;
  const px = g.getImageData(0, 0, w, h).data;
  let x0 = w; let y0 = h; let x1 = -1; let y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (px[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
  }
  if (x1 < 0) return null;
  const pad = 8;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext('2d').drawImage(cv, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}
/** Ảnh tải lên → PNG, tùy chọn làm trong nền trắng (ảnh chụp/scan chữ ký). */
function imageToPng(dataUrl, transparentWhite) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(img.width * scale)); cv.height = Math.max(1, Math.round(img.height * scale));
      const g = cv.getContext('2d');
      g.drawImage(img, 0, 0, cv.width, cv.height);
      if (transparentWhite) {
        const id = g.getImageData(0, 0, cv.width, cv.height); const p = id.data;
        for (let i = 0; i < p.length; i += 4) { if (p[i] > 225 && p[i + 1] > 225 && p[i + 2] > 225) p[i + 3] = 0; }
        g.putImageData(id, 0, 0);
      }
      resolve(transparentWhite ? (cropCanvas(cv) || cv.toDataURL('image/png')) : cv.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('Không đọc được ảnh'));
    img.src = dataUrl;
  });
}

/** Hộp thoại tạo mẫu chữ ký: vẽ trên canvas hoặc tải ảnh PNG/JPG. Trả về true nếu đã lưu. */
export function openSignatureCreator({ kind = 'signature' } = {}) {
  return new Promise((resolve) => {
    let done = false; let mode = 'draw'; let upload = null; let dirty = false;
    const dlg = modal({
      title: 'Tạo mẫu chữ ký', size: 'lg',
      body: html`<div class="row wrap mb">
          <label class="check"><input type="radio" name="sig_kind" value="signature" ${kind !== 'initial' ? raw('checked') : ''}> Chữ ký</label>
          <label class="check"><input type="radio" name="sig_kind" value="initial" ${kind === 'initial' ? raw('checked') : ''}> Ký nháy (chữ ký tắt)</label>
          <input data-name placeholder="Tên mẫu (VD: Chữ ký chính)" maxlength="100" style="flex:1;min-width:180px">
          <label class="check"><input type="checkbox" data-def checked> Đặt làm mặc định</label></div>
        <div class="btn-group mb"><button class="btn sm active" type="button" data-mode="draw">${icon('edit', 'sm')} Vẽ chữ ký</button><button class="btn sm" type="button" data-mode="upload">${icon('upload', 'sm')} Tải ảnh PNG/JPG</button></div>
        <div data-pane="draw">
          <canvas width="720" height="260" style="width:100%;height:auto;border:1px dashed var(--border-strong);border-radius:8px;background:#fff;touch-action:none;cursor:crosshair"></canvas>
          <div class="row mt"><span class="small muted">Dùng chuột / bút cảm ứng / ngón tay để ký vào khung trên.</span>
            <select data-color class="ml-auto"><option value="#0b2a8a">Mực xanh</option><option value="#111111">Mực đen</option></select>
            <select data-width><option value="3">Nét vừa</option><option value="2">Nét mảnh</option><option value="4.5">Nét đậm</option></select>
            <button class="btn sm" type="button" data-clear>${icon('refresh', 'sm')} Vẽ lại</button></div></div>
        <div data-pane="upload" hidden>
          <label class="dropzone" style="display:block">${icon('upload', 'sm')} Chọn ảnh chữ ký (PNG nền trong suốt là tốt nhất; JPG/ảnh chụp sẽ được làm trong nền trắng)<input type="file" accept="image/png,image/jpeg" hidden data-file></label>
          <label class="check mt"><input type="checkbox" data-white checked> Làm trong suốt nền trắng</label>
          <div data-preview class="mt" style="min-height:90px;display:flex;align-items:center;justify-content:center;background:repeating-conic-gradient(#f3f5f9 0% 25%, #fff 0% 50%) 50% / 14px 14px;border-radius:8px"></div></div>
        <div class="small muted mt">Ảnh chữ ký được lưu riêng tư — chỉ bạn xem được; chỉ được đóng lên tài liệu khi chính bạn ký và nhập lại mật khẩu đăng nhập.</div>`,
      footer: html`<button class="btn" data-close type="button">Hủy</button><button class="btn primary" data-save type="button">Lưu chữ ký</button>`,
      onClose: () => { if (!done) resolve(false); },
    });
    const E = dlg.el;
    const cv = $('canvas', E); const g = cv.getContext('2d');
    const setPen = () => { g.strokeStyle = $('[data-color]', E).value; g.lineWidth = Number($('[data-width]', E).value); g.lineCap = 'round'; g.lineJoin = 'round'; };
    setPen();
    let drawing = false; let last = null;
    const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: ((e.clientX - r.left) * cv.width) / r.width, y: ((e.clientY - r.top) * cv.height) / r.height }; };
    cv.addEventListener('pointerdown', (e) => {
      drawing = true; last = pos(e); cv.setPointerCapture(e.pointerId); setPen();
      g.beginPath(); g.arc(last.x, last.y, g.lineWidth / 2, 0, Math.PI * 2); g.fillStyle = g.strokeStyle; g.fill(); dirty = true;
    });
    cv.addEventListener('pointermove', (e) => {
      if (!drawing) return;
      const p = pos(e);
      g.beginPath(); g.moveTo(last.x, last.y); g.lineTo(p.x, p.y); g.stroke();
      last = p; dirty = true;
    });
    const stop = () => { drawing = false; };
    cv.addEventListener('pointerup', stop); cv.addEventListener('pointercancel', stop); cv.addEventListener('pointerleave', stop);
    on(E, 'click', '[data-clear]', () => { g.clearRect(0, 0, cv.width, cv.height); dirty = false; });
    on(E, 'click', '[data-mode]', (e, b) => {
      mode = b.dataset.mode;
      $$('[data-mode]', E).forEach((x) => x.classList.toggle('active', x === b));
      $$('[data-pane]', E).forEach((x) => { x.hidden = x.dataset.pane !== mode; });
    });
    let rawUpload = null;
    const refreshUpload = async () => {
      if (!rawUpload) return;
      try {
        upload = await imageToPng(rawUpload, $('[data-white]', E).checked);
        $('[data-preview]', E).innerHTML = String(html`<img src="${upload}" alt="" style="max-height:120px;max-width:100%">`);
      } catch (err) { toastError(err); }
    };
    $('[data-file]', E).addEventListener('change', (e) => {
      const f = e.target.files[0]; if (!f) return;
      if (!/^image\/(png|jpeg)$/.test(f.type)) { toast('Chỉ chọn ảnh PNG hoặc JPG', 'warning'); return; }
      if (f.size > 5 * 1024 * 1024) { toast('Ảnh quá lớn (tối đa 5 MB)', 'warning'); return; }
      const fr = new FileReader();
      fr.onload = () => { rawUpload = fr.result; refreshUpload(); };
      fr.readAsDataURL(f);
    });
    $('[data-white]', E).addEventListener('change', refreshUpload);
    const save = $('[data-save]', E);
    save.addEventListener('click', async () => {
      const data = mode === 'draw' ? (dirty ? cropCanvas(cv) : null) : upload;
      if (!data) { toast(mode === 'draw' ? 'Vui lòng vẽ chữ ký vào khung' : 'Vui lòng chọn ảnh chữ ký', 'warning'); return; }
      save.disabled = true;
      try {
        await api.post('/esign/signatures', {
          data_url: data, kind: $('input[name=sig_kind]:checked', E).value, name: $('[data-name]', E).value.trim(), is_default: $('[data-def]', E).checked,
        });
        toast('Đã lưu mẫu chữ ký', 'success');
        done = true; dlg.close(); resolve(true);
      } catch (err) { toastError(err); save.disabled = false; }
    });
  });
}

async function signaturesPage(el, ctx) {
  ctx.setTitle('Chữ ký của tôi');
  liveReload = null;
  const sigs = await api.get('/esign/signatures');
  const group = (kind, label) => {
    const list = sigs.filter((s) => s.kind === kind);
    return html`<div class="card mb"><div class="card-head"><h3>${label} (${list.length})</h3></div><div class="card-body">
      ${list.length ? html`<div class="grid c3">${list.map((s) => html`<div class="card card-body">
        <div class="row"><b class="small">${s.name}</b> ${s.is_default ? badge('Mặc định', 'green') : ''}<button class="btn xs ghost ml-auto" data-more="${s.id}">${icon('more', 'sm')}</button></div>
        <div style="height:110px;display:flex;align-items:center;justify-content:center;margin-top:8px;background:repeating-conic-gradient(#f3f5f9 0% 25%, #fff 0% 50%) 50% / 14px 14px;border-radius:6px"><img src="/api/files/${s.file_id}?inline=1" alt="" style="max-height:100px;max-width:100%"></div>
        <div class="small muted mt">Tạo ${relTime(s.created_at)}</div></div>`)}</div>` : html`<div class="muted small">Chưa có mẫu ${label.toLowerCase()}.</div>`}</div></div>`;
  };
  await meta();
  el.innerHTML = String(html`${pageHead({
    title: 'Chữ ký của tôi', sub: 'Mẫu chữ ký dùng khi ký điện tử nội bộ — ảnh lưu riêng tư, chỉ bạn xem được',
    actions: html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Thêm chữ ký</button>`,
  })}${moduleTabs('signatures')}
    ${disclaimerBox()}
    ${group('signature', 'Chữ ký')}${group('initial', 'Ký nháy (chữ ký tắt)')}
    <div class="card mb" data-ap-card></div>`);
  mountAppearance($('[data-ap-card]', el), sigs);
  const reload = () => ctx.setQuery({}, { replace: true });
  on(el, 'click', '[data-act=new]', async () => { if (await openSignatureCreator()) reload(); });
  on(el, 'click', '[data-more]', (e, b) => {
    const s = sigs.find((x) => x.id === Number(b.dataset.more));
    dropdownMenu(b, [
      !s.is_default ? { label: 'Đặt làm mặc định', icon: 'star', onClick: async () => { try { await api.put(`/esign/signatures/${s.id}`, { is_default: true }); reload(); } catch (err) { toastError(err); } } } : null,
      { label: 'Đổi tên', icon: 'edit', onClick: async () => {
        const name = await promptDialog({ title: 'Đổi tên mẫu chữ ký', label: 'Tên', value: s.name, required: true });
        if (name) { try { await api.put(`/esign/signatures/${s.id}`, { name }); reload(); } catch (err) { toastError(err); } }
      } },
      { sep: true },
      { label: 'Xóa mẫu này', icon: 'trash', danger: true, onClick: async () => {
        if (!(await confirmDialog('Xóa mẫu chữ ký này? Các tài liệu đã ký trước đây không bị ảnh hưởng.', { danger: true, okText: 'Xóa' }))) return;
        try { await api.del(`/esign/signatures/${s.id}`); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
      } },
    ]);
  });
}

// =====================================================================================================
// XÁC MINH
// =====================================================================================================
function briefCard(b) {
  if (!b) return '';
  return html`<div class="card card-body mb"><div class="detail-grid">
    <div class="k">Mã hồ sơ</div><div class="bold">${b.code}${b.can_view && b.id ? html`, <a href="#/esign/${b.id}">Mở hồ sơ</a>` : ''}</div>
    <div class="k">Tài liệu</div><div>${b.title}</div>
    <div class="k">Trạng thái</div><div>${statusBadge(STATUS, b.status)}</div>
    <div class="k">Người trình</div><div>${b.creator_name}</div>
    <div class="k">Thời điểm trình</div><div>${fmtDateTime(b.created_at)}</div>
    ${b.completed_at ? html`<div class="k">Hoàn thành</div><div>${fmtDateTime(b.completed_at)}</div>` : ''}
    <div class="k">Người ký</div><div>${b.signers.map((s) => html`<div class="small">${s.name}${s.title ? ` – ${s.title}` : ''}, ${s.role}, <b>${s.status}</b>${s.acted_at ? `, ${fmtDateTime(s.acted_at)}` : ''}</div>`)}</div>
    ${b.final_sha256 ? html`<div class="k">SHA-256 bản cuối</div><div><code style="word-break:break-all;font-size:11px">${b.final_sha256}</code></div>` : ''}
  </div></div>`;
}
async function verifyPage(el, ctx) {
  ctx.setTitle('Xác minh tài liệu ký điện tử');
  liveReload = null;
  const code = ctx.query.code || '';
  let info = null; let infoErr = null;
  if (code) { try { info = await api.get(`/esign/verify/${encodeURIComponent(code)}`); } catch (e) { infoErr = e.message; } }
  el.innerHTML = String(html`${pageHead({ title: 'Xác minh tài liệu', sub: 'Tải tệp PDF lên để so mã băm SHA-256 với bản cuối đã ký lưu trong hệ thống' })}
    ${moduleTabs('verify')}
    ${disclaimerBox()}
    ${code ? html`<div class="mb"><b>Mã xác minh:</b> <code>${code}</code></div>${infoErr ? html`<div class="card card-body mb text-danger">${infoErr}</div>` : briefCard(info)}` : ''}
    <div class="card card-body mb">
      <label class="dropzone" style="display:block" data-dz>${icon('upload', 'sm')} Kéo thả hoặc bấm để chọn tệp PDF cần xác minh${code ? ' (đối chiếu với hồ sơ của mã xác minh trên)' : ''}<input type="file" accept="application/pdf,.pdf" hidden data-file></label>
      <div class="small muted mt">Tệp chỉ dùng để tính mã băm, không được lưu lại. Tài liệu hợp lệ khi mã băm trùng khớp tuyệt đối với bản cuối (kể cả trang xác nhận) — chỉ cần sửa 1 ký tự, mã băm sẽ khác.</div>
    </div>
    <div data-result></div>`);
  const out = $('[data-result]', el);
  const check = async (file) => {
    if (!file) return;
    out.innerHTML = String(loading('Đang tính mã băm và đối chiếu…'));
    try {
      const r = await api(`/esign/verify${code ? `?code=${encodeURIComponent(code)}` : ''}`, { method: 'POST', form: file });
      const color = r.level === 'success' ? 'var(--success)' : r.level === 'warning' ? 'var(--warning)' : 'var(--danger-600)';
      out.innerHTML = String(html`<div class="card card-body mb" style="border-left:6px solid ${color}">
        <div class="bold" style="color:${color};font-size:16px">${icon(r.valid ? 'check' : 'alert')} ${r.message}</div>
        <div class="small mt">Tệp: <b>${file.name}</b> (${fmtSize(file.size)})</div>
        <div class="small">SHA-256 của tệp: <code style="word-break:break-all">${r.sha256}</code></div></div>
        ${r.doc && !code ? briefCard(r.doc) : ''}`);
    } catch (e) { out.innerHTML = String(html`<div class="card card-body text-danger">${e.message}</div>`); }
  };
  $('[data-file]', el).addEventListener('change', (e) => check(e.target.files[0]));
  const dz = $('[data-dz]', el);
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('over'));
  dz.addEventListener('drop', (e) => { e.preventDefault(); dz.classList.remove('over'); check(e.dataTransfer.files[0]); });
}

// =====================================================================================================
// ĐỢT 3: THIẾT LẬP, KÝ HÀNG LOẠT, CẤP SỐ TRONG LUỒNG KÝ, BIÊN BẢN KÝ, BÁO CÁO KÝ, MẪU HIỂN THỊ CHỮ KÝ
// =====================================================================================================
const nowStamp = () => { const d = new Date(); const p2 = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
const fmtHours = (h) => (h === null || h === undefined ? '—' : `${String(h).replace('.', ',')} giờ`);
const slaCell = (due, overdue) => (due ? html`<span class="${overdue ? 'text-danger bold' : ''}">${fmtDateTime(due)}</span>` : html`<span class="muted">—</span>`);

/** Thiết lập toàn hệ thống (quản trị): phông, địa chỉ, SLA, giờ làm việc, mẫu hiển thị chữ ký chung. */
async function openSettings(m, onDone) {
  const s = m.settings || {};
  const ap = s.appearance || {};
  const r = await formModal({
    title: 'Thiết lập Ký điện tử', size: 'lg',
    values: { ...s, ap_image: ap.show_image, ap_label: ap.show_label, ap_name: ap.show_name, ap_title: ap.show_title, ap_time: ap.show_time, ap_format: ap.date_format, ap_color: ap.color, ap_personal: ap.allow_personal },
    intro: html`<div class="small muted">Phông hiện tại: <b>${m.font.path}</b> — ${m.font.ok ? html`<span class="text-success">đã tìm thấy</span>` : html`<span class="text-danger">không tìm thấy (PDF sẽ in không dấu)</span>`}</div>`,
    fields: [
      { name: 'font_path', label: 'Đường dẫn phông Times New Roman (.ttf) trên máy chủ', full: true, placeholder: 'C:\\Windows\\Fonts\\times.ttf', help: 'Để trống = mặc định C:\\Windows\\Fonts\\times.ttf. Phông đậm, nghiêng tự lấy tệp cùng thư mục có hậu tố “bd”, “i”.' },
      { name: 'base_url', label: 'Địa chỉ truy cập hệ thống (dùng cho mã QR xác minh)', full: true, placeholder: 'VD: http://192.168.1.10:8080', help: 'Để trống = lấy theo địa chỉ người ký cuối đang dùng.' },
      { type: 'section', label: 'Thời hạn ký (SLA) theo giờ làm việc' },
      { name: 'sla_hours', label: 'Thời hạn mỗi lượt ký (giờ làm việc)', type: 'number', min: 1, max: 720, help: 'Mặc định 24 giờ làm việc (3 ngày làm việc) — cần HCTH xác nhận' },
      { name: 'sla_remind_hours', label: 'Nhắc trước hạn (giờ làm việc)', type: 'number', min: 0, max: 72 },
      { name: 'work_hours', label: 'Giờ làm việc', placeholder: '07:30-11:30,13:00-17:00', help: 'Theo Nội quy cơ quan; không tính Thứ Bảy, Chủ nhật, ngày lễ' },
      { name: 'place_name', label: 'Địa danh ghi trước ngày tháng năm', placeholder: 'Bình Quới', help: 'Dùng khi văn thư điền ngày ban hành vào PDF' },
      { type: 'section', label: 'Mẫu hiển thị chữ ký chung' },
      { name: 'ap_image', label: 'Ảnh chữ ký', type: 'checkbox', checkLabel: 'Hiển thị ảnh chữ ký' },
      { name: 'ap_label', label: 'Nhãn', type: 'checkbox', checkLabel: 'Ghi “Đã ký”, “Đã ký nháy”' },
      { name: 'ap_name', label: 'Họ tên', type: 'checkbox', checkLabel: 'Hiển thị họ tên' },
      { name: 'ap_title', label: 'Chức vụ', type: 'checkbox', checkLabel: 'Hiển thị chức vụ' },
      { name: 'ap_time', label: 'Thời gian', type: 'checkbox', checkLabel: 'Hiển thị thời gian ký' },
      { name: 'ap_format', label: 'Định dạng thời gian', type: 'select', options: Object.entries(m.dateFormats).map(([value, label]) => ({ value, label })) },
      { name: 'ap_color', label: 'Màu chữ', type: 'select', options: [{ value: 'blue', label: 'Xanh đậm' }, { value: 'black', label: 'Đen' }] },
      { name: 'ap_personal', label: 'Cá nhân', type: 'checkbox', checkLabel: 'Cho phép mỗi người tự chỉnh mẫu hiển thị của mình' },
    ],
    onSubmit: (v) => api.put('/esign/settings', {
      font_path: v.font_path, base_url: v.base_url, sla_hours: v.sla_hours, sla_remind_hours: v.sla_remind_hours, work_hours: v.work_hours, place_name: v.place_name,
      appearance: { show_image: v.ap_image, show_label: v.ap_label, show_name: v.ap_name, show_title: v.ap_title, show_time: v.ap_time, date_format: v.ap_format, color: v.ap_color, allow_personal: v.ap_personal },
    }),
  });
  if (r) { toast(r.font && r.font.ok ? 'Đã lưu thiết lập' : 'Đã lưu — chưa tìm thấy phông tại đường dẫn này', r.font && r.font.ok ? 'success' : 'warning'); await meta(true); if (onDone) onDone(); }
}

/** Ký hàng loạt: chọn mẫu chữ ký, nhập mật khẩu một lần. */
async function openBatchSign(items, onDone) {
  let sigs = [];
  try { sigs = await api.get('/esign/signatures'); } catch (e) { toastError(e); return; }
  const def = sigs.find((s) => s.kind === 'signature' && s.is_default) || sigs.find((s) => s.kind === 'signature') || sigs[0];
  const r = await formModal({
    title: `Ký hàng loạt ${items.length} hồ sơ`, size: 'lg', submitText: 'Ký tất cả',
    values: { signature_id: def ? def.id : '' },
    intro: html`<div class="small mb">Chữ ký được đóng tại các vị trí đã đặt sẵn của từng hồ sơ (ký nháy dùng mẫu ký nháy mặc định nếu chọn mẫu chữ ký chính).</div>
      <div class="esg-batch-list">${items.map((d) => html`<div class="small">${icon('file-text', 'sm')} ${d.code}: ${d.title}${d.my_role === 'initial' ? html` ${badge('Ký nháy', 'violet')}` : ''}</div>`)}</div>
      <div class="small mt esg-warn">${icon('alert', 'sm')} ${DISCLAIMER_SHORT}</div>`,
    fields: [
      { name: 'signature_id', label: 'Mẫu chữ ký', type: 'select', numeric: true, required: true, full: true, options: sigs.map((s) => ({ value: s.id, label: `${s.name} (${s.kind === 'initial' ? 'ký nháy' : 'chữ ký'})${s.is_default ? ', mặc định' : ''}` })), help: sigs.length ? '' : 'Bạn chưa có mẫu chữ ký — vào “Chữ ký của tôi” để tạo' },
      { name: 'password', label: 'Mật khẩu đăng nhập (xác thực một lần cho tất cả)', type: 'password', required: true, full: true, autocomplete: 'current-password' },
      { name: 'note', label: 'Ý kiến (không bắt buộc, ghi cho mọi hồ sơ)', type: 'text', full: true },
    ],
    onSubmit: (v) => api.post('/esign/batch-sign', { ids: items.map((d) => d.id), password: v.password, signature_id: v.signature_id, note: v.note || null }),
  });
  if (!r) return;
  const dlg = modal({
    title: `Kết quả ký hàng loạt: ${r.signed}/${r.total} hồ sơ`, size: 'lg',
    body: html`<div class="list">${r.results.map((x) => html`<div class="list-item"><div class="grow"><div>${x.code || `#${x.id}`}: ${x.title || ''}</div>${x.error ? html`<div class="small text-danger">${x.error}</div>` : html`<div class="small muted">Phiên bản ${x.version}${x.status === 'completed' ? ', hồ sơ đã hoàn thành' : ''}</div>`}</div>${x.ok ? badge('Đã ký', 'green') : badge('Chưa ký', 'red')}</div>`)}</div>`,
    footer: html`<button class="btn primary" data-close>Đóng</button>`, onClose: () => { if (onDone) onDone(); },
  });
  void dlg;
}

/** Văn thư điền số, ngày ban hành vào ô đặt trước (sau khi lãnh đạo ký). */
async function openNumberDialog(d, m) {
  const fromOut = d.source_type === 'doc_outgoing';
  let reservations = []; let docsMeta = null;
  if (!fromOut && m.hasDocs) {
    try { reservations = (await api.get('/docs/numbers', { scope: 'all', status: 'approved' })).filter((x) => !x.used_id); } catch (_) { reservations = []; }
    try { docsMeta = await api.get('/docs/meta'); } catch (_) { docsMeta = null; }
  }
  const types = docsMeta ? docsMeta.types.filter((t) => t.scope === 'all') : [];
  const r = await formModal({
    title: 'Điền số, ngày ban hành', size: 'lg', submitText: 'Điền vào tài liệu',
    values: { issued_date: todayStr(), mode: reservations.length ? 'res' : 'new', kind: 'out', dept_id: store.me.department_id, number_label: true, date_place: true },
    intro: html`<div class="small">${fromOut ? html`Hồ sơ trình ký từ <b>văn bản đi</b>: hệ thống cấp số theo dãy số văn bản đi (hoặc dùng số đã giữ của văn bản) rồi điền vào ô “Số” và ô “Ngày”.`
      : m.hasDocs ? 'Chọn số đã giữ (đã được duyệt cấp) hoặc cấp số mới theo sổ; hệ thống kiểm trùng và điền vào ô đã đặt.' : 'Nhập số, ký hiệu văn bản.'}
      Chữ điền màu đen, Times New Roman; ngày dưới 10 và tháng 1, 2 ghi thêm số 0 (Phụ lục I NĐ 30/2020/NĐ-CP).</div>`,
    fields: [
      !fromOut && m.hasDocs ? { name: 'mode', label: 'Nguồn số', type: 'radio', full: true, options: [{ value: 'res', label: 'Dùng số đã giữ' }, { value: 'new', label: 'Cấp số mới theo sổ' }] } : null,
      !fromOut && m.hasDocs ? { name: 'reservation_id', label: 'Số đã giữ', type: 'select', numeric: true, full: true, options: reservations.map((x) => ({ value: x.id, label: `${x.symbol} – ${x.summary}` })), placeholder: reservations.length ? '— Chọn —' : 'Chưa có số đã giữ' } : null,
      !fromOut && m.hasDocs ? { name: 'kind', label: 'Sổ', type: 'select', options: [{ value: 'out', label: 'Văn bản đi' }, { value: 'internal', label: 'Văn bản nội bộ' }] } : null,
      !fromOut && m.hasDocs ? { name: 'book_id', label: 'Sổ văn bản nội bộ', type: 'select', numeric: true, options: ((docsMeta && docsMeta.books) || []).map((b) => ({ value: b.id, label: b.name })) } : null,
      !fromOut && m.hasDocs ? { name: 'type_code', label: 'Loại văn bản', type: 'select', options: types.map((t) => ({ value: t.code, label: t.name })) } : null,
      !fromOut && m.hasDocs ? { name: 'dept_id', label: 'Đơn vị soạn thảo', type: 'department' } : null,
      !m.hasDocs ? { name: 'manual_number', label: 'Số, ký hiệu', required: true } : null,
      { name: 'issued_date', label: 'Ngày ban hành', type: 'date', required: true },
      { name: 'number_label', label: 'Ô số', type: 'checkbox', checkLabel: 'In kèm chữ “Số:” trước số, ký hiệu' },
      { name: 'date_place', label: 'Ô ngày', type: 'checkbox', checkLabel: 'In kèm địa danh trước ngày tháng năm' },
      { name: 'password', label: 'Mật khẩu đăng nhập (xác thực)', type: 'password', required: true, autocomplete: 'current-password' },
    ].filter(Boolean),
    onChange: (v, form) => {
      if (fromOut || !m.hasDocs) return;
      const res = v.mode === 'res';
      form.show('reservation_id', res);
      ['kind', 'type_code', 'dept_id'].forEach((n) => form.show(n, !res));
      form.show('book_id', !res && v.kind === 'internal');
    },
    onSubmit: (v) => {
      const body = { issued_date: v.issued_date, number_label: !!v.number_label, date_place: !!v.date_place, password: v.password };
      if (!fromOut && m.hasDocs) {
        if (v.mode === 'res') { if (!v.reservation_id) throw new Error('Chọn số đã giữ'); body.reservation_id = v.reservation_id; }
        else { if (!v.type_code || !v.dept_id) throw new Error('Chọn loại văn bản và đơn vị soạn thảo'); Object.assign(body, { kind: v.kind, type_code: v.type_code, dept_id: v.dept_id, book_id: v.book_id }); }
      }
      if (!m.hasDocs) body.manual_number = v.manual_number;
      return api.post(`/esign/${d.id}/number`, body);
    },
  });
  if (r) { toast(`Đã điền số ${r.symbol}${r.status === 'completed' ? ' — hồ sơ hoàn thành' : ''}`, 'success'); if (r.warning) toast(r.warning, 'warning', 8000); }
  return r;
}

// ------------------------------------------------------------------ Biên bản ký (bản in HTML)
async function recordPage(el, ctx) {
  liveReload = null;
  loadCss('/css/m-esign.css');
  const x = await api.get(`/esign/${ctx.params.id}/record`);
  ctx.setTitle(`Biên bản ký ${x.code}`);
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/esign">Ký điện tử</a> › <a href="#/esign/${ctx.params.id}">${x.code}</a>`, title: 'Biên bản ký điện tử',
    actions: html`<a class="btn" href="/api/esign/${ctx.params.id}/record.pdf">${icon('download', 'sm')} Tải PDF</a><button class="btn primary" data-act="print">${icon('printer', 'sm')} In biên bản</button>`,
  })}</div>
  <div class="card card-body esg-record">
    <div class="center">${String(x.orgParent || '').toUpperCase()}<br><b>${String(x.orgName || '').toUpperCase()}</b></div>
    <h2 class="center">BIÊN BẢN KÝ ĐIỆN TỬ NỘI BỘ</h2>
    <div class="center muted">Mã hồ sơ ${x.code}, trạng thái: ${x.status}</div>
    <div class="detail-grid mt">
      <div class="k">Tài liệu</div><div>${x.title}</div><div class="k">Người trình ký</div><div>${x.creator}</div>
      <div class="k">Thời điểm trình</div><div>${x.createdAt}</div><div class="k">Thời điểm hoàn thành</div><div>${x.completedAt || '—'}</div>
      <div class="k">Thứ tự ký</div><div>${x.signOrder}</div><div class="k">Nơi ký</div><div>${x.source}</div>
      <div class="k">Hình thức ký</div><div>${x.provider}</div><div class="k">Thời hạn mỗi lượt</div><div>${x.sla_hours} giờ làm việc</div>
      ${x.number_text ? html`<div class="k">Số, ngày ban hành</div><div>${x.number_text}, ${fmtDate(x.number_date)}</div>` : ''}
      ${x.replaces ? html`<div class="k">Thay thế cho hồ sơ</div><div>${x.replaces}</div>` : ''}${x.replacedBy ? html`<div class="k">Được thay thế bởi</div><div>${x.replacedBy}</div>` : ''}
      <div class="k">Đường dẫn xác minh</div><div class="small esg-break">${x.verifyUrl}</div>
    </div>
    <h3>1. Các bước ký, xác nhận</h3>
    <div class="table-wrap"><table class="table"><thead><tr><th>STT</th><th>Người thực hiện</th><th>Vai trò</th><th>Đến lượt lúc</th><th>Thực hiện lúc</th><th>Thời gian xử lý</th><th>Địa chỉ IP</th><th>Kết quả</th></tr></thead>
      <tbody>${x.steps.map((s, i) => html`<tr><td>${i + 1}</td><td>${s.name}${s.title ? html`<div class="small muted">${s.title}</div>` : ''}</td><td>${s.role}</td><td class="small">${s.activated || '—'}</td><td class="small">${s.acted || '—'}</td>
        <td class="small">${s.duration || '—'}${s.late ? html` ${badge('Quá hạn', 'red')}` : ''}</td><td class="small">${s.ip || '—'}</td><td class="small">${s.result}${s.note ? html`<div class="muted">${s.note}</div>` : ''}</td></tr>`)}</tbody></table></div>
    <h3>2. Mã băm SHA-256 các phiên bản</h3>
    ${x.versions.map((v) => html`<div class="small mb">${v.label}<div class="esg-break muted"><code>${v.sha256}</code></div></div>`)}
    <h3>3. Nhật ký thao tác</h3>
    <div class="table-wrap"><table class="table"><thead><tr><th>Thời điểm</th><th>Người thực hiện</th><th>Nội dung</th><th>Địa chỉ IP</th></tr></thead>
      <tbody>${x.events.map((e) => html`<tr><td class="small nowrap">${e.time}</td><td class="small">${e.user || 'Hệ thống'}</td><td class="small">${e.text}</td><td class="small">${e.ip || '—'}</td></tr>`)}</tbody></table></div>
    <div class="small muted mt">${x.disclaimer}</div>
    <div class="small muted mt">Biên bản lập tự động lúc ${x.generatedAt}, theo yêu cầu của ${x.generatedBy}.</div>
  </div>`);
  on(el, 'click', '[data-act=print]', () => window.print());
}

// ------------------------------------------------------------------ Báo cáo ký
async function reportPage(el, ctx) {
  ctx.setTitle('Báo cáo ký điện tử');
  liveReload = null;
  const m = await meta();
  const q = ctx.query;
  const y = new Date().getFullYear();
  const from = q.from || `${y}-01-01`; const to = q.to || todayStr();
  let r;
  try { r = await api.get('/esign/report', { from, to }); } catch (e) {
    el.innerHTML = String(html`${pageHead({ title: 'Báo cáo ký điện tử' })}${moduleTabs('report', m)}<div class="card">${empty(e.message, 'lock')}</div>`); return;
  }
  el.innerHTML = String(html`${pageHead({ title: 'Báo cáo ký điện tử', sub: `Thời hạn mỗi lượt ký: ${r.sla_hours} giờ làm việc (${r.work_hours})`,
    actions: html`${m.perms.settings ? html`<button class="btn" data-act="sla">${icon('refresh', 'sm')} Kiểm tra thời hạn ngay</button>` : ''}<button class="btn" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button>` })}
    ${moduleTabs('report', m)}
    <div class="filters"><label>Từ ngày <input type="date" value="${from}" data-f="from"></label><label>Đến ngày <input type="date" value="${to}" data-f="to"></label></div>
    <div class="grid c4 mb">
      <div class="card stat"><div class="ic">${icon('file-text')}</div><div><div class="val">${r.docs_total}</div><div class="lbl">Hồ sơ trình ký trong kỳ (hoàn thành ${r.docs.completed}, từ chối ${r.docs.rejected}, vô hiệu ${r.docs.voided})</div></div></div>
      <div class="card stat tone-green"><div class="ic">${icon('clock')}</div><div><div class="val">${fmtHours(r.avg_action_hours)}</div><div class="lbl">Thời gian ký trung bình mỗi lượt (giờ làm việc)</div></div></div>
      <div class="card stat tone-cyan"><div class="ic">${icon('check')}</div><div><div class="val">${fmtHours(r.avg_doc_hours)}</div><div class="lbl">Thời gian hoàn thành trung bình một hồ sơ</div></div></div>
      <div class="card stat tone-red"><div class="ic">${icon('alert')}</div><div><div class="val">${r.pending_overdue}</div><div class="lbl">Lượt đang chờ đã quá hạn (trên ${r.pending} lượt chờ)</div></div></div>
    </div>
    <div class="card mb"><div class="card-head"><h3>Theo người ký</h3></div>
      ${r.people.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Họ và tên</th><th>Phòng</th><th class="num">Đã xử lý</th><th class="num">Ký</th><th class="num">Ký nháy</th><th class="num">Xác nhận</th><th class="num">Cấp số</th><th class="num">Từ chối</th><th class="num">Trung bình</th><th class="num">Xử lý quá hạn</th><th class="num">Đang chờ</th><th class="num">Chờ quá hạn</th></tr></thead>
        <tbody>${r.people.map((p) => html`<tr><td>${p.name}</td><td class="small">${p.dept}</td><td class="num bold">${p.total}</td><td class="num">${p.signed}</td><td class="num">${p.initial}</td><td class="num">${p.approved}</td><td class="num">${p.numbered}</td><td class="num">${p.rejected}</td>
          <td class="num">${fmtHours(p.avg_hours)}</td><td class="num ${p.late ? 'text-danger' : ''}">${p.late}</td><td class="num">${p.pending}</td><td class="num ${p.pending_overdue ? 'text-danger bold' : ''}">${p.pending_overdue}</td></tr>`)}</tbody></table></div>`
      : html`<div class="card-body">${empty('Chưa có lượt ký trong kỳ', 'users')}</div>`}</div>
    <div class="card"><div class="card-head">${icon('alert', 'sm')}<h3>Lượt ký đang quá hạn</h3></div>
      ${r.overdue.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Hồ sơ</th><th>Người đang chờ</th><th>Vai trò</th><th>Đến lượt lúc</th><th>Hạn lượt</th><th class="num">Quá (giờ làm việc)</th></tr></thead>
        <tbody>${r.overdue.map((o) => html`<tr class="clickable" data-id="${o.doc_id}"><td><b>${o.code}</b><div class="small muted">${o.title}</div></td><td>${o.name}</td><td>${roleBadge(o.role)}</td><td class="small">${fmtDateTime(o.activated_at)}</td><td class="small text-danger">${fmtDateTime(o.sla_due_at)}</td><td class="num text-danger bold">${String(o.late_hours).replace('.', ',')}</td></tr>`)}</tbody></table></div>`
      : html`<div class="card-body">${empty('Không có lượt ký quá hạn', 'check')}</div>`}</div>`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-id]', (e, t) => ctx.navigate(`/esign/${t.dataset.id}`));
  on(el, 'click', '[data-act=xlsx]', () => download(`/api/esign/report${qs({ from, to, format: 'xlsx' })}`));
  on(el, 'click', '[data-act=sla]', async () => {
    try { const x = await api.post('/esign/sla/run'); toast(`Đã nhắc ${x.reminded} lượt sắp hết hạn, báo ${x.overdue} lượt quá hạn`, 'success'); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); }
  });
}

// ------------------------------------------------------------------ Mẫu hiển thị chữ ký cá nhân
async function mountAppearance(host, sigs) {
  let a;
  try { a = await api.get('/esign/appearance'); } catch (e) { host.innerHTML = String(html`<div class="card-body text-danger">${e.message}</div>`); return; }
  const def = sigs.find((s) => s.kind === 'signature' && s.is_default) || sigs.find((s) => s.kind === 'signature');
  const e = a.effective;
  const canEdit = a.global.allow_personal;
  host.innerHTML = String(html`<div class="card-head"><h3>Mẫu hiển thị chữ ký</h3>${a.mine ? html`<div class="actions">${badge('Mẫu cá nhân', 'violet')}</div>` : html`<div class="actions">${badge('Mẫu chung', 'gray')}</div>`}</div>
    <div class="card-body"><div class="esg-ap">
      <div class="esg-ap-form">
        ${canEdit ? '' : html`<div class="small muted mb">Quản trị hệ thống đang áp dụng một mẫu chung cho mọi người.</div>`}
        ${[['show_image', 'Ảnh chữ ký'], ['show_label', 'Nhãn “Đã ký”'], ['show_name', 'Họ tên'], ['show_title', 'Chức vụ'], ['show_time', 'Thời gian ký']].map(([k, l]) => html`<label class="check"><input type="checkbox" data-ap="${k}" ${e[k] ? raw('checked') : ''} ${canEdit ? '' : raw('disabled')}> ${l}</label>`)}
        <div class="field mt"><label class="lbl">Định dạng thời gian</label><select data-ap="date_format" ${canEdit ? '' : raw('disabled')}>${Object.entries(a.formats).map(([k, l]) => html`<option value="${k}" ${k === e.date_format ? raw('selected') : ''}>${l}</option>`)}</select></div>
        <div class="field"><label class="lbl">Màu chữ</label><select data-ap="color" ${canEdit ? '' : raw('disabled')}><option value="blue" ${e.color === 'blue' ? raw('selected') : ''}>Xanh đậm</option><option value="black" ${e.color === 'black' ? raw('selected') : ''}>Đen</option></select></div>
        ${canEdit ? html`<div class="row mt"><button class="btn sm primary" data-ap-save>Lưu mẫu của tôi</button>${a.mine ? html`<button class="btn sm ghost" data-ap-reset>Dùng mẫu chung</button>` : ''}</div>` : ''}
      </div>
      <div><div class="small muted mb">Xem trước</div><div class="esg-ap-preview ${e.color === 'black' ? 'black' : ''}" data-ap-prev>
        ${e.show_image && def ? html`<img src="/api/files/${def.file_id}?inline=1" alt="">` : ''}<div class="esg-ap-text">${a.sample}</div></div></div>
    </div></div>`);
  host._sigs = sigs;
  if (host.dataset.bound) return;
  host.dataset.bound = '1';
  const vals = () => Object.fromEntries($$('[data-ap]', host).map((i) => [i.dataset.ap, i.type === 'checkbox' ? i.checked : i.value]));
  host.addEventListener('change', () => {
    const v = vals(); const prev = $('[data-ap-prev]', host);
    if (!prev) return;
    const d0 = (host._sigs || []).find((x) => x.kind === 'signature' && x.is_default) || (host._sigs || []).find((x) => x.kind === 'signature');
    prev.classList.toggle('black', v.color === 'black');
    prev.innerHTML = String(html`${v.show_image && d0 ? html`<img src="/api/files/${d0.file_id}?inline=1" alt="">` : ''}<div class="esg-ap-text">${apText(v)}</div>`);
  });
  on(host, 'click', '[data-ap-save]', async () => {
    const v = vals();
    if (!v.show_image && !v.show_name) { toast('Cần hiển thị ít nhất ảnh chữ ký hoặc họ tên', 'warning'); return; }
    try { await api.put('/esign/appearance/me', v); toast('Đã lưu mẫu hiển thị chữ ký', 'success'); mountAppearance(host, host._sigs); } catch (err) { toastError(err); }
  });
  on(host, 'click', '[data-ap-reset]', async () => {
    try { await api.del('/esign/appearance/me'); toast('Đã dùng lại mẫu chung', 'success'); mountAppearance(host, host._sigs); } catch (err) { toastError(err); }
  });
}
/** Dòng chữ xem trước (cùng quy tắc với máy chủ). */
function apText(v) {
  const d = new Date(); const p2 = (n) => String(n).padStart(2, '0');
  const [Y, M, D, h, mi, s] = [d.getFullYear(), p2(d.getMonth() + 1), p2(d.getDate()), p2(d.getHours()), p2(d.getMinutes()), p2(d.getSeconds())];
  const t = { 'dd/MM/yyyy HH:mm': `${D}/${M}/${Y} ${h}:${mi}`, 'HH:mm:ss dd/MM/yyyy': `${h}:${mi}:${s} ${D}/${M}/${Y}`, 'dd/MM/yyyy': `${D}/${M}/${Y}`, long: `lúc ${h}:${mi} ngày ${D} tháng ${M} năm ${Y}` }[v.date_format] || `${h}:${mi} ${D}/${M}/${Y}`;
  const parts = [v.show_name ? store.me.full_name : null, v.show_title && store.me.title ? store.me.title : null, v.show_time ? t : null].filter(Boolean);
  if (!parts.length) return v.show_label ? 'Đã ký' : '';
  return `${v.show_label ? 'Đã ký: ' : ''}${parts.join(' – ')}`;
}

export default {
  routes: [
    { path: '/esign', render: listPage },
    { path: '/esign/signatures', render: signaturesPage },
    { path: '/esign/verify', render: verifyPage },
    { path: '/esign/report', render: reportPage },
    { path: '/esign/:id/record', render: recordPage },
    { path: '/esign/:id', render: detailPage },

  ],
};
