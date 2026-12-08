// Giao diện module HỘI NHẬP – NGHỈ VIỆC: danh sách quy trình, khởi tạo cho nhân sự (xem trước người phụ trách, hạn),
// chi tiết quy trình (tiến độ, đầu mục gắn công việc, giao lại, bỏ qua), mẫu quy trình và đầu mục mẫu.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, userCell, badge, statusBadge, fmtDate, pageHead, tabs, empty, formModal, confirmDialog,
  promptDialog, toast, toastError, progressBar, textToHtml, download, qs, todayStr,
} from '../core/ui.js';
import { mountAttachments, mountComments, historyTimeline } from '../core/components.js';

const PROC_STATUS = { active: ['Đang thực hiện', 'blue'], done: ['Hoàn thành', 'green'], cancelled: ['Đã hủy', 'gray'] };
const ITEM_STATUS = { open: ['Đang thực hiện', 'blue'], done: ['Hoàn thành', 'green'], skipped: ['Bỏ qua', 'gray'] };
const TASK_STATUS = { todo: ['Chưa thực hiện', 'gray'], doing: ['Đang thực hiện', 'blue'], review: ['Chờ duyệt kết quả', 'violet'], done: ['Hoàn thành', 'green'], cancelled: ['Đã hủy', 'gray'] };
const KIND_COLOR = { onboard: 'cyan', offboard: 'orange' };

let metaCache = null;
async function meta() { if (!metaCache) metaCache = await api.get('/onboarding/meta'); return metaCache; }
const kindBadge = (m, k) => badge(m.kinds[k] || k, KIND_COLOR[k] || 'gray');
function ownerText(m, it) {
  if (it.owner_type === 'role') return `Vai trò: ${it.owner_role_name || (m.roles.find((r) => r.code === it.owner_role) || {}).name || it.owner_role}`;
  if (it.owner_type === 'user') return it.owner_user_name || (store.user(it.owner_user_id) || {}).full_name || 'Người cụ thể';
  return m.owner_types[it.owner_type] || it.owner_type;
}
const dueText = (n) => (Number(n) > 0 ? `${n} ngày làm việc sau ngày bắt đầu` : 'Ngày bắt đầu');

function shell(m, active, extraActions = '') {
  return html`${pageHead({
    title: 'Hội nhập – nghỉ việc', sub: 'Quy trình tiếp nhận nhân sự mới và thủ tục nghỉ việc, chuyển công tác',
    actions: html`${extraActions}${m.perms.manage ? html`<button class="btn primary" data-act="start">${icon('plus', 'sm')} Khởi tạo quy trình</button>` : ''}`,
  })}
  ${m.perms.manage ? tabs([
    { key: 'processes', label: 'Quy trình', href: '#/onboarding', icon: 'clipboard' },
    { key: 'templates', label: 'Mẫu quy trình', href: '#/onboarding/templates', icon: 'layers' },
  ], active) : ''}`;
}

// =====================================================================================================
// KHỞI TẠO QUY TRÌNH
// =====================================================================================================
async function openStartForm(m, values = {}) {
  const templates = await api.get('/onboarding/templates');
  if (!templates.length) { toast('Chưa có mẫu quy trình đang áp dụng', 'warning'); return null; }
  const userOpts = store.users.filter((u) => u.status !== 'disabled' && u.username !== 'admin');
  let lastSig = ''; let preview = null;
  const ownerSelect = (it) => html`<select data-owner="${it.template_item_id}" data-default="${it.owner_id || ''}" style="min-width:180px">
    <option value="">Chưa xác định</option>${userOpts.map((u) => html`<option value="${u.id}" ${u.id === it.owner_id ? raw('selected') : ''}>${u.full_name}</option>`)}</select>`;
  async function renderPreview(vals, form) {
    const box = $('[data-preview]', form.container);
    if (!box) return;
    const sig = `${vals.template_id}|${vals.employee_id}|${vals.start_date}`;
    if (sig === lastSig) return;
    lastSig = sig;
    if (!vals.template_id || !vals.employee_id || !vals.start_date) { box.innerHTML = String(html`<div class="small muted">Chọn mẫu, nhân sự và ngày bắt đầu để xem trước các đầu mục.</div>`); preview = null; return; }
    box.innerHTML = String(html`<div class="small muted">Đang tính người phụ trách và hạn…</div>`);
    try {
      preview = await api.get(`/onboarding/templates/${vals.template_id}/preview`, { employee_id: vals.employee_id, start_date: vals.start_date });
      if (sig !== lastSig) return;
      const missing = preview.items.filter((i) => !i.owner_id).length;
      box.innerHTML = String(html`<div class="bold mb">${preview.items.length} đầu mục sẽ giao thành công việc${missing ? html`, <span class="text-danger">${missing} đầu mục chưa xác định người phụ trách</span>` : ''}</div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Đầu mục</th><th>Người phụ trách</th><th>Hạn</th></tr></thead><tbody>
        ${preview.items.map((it) => html`<tr><td><div>${it.title}</div><div class="small muted">${it.basis}</div></td><td>${ownerSelect(it)}</td><td class="nowrap">${fmtDate(it.due_date)}</td></tr>`)}
        </tbody></table></div>
        <div class="small muted mt">Có thể đổi người phụ trách từng đầu mục trước khi khởi tạo. Hạn tính theo ngày làm việc (trừ thứ Bảy, Chủ nhật, ngày lễ).</div>`);
    } catch (e) { box.innerHTML = String(html`<div class="text-danger small">${e.message}</div>`); preview = null; }
  }
  return formModal({
    title: 'Khởi tạo quy trình hội nhập, nghỉ việc', size: 'xl', submitText: 'Khởi tạo, giao việc',
    values: { start_date: todayStr(), ...values },
    fields: [
      { name: 'template_id', label: 'Mẫu quy trình', type: 'select', required: true, numeric: true, options: templates.map((t) => ({ value: t.id, label: `${m.kinds[t.kind]}: ${t.name} (${t.item_count} đầu mục)` })) },
      { name: 'employee_id', label: 'Nhân sự', type: 'user', required: true },
      { name: 'start_date', label: 'Ngày bắt đầu', type: 'date', required: true, help: 'Hội nhập: ngày nhận việc. Nghỉ việc: ngày nhận đơn hoặc ngày có quyết định.' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      { name: 'preview', type: 'html', html: html`<div data-preview></div>` },
    ],
    onChange: (vals, form) => renderPreview(vals, form),
    onSubmit: async (vals, form) => {
      if (!preview) throw new Error('Chưa xem trước được đầu mục. Kiểm tra mẫu, nhân sự và ngày bắt đầu.');
      const owners = {};
      $$('[data-owner]', form.container).forEach((s) => { if (s.value && s.value !== s.dataset.default) owners[s.dataset.owner] = Number(s.value); });
      const r = await api.post('/onboarding/processes', { template_id: vals.template_id, employee_id: vals.employee_id, start_date: vals.start_date, note: vals.note || null, owners });
      toast(`Đã khởi tạo: ${r.items} đầu mục, giao ${r.tasks} công việc`, 'success');
      return r;
    },
  });
}

// =====================================================================================================
// DANH SÁCH QUY TRÌNH
// =====================================================================================================
async function listPage(el, ctx) {
  ctx.setTitle('Hội nhập – nghỉ việc');
  const m = await meta();
  const q = ctx.query;
  const counts = await api.get('/onboarding/counts');
  const isLeader = store.me.managedDeptIds.length > 0 || (store.me.directReportIds || []).length > 0;
  const scopes = [
    m.perms.manage || isLeader ? { key: 'all', label: m.perms.manage ? 'Tất cả' : 'Tôi được xem', count: counts.all } : null,
    { key: 'mine', label: 'Đầu mục tôi phụ trách', count: counts.mine },
    { key: 'me', label: 'Của tôi', count: counts.me },
    isLeader ? { key: 'team', label: 'Nhân sự tôi quản lý', count: counts.team } : null,
  ].filter(Boolean);
  const scope = scopes.some((s) => s.key === q.scope) ? q.scope : scopes[0].key;
  const status = q.status || (scope === 'all' ? 'active' : 'any');
  const filter = { scope: scope === 'all' ? '' : scope, kind: q.kind, status, q: q.q };
  const rows = await api.get('/onboarding/processes', filter);
  const link = (patch) => `#/onboarding${qs({ ...q, ...patch })}`;
  const opt = (v, l, cur) => html`<option value="${v}" ${String(cur ?? '') === String(v) ? raw('selected') : ''}>${l}</option>`;
  el.innerHTML = String(html`${shell(m, 'processes', html`<button class="btn" data-act="csv">${icon('download', 'sm')} Xuất CSV</button>`)}
    ${tabs(scopes.map((s) => ({ ...s, href: link({ scope: s.key, status: '' }) })), scope)}
    <div class="filters">
      <input type="search" placeholder="Tìm theo tên nhân sự, mẫu…" value="${q.q || ''}" data-f="q">
      <select data-f="kind">${opt('', 'Hội nhập và nghỉ việc', q.kind)}${Object.entries(m.kinds).map(([k, l]) => opt(k, l, q.kind))}</select>
      <select data-f="status">${opt('any', 'Mọi trạng thái', filter.status)}${Object.entries(PROC_STATUS).map(([k, [l]]) => opt(k, l, filter.status))}</select>
      <span class="ml-auto small muted">${rows.length} quy trình</span>
    </div>
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Nhân sự</th><th>Loại</th><th>Mẫu quy trình</th><th>Bắt đầu</th><th>Hạn dự kiến</th><th style="min-width:160px">Tiến độ</th><th>Trạng thái</th></tr></thead>
      <tbody>${rows.map((p) => html`<tr class="clickable" data-pid="${p.id}">
        <td>${userCell(p.employee_id, p.department_name)}</td><td>${kindBadge(m, p.kind)}</td>
        <td class="small">${p.template_name || ''}</td><td class="nowrap">${fmtDate(p.start_date)}</td><td class="nowrap">${fmtDate(p.end_date)}</td>
        <td>${progressBar(p.pct, p.status === 'done' ? 'green' : (p.item_overdue ? 'red' : ''))}<div class="small muted">${p.pct}%, ${p.item_done}/${p.item_total - p.item_skipped} đầu mục${p.item_overdue && p.status === 'active' ? html`, <span class="text-danger">${p.item_overdue} quá hạn</span>` : ''}</div></td>
        <td>${statusBadge(PROC_STATUS, p.status)}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty(scope === 'mine' ? 'Bạn không có đầu mục hội nhập, nghỉ việc nào đang phụ trách' : 'Chưa có quy trình nào', 'clipboard')}</div>`}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-pid]', (e, t) => ctx.navigate(`/onboarding/${t.dataset.pid}`));
  on(el, 'click', '[data-act=csv]', () => download(`/api/onboarding/processes${qs({ ...filter, format: 'csv' })}`));
  const start = async () => { const r = await openStartForm(m); if (r && r.id) ctx.navigate(`/onboarding/${r.id}`); };
  on(el, 'click', '[data-act=start]', start);
  if (q.new === '1' && m.perms.manage) { history.replaceState(null, '', link({ new: '' })); start(); }
}

// =====================================================================================================
// CHI TIẾT QUY TRÌNH
// =====================================================================================================
async function detailPage(el, ctx) {
  const m = await meta();
  const p = await api.get(`/onboarding/processes/${ctx.params.id}`);
  const emp = p.employee || {};
  ctx.setTitle(`${m.kinds[p.kind]}: ${emp.full_name || ''}`);
  const pr = p.progress;
  const reload = () => ctx.navigate(`/onboarding/${p.id}`);
  const taskCell = (it) => {
    if (it.task_id && !it.task_deleted_at) return html`<a href="#/tasks/${it.task_id}">Công việc #${it.task_id}</a><div>${statusBadge(TASK_STATUS, it.task_status)}</div>`;
    if (it.task_id && it.task_deleted_at) return html`<span class="small text-danger">Công việc đã bị xóa</span>`;
    return html`<span class="small muted">Chưa giao</span>`;
  };
  const actionsOf = (it) => {
    const c = it.can;
    return html`${c.done ? html`<button class="btn xs success" data-done="${it.id}">${icon('check', 'sm')} Hoàn thành</button>` : ''}
      ${c.assign ? html`<button class="btn xs" data-assign="${it.id}">${icon('user', 'sm')} Giao</button>` : ''}
      ${c.skip ? html`<button class="btn xs ghost" data-skip="${it.id}">Bỏ qua</button>` : ''}
      ${c.reopen ? html`<button class="btn xs ghost" data-reopen="${it.id}">${icon('undo', 'sm')} Mở lại</button>` : ''}
      ${c.note ? html`<button class="btn xs ghost" data-note="${it.id}" title="Ghi chú">${icon('edit', 'sm')}</button>` : ''}`;
  };
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/onboarding">Hội nhập – nghỉ việc</a>`,
    title: `${m.kinds[p.kind]}: ${emp.full_name || ''}`,
    sub: html`${p.template_name || ''}, bắt đầu ${fmtDate(p.start_date)}, khởi tạo bởi ${p.created_by_name || ''}`,
    actions: html`${p.can.manage && p.status === 'active' ? html`<button class="btn" data-act="additem">${icon('plus', 'sm')} Thêm đầu mục</button>` : ''}
      ${p.can.manage ? html`<button class="btn" data-act="note">${icon('edit', 'sm')} Ghi chú</button>` : ''}
      ${p.can.cancel ? html`<button class="btn danger" data-act="cancel">${icon('x', 'sm')} Hủy quy trình</button>` : ''}`,
  })}
  ${p.status === 'cancelled' ? html`<div class="card card-body mb" style="border-left:4px solid var(--muted)">Quy trình đã hủy ngày ${fmtDate(p.cancelled_at)}: ${p.cancel_reason || ''}. Công việc đã giao không tự hủy; người giao hủy trong module Công việc nếu cần.</div>` : ''}
  ${!p.has_tasks ? html`<div class="card card-body mb small" style="border-left:4px solid var(--warning)">Module Công việc chưa cài đặt: đầu mục được theo dõi trực tiếp tại đây, không tự giao công việc.</div>` : ''}
  <div class="grid side mb">
    <div class="card card-body">
      <div class="row wrap mb">${kindBadge(m, p.kind)} ${statusBadge(PROC_STATUS, p.status)} ${pr.overdue && p.status === 'active' ? badge(`${pr.overdue} đầu mục quá hạn`, 'red') : ''}</div>
      <div class="row mb" style="gap:12px"><div style="flex:1">${progressBar(pr.pct, p.status === 'done' ? 'green' : (pr.overdue ? 'red' : ''))}</div><b style="font-family:var(--font-head)">${pr.pct}%</b></div>
      <div class="small muted">Hoàn thành ${pr.done}/${pr.total - pr.skipped} đầu mục${pr.skipped ? `, bỏ qua ${pr.skipped}` : ''}${pr.open ? `, còn ${pr.open} đang thực hiện` : ''}. Đầu mục có công việc liên kết tự hoàn thành khi công việc được báo cáo kết quả, duyệt hoàn thành.</div>
      ${p.note ? html`<div class="mt"><div class="small muted bold">Ghi chú</div><div class="pre">${textToHtml(p.note)}</div></div>` : ''}
    </div>
    <div class="card card-body"><div class="detail-grid" style="grid-template-columns:120px 1fr">
      <div class="k">Nhân sự</div><div>${userCell(p.employee_id)}</div>
      <div class="k">Phòng</div><div>${p.department_name || emp.department_name || ''}</div>
      <div class="k">Chức danh</div><div>${emp.title || emp.position_name || ''}</div>
      <div class="k">Quản lý trực tiếp</div><div>${p.manager_id ? userCell(p.manager_id) : html`<span class="muted">Chưa khai báo</span>`}</div>
      <div class="k">Bắt đầu</div><div>${fmtDate(p.start_date)}</div>
      <div class="k">Hạn dự kiến</div><div>${fmtDate(p.end_date)}</div>
      ${p.completed_at ? html`<div class="k">Hoàn thành</div><div>${fmtDate(p.completed_at)}</div>` : ''}
      ${store.hasModule('hrm') ? html`<div class="k">Hồ sơ</div><div><a href="#/hrm/${p.employee_id}">Hồ sơ nhân sự</a></div>` : ''}
    </div></div>
  </div>
    <div class="card mb"><div class="card-head">${icon('check-square', 'sm')}<h3>Đầu mục (${p.items.length})</h3></div>
      <div class="card-body tight"><div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>#</th><th style="min-width:280px">Đầu mục</th><th>Người phụ trách</th><th>Hạn</th><th>Công việc</th><th>Trạng thái</th><th></th></tr></thead>
      <tbody>${p.items.map((it, i) => html`<tr>
        <td class="muted">${i + 1}</td>
        <td><div class="${it.status === 'skipped' ? 'muted' : ''}" style="${it.status === 'done' ? 'text-decoration:line-through;color:var(--muted)' : ''}">${it.title}</div>
          ${it.description ? html`<div class="small muted">${it.description}</div>` : ''}${it.note ? html`<div class="small" style="color:var(--warning)">${it.note}</div>` : ''}</td>
        <td>${it.owner_id ? userCell(it.owner_id) : html`<span class="text-danger small">Chưa xác định</span>`}</td>
        <td class="nowrap ${it.overdue ? 'text-danger bold' : ''}">${fmtDate(it.due_date)}${it.overdue ? html`<div class="small">Quá hạn</div>` : ''}</td>
        <td class="small">${taskCell(it)}</td>
        <td>${statusBadge(ITEM_STATUS, it.status)}${it.done_at && it.status === 'done' ? html`<div class="small muted">${fmtDate(it.done_at)}</div>` : ''}</td>
        <td class="nowrap">${actionsOf(it)}</td></tr>`)}</tbody></table></div></div></div>
  <div class="grid side"><div class="stack">
    <div class="card card-body" data-comments></div>
  </div><div class="stack">
    <div class="card card-body" data-files></div>
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử</h3></div><div class="card-body">${historyTimeline(p.history)}</div></div>
  </div></div>`);
  mountComments($('[data-comments]', el), { entity: 'ob_process', entityId: p.id });
  mountAttachments($('[data-files]', el), { entity: 'ob_process', entityId: p.id, canUpload: p.can.attach, title: 'Hồ sơ, biên bản kèm theo' });
  const act = async (fn, msg) => { try { await fn(); if (msg) toast(msg, 'success'); reload(); } catch (e) { toastError(e); } };
  const item = (id) => p.items.find((x) => x.id === Number(id));
  on(el, 'click', '[data-done]', async (e, t) => {
    const note = await promptDialog({ title: 'Xác nhận hoàn thành đầu mục', label: 'Kết quả, ghi chú (không bắt buộc)', multiline: true, okText: 'Hoàn thành' });
    if (note !== null) act(() => api.post(`/onboarding/items/${t.dataset.done}/done`, { note }), 'Đã hoàn thành đầu mục');
  });
  on(el, 'click', '[data-skip]', async (e, t) => {
    const reason = await promptDialog({ title: 'Bỏ qua đầu mục', label: 'Lý do (VD: không áp dụng với nhân sự này)', required: true, multiline: true, okText: 'Bỏ qua' });
    if (reason !== null) act(() => api.post(`/onboarding/items/${t.dataset.skip}/skip`, { reason }), 'Đã bỏ qua đầu mục');
  });
  on(el, 'click', '[data-reopen]', async (e, t) => {
    if (await confirmDialog(`Mở lại đầu mục “${item(t.dataset.reopen).title}”? Sau khi mở lại, dùng “Giao” để giao công việc mới nếu cần.`)) act(() => api.post(`/onboarding/items/${t.dataset.reopen}/reopen`, {}), 'Đã mở lại');
  });
  on(el, 'click', '[data-assign]', async (e, t) => {
    const it = item(t.dataset.assign);
    const done = await formModal({
      title: 'Giao đầu mục', size: 'sm', submitText: 'Giao việc', values: { owner_id: it.owner_id, due_date: it.due_date },
      intro: html`<div class="small">${it.title}</div>`,
      fields: [{ name: 'owner_id', label: 'Người phụ trách', type: 'user', required: true, full: true }, { name: 'due_date', label: 'Hạn', type: 'date', required: true, full: true }],
      onSubmit: async (v) => { await api.put(`/onboarding/items/${it.id}`, v); toast('Đã giao việc', 'success'); },
    });
    if (done) reload();
  });
  on(el, 'click', '[data-note]', async (e, t) => {
    const it = item(t.dataset.note);
    const note = await promptDialog({ title: 'Ghi chú đầu mục', label: it.title, value: it.note || '', multiline: true });
    if (note !== null) act(() => api.put(`/onboarding/items/${it.id}`, { note }), 'Đã lưu ghi chú');
  });
  on(el, 'click', '[data-act=additem]', async () => {
    const r = await formModal({
      title: 'Thêm đầu mục phát sinh', submitText: 'Thêm, giao việc', values: { due_date: todayStr() },
      fields: [
        { name: 'title', label: 'Nội dung đầu mục', required: true, full: true }, { name: 'description', label: 'Hướng dẫn', type: 'textarea', rows: 2 },
        { name: 'owner_id', label: 'Người phụ trách', type: 'user' }, { name: 'due_date', label: 'Hạn', type: 'date', required: true },
        { name: 'require_approval', label: 'Duyệt kết quả', type: 'checkbox', checkLabel: 'Người khởi tạo duyệt kết quả công việc' },
      ],
      onSubmit: async (v) => { await api.post(`/onboarding/processes/${p.id}/items`, { ...v, require_approval: v.require_approval ? 1 : 0 }); toast('Đã thêm đầu mục', 'success'); },
    });
    if (r) reload();
  });
  on(el, 'click', '[data-act=note]', async () => {
    const note = await promptDialog({ title: 'Ghi chú quy trình', label: 'Ghi chú', value: p.note || '', multiline: true });
    if (note !== null) act(() => api.put(`/onboarding/processes/${p.id}`, { note }), 'Đã lưu');
  });
  on(el, 'click', '[data-act=cancel]', async () => {
    const reason = await promptDialog({ title: 'Hủy quy trình', label: 'Lý do hủy (VD: nhân sự không nhận việc, rút đơn)', required: true, multiline: true, okText: 'Hủy quy trình' });
    if (reason === null) return;
    try {
      const r = await api.post(`/onboarding/processes/${p.id}/cancel`, { reason });
      toast(r.open_tasks ? `Đã hủy quy trình. Còn ${r.open_tasks} công việc chưa hủy được, kiểm tra trong phân hệ Công việc.` : `Đã hủy quy trình${r.cancelled_tasks ? ` và ${r.cancelled_tasks} công việc kèm theo` : ''}`, 'success', 7000);
      reload();
    } catch (e) { toastError(e); }
  });
}

// =====================================================================================================
// MẪU QUY TRÌNH
// =====================================================================================================
async function templateForm(m, t = null) {
  return formModal({
    title: t ? 'Sửa mẫu quy trình' : 'Thêm mẫu quy trình', values: t ? { ...t, active: !!t.active } : { kind: 'onboard', active: true },
    fields: [
      { name: 'kind', label: 'Loại quy trình', type: 'select', required: true, options: Object.entries(m.kinds).map(([value, label]) => ({ value, label })) },
      { name: 'name', label: 'Tên mẫu', required: true, full: true },
      { name: 'description', label: 'Phạm vi áp dụng, hướng dẫn', type: 'textarea', rows: 3 },
      { name: 'active', label: 'Áp dụng', type: 'checkbox', checkLabel: 'Đang áp dụng (hiện khi khởi tạo quy trình)' },
    ],
    onSubmit: async (v) => {
      const body = { ...v, active: v.active ? 1 : 0 };
      if (t) { await api.put(`/onboarding/templates/${t.id}`, body); return { id: t.id }; }
      return api.post('/onboarding/templates', body);
    },
  });
}
async function templatesPage(el, ctx) {
  ctx.setTitle('Mẫu quy trình hội nhập, nghỉ việc');
  const m = await meta();
  if (!m.perms.manage) { el.innerHTML = String(empty('Bạn không có quyền quản lý mẫu quy trình', 'lock')); return; }
  const rows = await api.get('/onboarding/templates', { all: '1' });
  el.innerHTML = String(html`${shell(m, 'templates', html`<button class="btn" data-act="addtpl">${icon('plus', 'sm')} Thêm mẫu</button>`)}
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Mẫu quy trình</th><th>Loại</th><th class="num">Đầu mục</th><th class="num">Đã dùng</th><th>Tình trạng</th><th></th></tr></thead>
      <tbody>${rows.map((t) => html`<tr class="clickable" data-tid="${t.id}"><td><div class="bold">${t.name}</div>${t.description ? html`<div class="small muted">${t.description}</div>` : ''}</td>
        <td>${kindBadge(m, t.kind)}</td><td class="num">${t.item_count}</td><td class="num">${t.used_count}</td>
        <td>${t.active ? badge('Đang áp dụng', 'green') : badge('Tạm ngừng', 'gray')}</td>
        <td class="nowrap"><button class="btn xs ghost" data-copy="${t.id}" title="Sao chép">${icon('copy', 'sm')}</button><button class="btn xs ghost" data-deltpl="${t.id}" title="Xóa">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Chưa có mẫu quy trình', 'layers')}</div>`}`);
  on(el, 'click', '[data-tid]', (e, t) => { if (!e.target.closest('button')) ctx.navigate(`/onboarding/templates/${t.dataset.tid}`); });
  on(el, 'click', '[data-act=addtpl]', async () => { const r = await templateForm(m); if (r && r.id) ctx.navigate(`/onboarding/templates/${r.id}`); });
  on(el, 'click', '[data-act=start]', async () => { const r = await openStartForm(m); if (r && r.id) ctx.navigate(`/onboarding/${r.id}`); });
  on(el, 'click', '[data-copy]', async (e, t) => {
    try { const r = await api.post(`/onboarding/templates/${t.dataset.copy}/copy`, {}); toast('Đã sao chép (đang tạm ngừng)', 'success'); ctx.navigate(`/onboarding/templates/${r.id}`); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-deltpl]', async (e, t) => {
    const tpl = rows.find((x) => x.id === Number(t.dataset.deltpl));
    if (!(await confirmDialog(`Xóa mẫu “${tpl.name}”? Các quy trình đã khởi tạo theo mẫu không bị ảnh hưởng.`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/onboarding/templates/${tpl.id}`); toast('Đã xóa mẫu', 'success'); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); }
  });
}

function itemFields(m) {
  return [
    { name: 'title', label: 'Nội dung đầu mục', required: true, full: true },
    { name: 'description', label: 'Hướng dẫn thực hiện', type: 'textarea', rows: 2 },
    { name: 'owner_type', label: 'Người phụ trách', type: 'select', required: true, options: Object.entries(m.owner_types).map(([value, label]) => ({ value, label })) },
    { name: 'owner_role', label: 'Vai trò', type: 'select', options: m.roles.map((r) => ({ value: r.code, label: r.name })), help: 'Giao người đang hoạt động đầu tiên giữ vai trò (ưu tiên tài khoản cá nhân)' },
    { name: 'owner_user_id', label: 'Người cụ thể', type: 'user' },
    { name: 'due_days', label: 'Hạn (số ngày làm việc sau ngày bắt đầu)', type: 'number', min: 0, max: 365, help: '0 = trong ngày bắt đầu' },
    { name: 'require_approval', label: 'Duyệt kết quả', type: 'checkbox', checkLabel: 'Người khởi tạo duyệt kết quả công việc trước khi hoàn thành' },
  ];
}
async function itemForm(m, tid, it = null) {
  return formModal({
    title: it ? 'Sửa đầu mục' : 'Thêm đầu mục', fields: itemFields(m),
    values: it ? { ...it, require_approval: !!it.require_approval } : { owner_type: 'role', owner_role: 'hr', due_days: 0 },
    onChange: (v, form) => { form.show('owner_role', v.owner_type === 'role'); form.show('owner_user_id', v.owner_type === 'user'); },
    onSubmit: async (v) => {
      const body = { ...v, due_days: v.due_days || 0, require_approval: v.require_approval ? 1 : 0 };
      if (it) await api.put(`/onboarding/template-items/${it.id}`, body); else await api.post(`/onboarding/templates/${tid}/items`, body);
      toast('Đã lưu đầu mục', 'success');
    },
  });
}
async function templatePage(el, ctx) {
  const m = await meta();
  const t = await api.get(`/onboarding/templates/${ctx.params.id}`);
  ctx.setTitle(t.name);
  const reload = () => ctx.navigate(`/onboarding/templates/${t.id}`);
  const manage = m.perms.manage;
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/onboarding">Hội nhập – nghỉ việc</a> › <a href="#/onboarding/templates">Mẫu quy trình</a>`,
    title: t.name, sub: html`${m.kinds[t.kind]}, ${t.items.length} đầu mục`,
    actions: manage ? html`<button class="btn" data-act="edit">${icon('edit', 'sm')} Sửa mẫu</button><button class="btn primary" data-act="additem">${icon('plus', 'sm')} Thêm đầu mục</button>` : '',
  })}
  <div class="card card-body mb"><div class="row wrap">${kindBadge(m, t.kind)} ${t.active ? badge('Đang áp dụng', 'green') : badge('Tạm ngừng', 'gray')}</div>
    ${t.description ? html`<div class="mt pre">${textToHtml(t.description)}</div>` : ''}</div>
  ${t.items.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>#</th><th>Đầu mục</th><th>Người phụ trách</th><th>Hạn</th><th>Duyệt kết quả</th>${manage ? html`<th></th>` : ''}</tr></thead>
    <tbody>${t.items.map((it, i) => html`<tr><td class="muted">${i + 1}</td>
      <td><div>${it.title}</div>${it.description ? html`<div class="small muted">${it.description}</div>` : ''}</td>
      <td class="small">${ownerText(m, it)}</td><td class="small">${dueText(it.due_days)}</td><td>${it.require_approval ? badge('Có', 'violet') : html`<span class="muted small">Không</span>`}</td>
      ${manage ? html`<td class="nowrap"><button class="btn xs ghost" data-up="${it.id}" title="Lên" ${i === 0 ? raw('disabled') : ''}>${icon('arrow-up', 'sm')}</button><button class="btn xs ghost" data-down="${it.id}" title="Xuống" ${i === t.items.length - 1 ? raw('disabled') : ''}>${icon('arrow-down', 'sm')}</button>
        <button class="btn xs ghost" data-edititem="${it.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-delitem="${it.id}" title="Xóa">${icon('trash', 'sm')}</button></td>` : ''}</tr>`)}</tbody></table></div>`
  : html`<div class="card">${empty('Mẫu chưa có đầu mục nào', 'list')}</div>`}`);
  const find = (id) => t.items.find((x) => x.id === Number(id));
  on(el, 'click', '[data-act=edit]', async () => { if (await templateForm(m, t)) reload(); });
  on(el, 'click', '[data-act=additem]', async () => { if (await itemForm(m, t.id)) reload(); });
  on(el, 'click', '[data-edititem]', async (e, b) => { if (await itemForm(m, t.id, find(b.dataset.edititem))) reload(); });
  on(el, 'click', '[data-delitem]', async (e, b) => {
    const it = find(b.dataset.delitem);
    if (!(await confirmDialog(`Xóa đầu mục “${it.title}” khỏi mẫu?`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/onboarding/template-items/${it.id}`); reload(); } catch (err) { toastError(err); }
  });
  const move = async (id, dir) => {
    const ids = t.items.map((x) => x.id);
    const i = ids.indexOf(Number(id)); const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try { await api.post(`/onboarding/templates/${t.id}/reorder`, { ids }); reload(); } catch (err) { toastError(err); }
  };
  on(el, 'click', '[data-up]', (e, b) => move(b.dataset.up, -1));
  on(el, 'click', '[data-down]', (e, b) => move(b.dataset.down, 1));
}

export default {
  routes: [
    { path: '/onboarding', render: listPage },
    { path: '/onboarding/templates', render: templatesPage },
    { path: '/onboarding/templates/:id', render: templatePage },
    { path: '/onboarding/:id', render: detailPage },
  ],
};
