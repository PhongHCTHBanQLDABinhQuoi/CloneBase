// Giao diện module VĂN BẢN – VĂN THƯ: văn bản đến (vào sổ, trình, chỉ đạo, theo dõi xử lý), văn bản đi (dự thảo → ký nháy → ký
// → cấp số, phát hành), văn bản nội bộ (sổ riêng, cấp số theo sổ, xác nhận đã đọc, nhắc đọc), kho lưu trữ hồ sơ (mục lục,
// đóng, nộp lưu, mượn – trả), sửa sau ban hành có lý do và lịch sử phiên bản, sổ đăng ký văn bản đến/đi/nội bộ,
// sổ theo dõi giải quyết, phiếu giải quyết văn bản đến, thống kê.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, userCell, badge, statusBadge, fmtDate, fmtDateTime, relTime, pageHead, tabs, empty, formModal,
  confirmDialog, promptDialog, toast, toastError, progressBar, textToHtml, download, qs, todayStr, dropdownMenu, userName, fmtNum,
  modal, loading,
} from '../core/ui.js';
import { mountAttachments, mountComments, historyTimeline } from '../core/components.js';

const IN_COLOR = { registered: 'gray', pending_direction: 'orange', processing: 'blue', done: 'green', archived: 'gray' };
const OUT_COLOR = { draft: 'gray', reviewing: 'violet', signing: 'orange', signed: 'cyan', issued: 'green', returned: 'red' };
const URG_COLOR = { normal: 'gray', urgent: 'orange', very_urgent: 'red', flash: 'red' };
const TASK_STATUS = { todo: ['Chưa thực hiện', 'gray'], doing: ['Đang thực hiện', 'blue'], review: ['Chờ duyệt kết quả', 'violet'], done: ['Hoàn thành', 'green'], cancelled: ['Đã hủy', 'gray'] };

let META = null;
async function meta(force = false) { if (!META || force) META = await api.get('/docs/meta'); return META; }
const mapOf = (obj, colors) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, [v, colors[k] || 'gray']]));
const typeName = (m, code) => (m.types.find((t) => t.code === code) || {}).name || '';
const typeOf = (m, code) => m.types.find((t) => t.code === code) || {};
const opt = (value, label, cur) => html`<option value="${value}" ${String(cur ?? '') === String(value) ? raw('selected') : ''}>${label}</option>`;
const years = () => { const y = new Date().getFullYear(); return [y, y - 1, y - 2, y - 3]; };
const deptOpts = (withBoard = false) => store.depts.filter((d) => withBoard || d.kind !== 'board').map((d) => ({ value: d.id, label: d.name }));
const userOpt = (id) => ({ value: id, label: `${userName(id)}${store.user(id) && store.user(id).title ? ` – ${store.user(id).title}` : ''}` });
const nums = (a) => (a || []).map(Number).filter(Boolean);
const canBooks = (m) => m.perms.manage || m.perms.issue || m.perms.viewAll;
const isSecret = (d) => d.secrecy && d.secrecy !== 'normal';

function docBadges(m, d, kind) {
  const st = kind === 'in' ? statusBadge(mapOf(m.inStatus, IN_COLOR), d.status) : statusBadge(mapOf(m.outStatus, OUT_COLOR), d.status);
  return html`${st}${d.urgency && d.urgency !== 'normal' ? html` ${badge(m.urgency[d.urgency], URG_COLOR[d.urgency])}` : ''}${isSecret(d) ? html` <span class="badge red">${icon('lock', 'sm')} ${m.secrecy[d.secrecy]}</span>` : ''}${d.overdue ? html` ${badge('Quá hạn xử lý', 'red')}` : ''}`;
}
function dueCell(d) {
  if (!d.due_date) return html`<span class="muted">—</span>`;
  if (d.overdue) return html`<span class="text-danger bold">${icon('alert', 'sm')} ${fmtDate(d.due_date)}</span>`;
  return html`${fmtDate(d.due_date)}`;
}

/** Khung trang: tiêu đề + thẻ chuyển giữa Văn bản đến / đi / Sổ / Thống kê. */
function shell(m, active, { actions = '', sub } = {}) {
  const items = [
    { key: 'incoming', label: 'Văn bản đến', href: '#/docs/incoming', icon: 'inbox' },
    { key: 'outgoing', label: 'Văn bản đi', href: '#/docs/outgoing', icon: 'send' },
    { key: 'internal', label: 'Văn bản nội bộ', href: '#/docs/internal', icon: 'file-text' },
    { key: 'archive', label: 'Kho lưu trữ', href: '#/docs/archive', icon: 'archive' },
    canBooks(m) ? { key: 'registers', label: 'Sổ văn bản', href: '#/docs/registers', icon: 'book' } : null,
    canBooks(m) ? { key: 'stats', label: 'Thống kê', href: '#/docs/stats', icon: 'bar-chart' } : null,
  ].filter(Boolean);
  return html`${pageHead({
    title: 'Văn bản – Văn thư', sub: sub || 'Quản lý văn bản đến, văn bản đi theo Nghị định 30/2020/NĐ-CP',
    actions: html`${actions}${m.perms.settings ? html`<button class="btn ghost" data-act="settings" title="Cấu hình ký hiệu, dãy số">${icon('settings', 'sm')}</button>` : ''}`,
  })}${tabs(items, active)}`;
}
function bindShell(el, ctx) {
  on(el, 'click', '[data-act=settings]', () => settingsDialog(ctx));
}

// =====================================================================================================
// VĂN BẢN ĐẾN
// =====================================================================================================
function incomingFields(m, { edit = false } = {}) {
  return [
    { type: 'section', label: 'Thông tin vào sổ' },
    { name: 'received_date', label: 'Ngày đến', type: 'date', required: true },
    { name: 'channel', label: 'Phương thức nhận', type: 'select', options: Object.entries(m.channels).map(([value, label]) => ({ value, label })) },
    { name: 'symbol', label: 'Số, ký hiệu văn bản', placeholder: 'VD: 125/UBND-VP' },
    { name: 'doc_date', label: 'Ngày văn bản', type: 'date' },
    { name: 'issuer', label: 'Cơ quan ban hành (tác giả)', required: true, full: true, placeholder: 'Gõ để chọn từ danh sách đã có hoặc nhập mới', autocomplete: 'off' },
    { name: 'type_code', label: 'Loại văn bản', type: 'select', required: true, options: m.types.map((t) => ({ value: t.code, label: `${t.name}${t.abbr ? ` (${t.abbr})` : ''}` })) },
    { name: 'pages', label: 'Số trang', type: 'number', min: 0 },
    { name: 'summary', label: 'Trích yếu nội dung', type: 'textarea', rows: 3, required: true, full: true },
    { name: 'urgency', label: 'Độ khẩn', type: 'select', required: true, options: Object.entries(m.urgency).map(([value, label]) => ({ value, label })) },
    { name: 'secrecy', label: 'Độ mật', type: 'select', required: true, options: Object.entries(m.secrecy).map(([value, label]) => ({ value, label })) },
    { name: 'due_date', label: 'Hạn xử lý', type: 'date', help: `Mặc định ${m.dueDays} ngày làm việc (Điều 5 QĐ 08/QĐ-BQLDA-HCTH)` },
    { name: 'viewer_ids', label: 'Người được chỉ định xem (văn bản mật)', type: 'users', hidden: true, help: 'Văn bản mật chỉ người vào sổ, lãnh đạo được trình và người được chỉ định/phân công xem được' },
    { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    !edit ? { name: 'file_ids', label: 'Tệp văn bản (bản scan / bản điện tử)', type: 'files' } : null,
    !edit ? { type: 'section', label: 'Trình lãnh đạo (có thể trình sau)' } : null,
    !edit ? { name: 'leader_id', label: 'Trình lãnh đạo cho ý kiến', type: 'select', numeric: true, options: m.leaderIds.map(userOpt), placeholder: '— Chưa trình —' } : null,
    !edit ? { name: 'submit_note', label: 'Ghi chú khi trình', placeholder: 'VD: Đề nghị giao Phòng QLCTXD chủ trì' } : null,
  ].filter(Boolean);
}
/** Gắn gợi ý cơ quan ban hành (datalist) vào ô nhập. */
function attachIssuerList(form) {
  if (form.container.__dl) return;
  form.container.__dl = true;
  const inp = $('[name=issuer]', form.container);
  if (!inp) return;
  const dl = document.createElement('datalist');
  dl.id = `dl-issuer-${Date.now()}`;
  inp.setAttribute('list', dl.id);
  form.container.appendChild(dl);
  api.get('/docs/incoming/issuers').then((list) => { dl.innerHTML = String(html`${list.map((x) => html`<option value="${x}"></option>`)}`); }).catch(() => {});
}
async function openIncomingForm(ctx, doc = null) {
  const m = await meta(true);
  const values = doc ? { ...doc, viewer_ids: doc.viewers || [] } : { received_date: todayStr(), channel: 'qlvb', urgency: 'normal', secrecy: 'normal', type_code: 'CV', due_date: m.defaultDue, leader_id: m.directorId };
  const r = await formModal({
    title: doc ? `Sửa văn bản đến số ${doc.number}/${doc.year}` : 'Vào sổ văn bản đến', size: 'lg', fields: incomingFields(m, { edit: !!doc }), values,
    submitText: doc ? 'Lưu' : 'Vào sổ',
    intro: doc ? '' : html`<div class="small muted">Số đến dự kiến: <b>${m.nextIncoming ? `${m.nextIncoming.number}/${m.nextIncoming.year}` : '—'}</b> (cấp tự động, liên tiếp theo năm — Điều 22 NĐ 30/2020/NĐ-CP). Văn bản khẩn phải trình ngay sau khi nhận.</div>`,
    onChange: (v, form) => { attachIssuerList(form); form.show('viewer_ids', v.secrecy && v.secrecy !== 'normal'); },
    onSubmit: async (v) => {
      if (doc) { await api.put(`/docs/incoming/${doc.id}`, v); return { id: doc.id }; }
      return api.post('/docs/incoming', v);
    },
  });
  if (r && r.id) {
    toast(doc ? 'Đã lưu' : `Đã vào sổ văn bản đến số ${r.number}/${r.year}`, 'success');
    ctx.navigate(`/docs/incoming/${r.id}`);
  }
}

async function incomingPage(el, ctx) {
  ctx.setTitle('Văn bản đến');
  const m = await meta(true);
  const q = ctx.query;
  const scope = q.scope || (m.perms.manage || m.perms.viewAll ? 'all' : 'todo');
  const year = q.year ?? (scope === 'todo' ? '' : String(new Date().getFullYear()));
  const filter = { scope: scope === 'all' ? '' : scope, year, status: q.status || '', q: q.q, urgency: q.urgency, overdue: q.overdue, type_code: q.type_code };
  const [counts, rows] = await Promise.all([api.get('/docs/incoming/counts'), api.get('/docs/incoming', filter)]);
  const link = (patch) => `#/docs/incoming${qs({ ...q, ...patch })}`;
  const scopes = [
    { key: 'todo', label: 'Chờ tôi chỉ đạo/xử lý', count: counts.todo },
    { key: 'mine', label: 'Tôi được giao', count: counts.mine },
    { key: 'info', label: 'Chuyển để biết', count: counts.info },
    { key: 'all', label: 'Tất cả được xem' },
  ];
  el.innerHTML = String(html`${shell(m, 'incoming', { actions: m.perms.manage ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Vào sổ văn bản đến</button>` : '' })}
    <div class="filters">
      <div class="btn-group">${scopes.map((s) => html`<a class="btn sm ${s.key === scope ? 'active' : ''}" href="${link({ scope: s.key })}">${s.label}${s.count ? html` <span class="badge ${s.key === 'todo' ? 'red' : 'gray'}">${s.count}</span>` : ''}</a>`)}</div>
    </div>
    <div class="filters">
      <input type="search" placeholder="Tìm trích yếu, số ký hiệu, cơ quan ban hành, số đến…" value="${q.q || ''}" data-f="q">
      <select data-f="year">${opt('', 'Mọi năm', year)}${years().map((y) => opt(y, `Sổ năm ${y}`, year))}</select>
      <select data-f="status">${opt('', 'Mọi trạng thái', filter.status)}${opt('open', 'Đang mở (chưa xong)', filter.status)}${Object.entries(m.inStatus).map(([k, l]) => opt(k, l, filter.status))}</select>
      <select data-f="urgency">${opt('', 'Mọi độ khẩn', q.urgency)}${Object.entries(m.urgency).map(([k, l]) => opt(k, l, q.urgency))}</select>
      <select data-f="type_code">${opt('', 'Mọi loại', q.type_code)}${m.types.map((t) => opt(t.code, t.name, q.type_code))}</select>
      <label class="check"><input type="checkbox" data-f="overdue" ${q.overdue === '1' ? raw('checked') : ''}> Quá hạn xử lý</label>
      <div class="ml-auto row"><span class="small muted">${rows.length} văn bản</span><button class="btn sm" data-act="csv" title="Xuất Excel (CSV)">${icon('download', 'sm')}</button></div>
    </div>
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Số đến</th><th>Ngày đến</th><th>Số, ký hiệu – Ngày VB</th><th>Cơ quan ban hành</th><th>Trích yếu</th><th>Chủ trì xử lý</th><th>Hạn xử lý</th><th>Trạng thái</th></tr></thead>
      <tbody>${rows.map((d) => html`<tr class="clickable" data-id="${d.id}">
        <td class="nowrap bold">${d.number}/${d.year}</td><td class="nowrap">${fmtDate(d.received_date)}</td>
        <td class="small">${d.symbol || '—'}${d.doc_date ? html`<div class="muted">${fmtDate(d.doc_date)}</div>` : ''}</td>
        <td class="small">${d.issuer}</td>
        <td><div>${isSecret(d) ? html`${icon('lock', 'sm')} <span class="muted">Văn bản mật</span> – ` : ''}${d.summary}</div><div class="small muted">${d.type_name}${d.file_count ? html`, ${icon('paperclip', 'sm')} ${d.file_count}` : ''}${d.urgency !== 'normal' ? html`, ${badge(m.urgency[d.urgency], URG_COLOR[d.urgency])}` : ''}</div></td>
        <td class="small">${d.main_dept_name ? html`<div>${d.main_dept_name}</div>` : ''}${d.main_user_id ? userCell(d.main_user_id) : (d.leader_id && d.status === 'pending_direction' ? html`<span class="muted">Trình: ${d.leader_name}</span>` : '')}</td>
        <td class="nowrap small">${dueCell(d)}</td>
        <td>${statusBadge(mapOf(m.inStatus, IN_COLOR), d.status)}${d.overdue ? html` ${badge('Quá hạn', 'red')}` : ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty(scope === 'todo' ? 'Không có văn bản đến chờ bạn chỉ đạo/xử lý' : 'Không có văn bản đến', 'inbox')}</div>`}`);
  bindShell(el, ctx);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => {
    const patch = {};
    $$('[data-f]', el).forEach((x) => { patch[x.dataset.f] = x.type === 'checkbox' ? (x.checked ? '1' : '') : x.value; });
    ctx.setQuery({ ...patch, scope }, { replace: true });
  }));
  on(el, 'click', '[data-id]', (e, t) => ctx.navigate(`/docs/incoming/${t.dataset.id}`));
  on(el, 'click', '[data-act=csv]', () => download(`/api/docs/incoming${qs({ ...filter, format: 'csv' })}`));
  on(el, 'click', '[data-act=new]', () => openIncomingForm(ctx));
  if (q.new === '1' && m.perms.manage) { history.replaceState(null, '', link({ new: '' })); openIncomingForm(ctx); }
}

function inSteps(d) {
  const order = ['registered', 'pending_direction', 'processing', 'done'];
  const labels = ['Vào sổ', 'Trình lãnh đạo', 'Chỉ đạo, phân công', 'Xử lý', 'Hoàn thành'];
  let cur;
  if (d.status === 'archived') {
    return html`<div class="steps"><div class="step done"><span class="n">1</span>Vào sổ</div>${d.directed_at ? html`<div class="step done"><span class="n">2</span>Lãnh đạo cho ý kiến</div>` : ''}<div class="step current"><span class="n">✓</span>Lưu (để biết)</div></div>`;
  }
  if (d.status === 'registered') cur = 1; else if (d.status === 'pending_direction') cur = 2; else if (d.status === 'processing') cur = 3; else cur = 5;
  void order;
  return html`<div class="steps">${labels.map((l, i) => html`<div class="step ${i < cur ? 'done' : i === cur ? 'current' : ''}"><span class="n">${i < cur ? '✓' : i + 1}</span>${l}</div>`)}</div>`;
}

async function incomingDetail(el, ctx) {
  const [m, d] = await Promise.all([meta(), api.get(`/docs/incoming/${ctx.params.id}`)]);
  ctx.setTitle(`Văn bản đến số ${d.number}/${d.year}`);
  const p = d.perm;
  const reload = () => ctx.navigate(`/docs/incoming/${d.id}`);
  const act = async (fn, ok) => { try { await fn(); if (ok) toast(ok, 'success'); reload(); } catch (e) { toastError(e); } };
  const mainTask = d.tasks.find((t) => !t.parent_id);
  const byRole = (role) => d.assignees.filter((x) => x.role === role);
  const who = (x) => (x.user_id ? html`${userCell(x.user_id)}${x.dept_name && x.role !== 'info' ? html` <span class="small muted">(${x.dept_name})</span>` : ''}` : html`${icon('users', 'sm')} ${x.dept_name}`);
  const actions = [
    p.submit ? html`<button class="btn ${d.status === 'registered' ? 'primary' : ''}" data-act="submit">${icon('send', 'sm')} ${d.status === 'pending_direction' ? 'Trình lại' : 'Trình lãnh đạo'}</button>` : '',
    p.doDirect ? html`<button class="btn primary" data-act="direct">${icon('edit', 'sm')} Cho ý kiến chỉ đạo</button>` : '',
    p.deptOpinion ? html`<button class="btn" data-act="dept">${icon('user-check', 'sm')} Ý kiến lãnh đạo phòng</button>` : '',
    p.handlerOpinion && !p.deptOpinion ? html`<button class="btn" data-act="handler">${icon('message', 'sm')} Đề xuất giải quyết</button>` : '',
    p.complete ? html`<button class="btn success" data-act="complete">${icon('check', 'sm')} Hoàn thành xử lý</button>` : '',
    html`<a class="btn" href="#/docs/incoming/${d.id}/phieu">${icon('printer', 'sm')} Phiếu giải quyết</a>`,
    html`<button class="btn ghost" data-act="more">${icon('more')}</button>`,
  ];
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/docs/incoming">Văn bản đến</a> › Sổ năm ${d.year}`,
    title: html`Văn bản đến số ${d.number}/${d.year}`, sub: html`${d.symbol || 'Không số'}, ${d.issuer}, vào sổ ${relTime(d.created_at)} bởi ${d.created_by_name}`, actions,
  })}
  <div class="card card-body mb">${inSteps(d)}</div>
  ${mainTask && mainTask.status === 'done' && d.status === 'processing' ? html`<div class="card card-body mb" style="border-left:4px solid var(--success)">${icon('check', 'sm')} Công việc liên kết đã <b>hoàn thành</b>${mainTask.result ? html`: ${mainTask.result}` : ''}. ${p.complete ? 'Hãy xác nhận “Hoàn thành xử lý” văn bản.' : ''}</div>` : ''}
  <div class="grid side"><div class="stack">
    <div class="card card-body">
      <div class="row wrap mb">${docBadges(m, d, 'in')}</div>
      <div class="detail-grid">
        <div class="k">Số đến</div><div class="bold">${d.number}/${d.year}</div>
        <div class="k">Ngày đến</div><div>${fmtDate(d.received_date)}${d.channel ? html`, <span class="muted">${m.channels[d.channel]}</span>` : ''}</div>
        <div class="k">Số, ký hiệu</div><div>${d.symbol || '—'}${d.doc_date ? html` ngày ${fmtDate(d.doc_date)}` : ''}</div>
        <div class="k">Cơ quan ban hành</div><div>${d.issuer}</div>
        <div class="k">Loại văn bản</div><div>${d.type_name}${d.pages ? html`, ${d.pages} trang` : ''}</div>
        <div class="k">Trích yếu</div><div class="bold pre">${d.summary}</div>
        <div class="k">Hạn xử lý</div><div>${dueCell(d)}</div>
        ${d.note ? html`<div class="k">Ghi chú</div><div class="pre">${d.note}</div>` : ''}
      </div>
    </div>
    <div class="card"><div class="card-head">${icon('edit', 'sm')}<h3>Ý kiến chỉ đạo – phân công</h3></div><div class="card-body">
      ${d.leader_id ? html`<div class="mb small">Trình: ${userCell(d.leader_id)}${d.submitted_at ? html` <span class="muted">lúc ${fmtDateTime(d.submitted_at)}</span>` : ''}${d.submit_note ? html`<div class="muted">Văn thư ghi chú: ${d.submit_note}</div>` : ''}</div>` : html`<div class="muted small mb">Chưa trình lãnh đạo.</div>`}
      ${d.direction ? html`<div class="mb" style="border-left:3px solid var(--danger);padding:6px 10px;background:var(--danger-50);border-radius:6px"><div class="small muted">Bút phê của <b>${d.directed_by_name}</b>, ${fmtDateTime(d.directed_at)}</div><div class="pre bold">${d.direction}</div></div>` : ''}
      ${byRole('main').length ? html`<div class="detail-grid">
        <div class="k">Chủ trì</div><div>${byRole('main').map((x) => html`<div>${who(x)}</div>`)}</div>
        ${byRole('collab').length ? html`<div class="k">Phối hợp</div><div>${byRole('collab').map((x) => html`<div>${who(x)}</div>`)}</div>` : ''}
        ${byRole('handler').length ? html`<div class="k">Cá nhân giải quyết</div><div>${byRole('handler').map((x) => html`<div>${who(x)}</div>`)}</div>` : ''}
      </div>` : ''}
      ${byRole('info').length ? html`<div class="detail-grid mt"><div class="k">Để biết</div><div>${byRole('info').map((x) => html`<div>${who(x)}${x.note ? html` <span class="small muted">– ${x.note}</span>` : ''}</div>`)}</div></div>` : ''}
      ${d.dept_note ? html`<div class="mt small"><b>Ý kiến lãnh đạo phòng</b> (${d.dept_note_by_name}, ${fmtDateTime(d.dept_note_at)}): <span class="pre">${d.dept_note}</span></div>` : ''}
      ${d.handler_note ? html`<div class="mt small"><b>Đề xuất của người giải quyết</b> (${d.handler_note_by_name}, ${fmtDateTime(d.handler_note_at)}): <span class="pre">${d.handler_note}</span></div>` : ''}
      ${d.archived_note && d.status === 'archived' ? html`<div class="mt small muted">${d.archived_note}</div>` : ''}
    </div></div>
    ${d.tasks.length ? html`<div class="card"><div class="card-head">${icon('check-square', 'sm')}<h3>Tiến độ xử lý (công việc liên kết)</h3></div><div class="card-body tight"><div class="list">
      ${d.tasks.map((t) => html`<a class="list-item" href="#/tasks/${t.id}">${t.parent_id ? html`<span class="muted">${icon('chevron-right', 'sm')}</span>` : ''}<div class="grow"><div class="title">${t.title}</div>
        <div class="small muted">${t.assignee_name || ''}, Hạn ${fmtDateTime(t.due_date) || '—'}</div><div style="max-width:260px">${progressBar(t.progress, t.status === 'done' ? 'green' : '')}</div></div>
        ${statusBadge(TASK_STATUS, t.status)}<span class="small">${t.progress}%</span></a>`)}</div></div></div>` : ''}
    ${d.status === 'done' || d.reply_outgoing || d.replies.length ? html`<div class="card card-body">
      ${d.status === 'done' ? html`<div class="small muted bold">Kết quả xử lý (${d.completed_by_name}, ${fmtDateTime(d.completed_at)})</div><div class="pre mb">${d.result || ''}</div>` : ''}
      ${d.reply_outgoing ? html`<div>${icon('send', 'sm')} Văn bản trả lời: <a href="#/docs/outgoing/${d.reply_outgoing.id}">${d.reply_outgoing.symbol || `#${d.reply_outgoing.id}`}</a> ${d.reply_outgoing.issued_date ? html`ngày ${fmtDate(d.reply_outgoing.issued_date)}` : ''}</div>` : ''}
      ${d.replies.filter((o) => !d.reply_outgoing || o.id !== d.reply_outgoing.id).map((o) => html`<div class="small">${icon('file-text', 'sm')} <a href="#/docs/outgoing/${o.id}">${o.symbol || `Dự thảo #${o.id}`}</a> – ${o.summary} ${statusBadge(mapOf(m.outStatus, OUT_COLOR), o.status)}</div>`)}
    </div>` : ''}
    <div class="card card-body" data-comments></div>
  </div>
  <div class="stack">
    <div class="card card-body" data-files></div>
    ${archiveCard('in', d, true)}
    ${isSecret(d) ? html`<div class="card card-body"><div class="bold mb">${icon('lock', 'sm')} Người được chỉ định xem</div>${d.viewers.length ? d.viewers.map((u) => html`<div>${userCell(u)}</div>`) : html`<div class="muted small">Chưa chỉ định thêm</div>`}</div>` : ''}
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử xử lý</h3></div><div class="card-body" style="max-height:480px;overflow:auto">${historyTimeline(d.history)}</div></div>
  </div></div>`);

  mountComments($('[data-comments]', el), { entity: 'doc_incoming', entityId: d.id });
  mountAttachments($('[data-files]', el), { entity: 'doc_incoming', entityId: d.id, canUpload: p.upload, title: 'Tệp văn bản đến' });

  on(el, 'click', '[data-act=submit]', async () => {
    const r = await formModal({
      title: 'Trình lãnh đạo cho ý kiến chỉ đạo', size: 'sm', values: { leader_id: d.leader_id || m.directorId },
      fields: [{ name: 'leader_id', label: 'Lãnh đạo', type: 'select', numeric: true, required: true, full: true, options: m.leaderIds.map(userOpt) },
        { name: 'note', label: 'Ghi chú / đề xuất của văn thư', type: 'textarea', rows: 2 }],
      onSubmit: (v) => api.post(`/docs/incoming/${d.id}/submit`, v),
    });
    if (r) { toast('Đã trình', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=direct]', () => directDialog(m, d, reload));
  on(el, 'click', '[data-act=tofile]', () => addToFileDialog('in', d.id, reload));
  on(el, 'click', '[data-act=dept]', async () => {
    const r = await formModal({
      title: 'Ý kiến của lãnh đạo phòng', size: 'lg', values: { due_date: d.due_date },
      intro: html`<div class="small muted">Giao cá nhân trong phòng giải quyết; hệ thống tạo việc con thuộc công việc liên kết (mục 2 Phiếu giải quyết văn bản đến).</div>`,
      fields: [{ name: 'text', label: 'Ý kiến', type: 'textarea', rows: 3, required: true, full: true },
        { name: 'assignee_id', label: 'Giao cá nhân giải quyết', type: 'user', filter: d.main_dept_id ? (u) => u.department_id === d.main_dept_id : null },
        { name: 'due_date', label: 'Thời hạn giải quyết', type: 'date' }],
      onSubmit: (v) => api.post(`/docs/incoming/${d.id}/opinion`, { ...v, kind: 'dept' }),
    });
    if (r) { toast('Đã ghi ý kiến', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=handler]', () => handlerDialog(d, reload));
  on(el, 'click', '[data-act=complete]', async () => {
    let outs = [];
    try { outs = await api.get('/docs/outgoing/options'); } catch (_) { /* bỏ qua */ }
    const r = await formModal({
      title: 'Hoàn thành xử lý văn bản đến', size: 'lg', values: { result: mainTask && mainTask.result ? mainTask.result : '', reply_outgoing_id: d.reply_outgoing_id },
      intro: mainTask && mainTask.status !== 'done' ? html`<div class="small text-warning">${icon('alert', 'sm')} Công việc liên kết chưa hoàn thành (${TASK_STATUS[mainTask.status][0]}, ${mainTask.progress}%).</div>` : '',
      fields: [{ name: 'result', label: 'Kết quả xử lý', type: 'textarea', rows: 4, required: true, full: true, placeholder: 'VD: Đã có Công văn số …/BQLDA-QLCTXD trả lời; đã báo cáo Giám đốc…' },
        { name: 'reply_outgoing_id', label: 'Văn bản đi trả lời (nếu có)', type: 'select', numeric: true, full: true, options: outs.map((o) => ({ value: o.id, label: o.label })), placeholder: '— Không có —' }],
      onSubmit: (v) => api.post(`/docs/incoming/${d.id}/complete`, v),
    });
    if (r) { toast('Đã hoàn thành xử lý', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    p.edit ? { label: 'Sửa thông tin vào sổ', icon: 'edit', onClick: () => openIncomingForm(ctx, d) } : null,
    p.handlerOpinion && p.deptOpinion ? { label: 'Đề xuất giải quyết', icon: 'message', onClick: () => handlerDialog(d, reload) } : null,
    p.forward ? { label: 'Chuyển để biết', icon: 'send', onClick: () => forwardDialog(d, reload) } : null,
    p.archive ? { label: 'Lưu (chỉ để biết, không trình)', icon: 'archive', onClick: async () => {
      const note = await promptDialog({ title: 'Lưu văn bản', label: 'Ghi chú (không bắt buộc)', multiline: true, okText: 'Lưu' });
      if (note !== null) act(() => api.post(`/docs/incoming/${d.id}/archive`, { note }), 'Đã lưu văn bản');
    } } : null,
    p.viewers ? { label: 'Chỉ định người được xem', icon: 'lock', onClick: async () => {
      const r = await formModal({ title: 'Người được chỉ định xem văn bản mật', values: { user_ids: d.viewers }, fields: [{ name: 'user_ids', label: 'Người được xem', type: 'users' }],
        onSubmit: (v) => api.post(`/docs/incoming/${d.id}/viewers`, v) });
      if (r) reload();
    } } : null,
    p.reopen ? { label: 'Mở lại để xử lý tiếp', icon: 'refresh', onClick: async () => {
      const note = await promptDialog({ title: 'Mở lại văn bản', label: 'Lý do', required: true, multiline: true });
      if (note) act(() => api.post(`/docs/incoming/${d.id}/reopen`, { note }), 'Đã mở lại');
    } } : null,
    { label: 'Soạn văn bản trả lời', icon: 'file-text', onClick: () => openOutgoingForm(ctx, { values: { reply_to_incoming_id: d.id, summary: `V/v trả lời ${d.type_name.toLowerCase()} số ${d.symbol || ''} của ${d.issuer}` } }) },
    { label: 'Sao chép liên kết', icon: 'link', onClick: () => { navigator.clipboard.writeText(`${location.origin}/#/docs/incoming/${d.id}`); toast('Đã sao chép liên kết', 'success'); } },
    p.remove ? { sep: true } : null,
    p.remove ? { label: 'Xóa khỏi sổ', icon: 'trash', danger: true, onClick: async () => {
      const reason = await promptDialog({ title: 'Xóa văn bản khỏi sổ', label: 'Lý do xóa (số đến không được cấp lại)', required: true, multiline: true, okText: 'Xóa' });
      if (!reason) return;
      try { await api.del(`/docs/incoming/${d.id}`, { reason }); toast('Đã xóa', 'success'); ctx.navigate('/docs/incoming'); } catch (err) { toastError(err); }
    } } : null,
  ]));
}

async function directDialog(m, d, reload) {
  const depts = deptOpts();
  const r = await formModal({
    title: `Ý kiến chỉ đạo – Văn bản đến số ${d.number}/${d.year}`, size: 'lg',
    values: { mode: 'assign', main_kind: 'dept', due_date: d.due_date || m.defaultDue },
    intro: html`<div class="small muted">Xác định rõ chủ trì, phối hợp và thời hạn giải quyết (khoản 2 Điều 23 NĐ 30/2020/NĐ-CP). Khi giao xử lý, hệ thống tự tạo công việc cho người chủ trì${m.hasTasks ? '' : ' (chưa có module Công việc)'}.</div>`,
    fields: [
      { name: 'direction', label: 'Ý kiến chỉ đạo (bút phê)', type: 'textarea', rows: 3, required: true, full: true, placeholder: 'VD: Giao Phòng QLCTXD chủ trì, phối hợp Phòng KH-TC nghiên cứu, tham mưu trả lời.' },
      { name: 'mode', label: 'Hình thức', type: 'radio', required: true, full: true, options: [{ value: 'assign', label: 'Giao xử lý' }, { value: 'info', label: 'Chỉ để biết / lưu' }] },
      { name: 'main_kind', label: 'Chủ trì', type: 'radio', options: [{ value: 'dept', label: 'Phòng (trưởng phòng chủ trì)' }, { value: 'user', label: 'Cá nhân' }] },
      { name: 'due_date', label: 'Hạn xử lý', type: 'date' },
      { name: 'main_dept_id', label: 'Phòng chủ trì', type: 'select', numeric: true, options: depts },
      { name: 'main_user_id', label: 'Người chủ trì', type: 'user' },
      { name: 'collab_dept_ids', label: 'Phòng phối hợp (trưởng phòng)', type: 'checks', options: depts },
      { name: 'collab_user_ids', label: 'Cá nhân phối hợp', type: 'users' },
      { name: 'info_dept_ids', label: 'Phòng nhận để biết', type: 'checks', options: depts },
      { name: 'info_user_ids', label: 'Cá nhân nhận để biết', type: 'users' },
    ],
    onChange: (v, form) => {
      const assign = v.mode === 'assign';
      ['main_kind', 'due_date', 'collab_dept_ids', 'collab_user_ids'].forEach((n) => form.show(n, assign));
      form.show('main_dept_id', assign && v.main_kind !== 'user');
      form.show('main_user_id', assign && v.main_kind === 'user');
    },
    onSubmit: (v) => {
      const body = { direction: v.direction, mode: v.mode, info_dept_ids: nums(v.info_dept_ids), info_user_ids: v.info_user_ids || [] };
      if (v.mode === 'assign') {
        if (v.main_kind === 'user') { if (!v.main_user_id) throw new Error('Chọn người chủ trì'); body.main_user_id = v.main_user_id; } else { if (!v.main_dept_id) throw new Error('Chọn phòng chủ trì'); body.main_dept_id = v.main_dept_id; }
        Object.assign(body, { due_date: v.due_date, collab_dept_ids: nums(v.collab_dept_ids), collab_user_ids: v.collab_user_ids || [] });
      }
      return api.post(`/docs/incoming/${d.id}/direct`, body);
    },
  });
  if (r) { toast(r.task_id ? `Đã chỉ đạo, tạo công việc #${r.task_id}` : 'Đã ghi ý kiến chỉ đạo', 'success'); reload(); }
}
async function forwardDialog(d, reload) {
  const r = await formModal({
    title: 'Chuyển văn bản để biết', size: 'lg',
    fields: [{ name: 'user_ids', label: 'Cá nhân', type: 'users' },
      isSecret(d) ? null : { name: 'dept_ids', label: 'Phòng (toàn bộ nhân sự phòng)', type: 'checks', options: deptOpts(true) },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }].filter(Boolean),
    onSubmit: (v) => api.post(`/docs/incoming/${d.id}/forward`, { ...v, dept_ids: nums(v.dept_ids) }),
  });
  if (r) { toast('Đã chuyển', 'success'); reload(); }
}
async function handlerDialog(d, reload) {
  const r = await formModal({
    title: 'Ý kiến đề xuất của người giải quyết', size: 'sm', values: { text: d.handler_note || '' },
    fields: [{ name: 'text', label: 'Đề xuất giải quyết', type: 'textarea', rows: 4, required: true, full: true }],
    onSubmit: (v) => api.post(`/docs/incoming/${d.id}/opinion`, { ...v, kind: 'handler' }),
  });
  if (r) { toast('Đã ghi đề xuất', 'success'); reload(); }
}

// ------------------------------------------------------------------ Phiếu giải quyết văn bản đến (mẫu Phụ lục IV mục VII)
async function phieuPage(el, ctx) {
  const [m, d] = await Promise.all([meta(), api.get(`/docs/incoming/${ctx.params.id}`)]);
  ctx.setTitle(`Phiếu giải quyết – VB đến ${d.number}/${d.year}`);
  const dt = new Date((d.directed_at || d.created_at || todayStr()).replace(' ', 'T'));
  const two = (n) => String(n).padStart(2, '0');
  const names = (role) => d.assignees.filter((x) => x.role === role).map((x) => (x.role === 'main' && x.dept_name ? `${x.dept_name} (${x.user_name || ''})` : x.user_name || x.dept_name)).join('; ');
  const line = (label, value) => html`<div style="margin:4px 0 4px 18px">- ${label}: ${value ? html`<b>${value}</b>` : raw('<span style="color:#999">…………………………………………………………</span>')}</div>`;
  const sign = (title, name) => html`<div style="text-align:right;margin:6px 40px 18px 0"><i>${title}</i><div style="height:46px"></div><b>${name || ''}</b></div>`;
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/docs/incoming">Văn bản đến</a> › <a href="#/docs/incoming/${d.id}">Số ${d.number}/${d.year}</a>`, title: 'Phiếu giải quyết văn bản đến',
    actions: html`<button class="btn primary" data-act="print">${icon('printer', 'sm')} In phiếu</button>`,
  })}</div>
  <div class="card card-body" style="max-width:820px;margin:0 auto;font-family:'Times New Roman',serif;font-size:15px;line-height:1.5">
    <table style="width:100%;border-collapse:collapse"><tr>
      <td style="width:42%;text-align:center;vertical-align:top">${String(store.meta.parentOrg || '').toUpperCase()}<br><b>${String(store.meta.orgName || '').toUpperCase()}</b><div style="width:90px;border-top:1px solid #000;margin:2px auto"></div></td>
      <td style="text-align:center;vertical-align:top"><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><b>Độc lập - Tự do - Hạnh phúc</b><div style="width:170px;border-top:1px solid #000;margin:2px auto 6px"></div>
        <i>Bình Quới, ngày ${two(dt.getDate())} tháng ${two(dt.getMonth() + 1)} năm ${dt.getFullYear()}</i></td></tr></table>
    <h2 style="text-align:center;margin:26px 0 4px">PHIẾU GIẢI QUYẾT VĂN BẢN ĐẾN</h2>
    <div style="text-align:center;margin-bottom:16px">${d.type_name} số ${d.symbol || '…'}${d.doc_date ? ` ngày ${fmtDate(d.doc_date)}` : ''} của ${d.issuer}<br>
      <i>V/v ${isSecret(d) ? '(văn bản mật)' : d.summary}</i><br><span style="font-size:13px">(Số đến: ${d.number}/${d.year} — Ngày đến: ${fmtDate(d.received_date)})</span></div>
    <div><b>1. Ý kiến của lãnh đạo cơ quan, tổ chức:</b></div>
    ${d.direction ? html`<div style="margin:4px 0 4px 18px" class="pre">${d.direction}</div>` : ''}
    ${line('Giao đơn vị, cá nhân chủ trì', names('main'))}
    ${line('Giao các đơn vị, cá nhân tham gia phối hợp', names('collab'))}
    ${line('Thời hạn giải quyết', d.due_date && d.directed_at ? fmtDate(d.due_date) : '')}
    ${line('Ngày tháng cho ý kiến', d.directed_at ? fmtDate(d.directed_at) : '')}
    ${sign('Lãnh đạo cơ quan', d.directed_by_name)}
    <div><b>2. Ý kiến của lãnh đạo đơn vị:</b></div>
    ${d.dept_note ? html`<div style="margin:4px 0 4px 18px" class="pre">${d.dept_note}</div>` : ''}
    ${line('Giao cho cá nhân', names('handler'))}
    ${line('Thời hạn giải quyết đối với cá nhân', '')}
    ${line('Ngày tháng cho ý kiến', d.dept_note_at ? fmtDate(d.dept_note_at) : '')}
    ${sign('Lãnh đạo đơn vị', d.dept_note_by_name)}
    <div><b>3. Ý kiến đề xuất của người giải quyết:</b></div>
    ${d.handler_note ? html`<div style="margin:4px 0 4px 18px" class="pre">${d.handler_note}</div>` : line('Ý kiến đề xuất', '')}
    ${line('Ngày tháng đề xuất ý kiến', d.handler_note_at ? fmtDate(d.handler_note_at) : '')}
    ${sign('Người giải quyết', d.handler_note_by_name)}
  </div>`);
  on(el, 'click', '[data-act=print]', () => window.print());
  void m;
}

// =====================================================================================================
// VĂN BẢN ĐI
// =====================================================================================================
function symbolPreview(m, typeCode, deptId) {
  const t = typeOf(m, typeCode);
  const dept = store.dept(deptId);
  return `…/${[t.abbr || null, m.orgCode, dept && dept.code ? dept.code : null].filter(Boolean).join('-')}`;
}
const headOf = (deptId) => { const dp = store.dept(deptId); return dp ? (dp.head_user_id || dp.deputy_user_id || null) : null; };

export async function openOutgoingForm(ctx, { doc = null, values = {} } = {}) {
  const m = await meta();
  let inOpts = [];
  try { inOpts = await api.get('/docs/incoming/options'); } catch (_) { /* bỏ qua */ }
  const outTypes = m.types.filter((t) => t.scope === 'all');
  const myDept = store.me.department_id;
  const v0 = doc ? { ...doc } : (() => {
    const type = values.type_code || 'CV';
    const tl = typeOf(m, type).tl;
    const head = headOf(myDept);
    return { type_code: type, dept_id: myDept, sign_mode: tl ? 'tl' : 'gd', signer_id: tl ? m.tlSignerIds[0] : m.directorId, reviewer_id: head && head !== store.me.id ? head : null,
      urgency: 'normal', secrecy: 'normal', copies: 1, recipients: '- Như trên;\n- Lưu: VT.', ...values };
  })();
  let last = { type_code: v0.type_code, sign_mode: v0.sign_mode, dept_id: v0.dept_id };
  const r = await formModal({
    title: doc ? 'Sửa dự thảo văn bản đi' : 'Soạn văn bản đi (dự thảo)', size: 'lg', values: v0, submitText: doc ? 'Lưu' : 'Lưu dự thảo',
    intro: html`<div class="small muted">Trưởng phòng HCTH được ký <b>TL. Giám đốc</b> 05 loại: giấy mời, giấy giới thiệu, sao y, thông báo kết luận chỉ đạo hằng tuần, giấy xác nhận. Văn bản khác do Giám đốc ký (hoặc Phó Giám đốc ký thay – KT.).</div>`,
    fields: [
      { name: 'type_code', label: 'Loại văn bản', type: 'select', required: true, options: outTypes.map((t) => ({ value: t.code, label: `${t.name}${t.abbr ? ` (${t.abbr})` : ''}${t.tl ? ' – TL. được' : ''}` })) },
      { name: 'dept_id', label: 'Phòng soạn thảo', type: 'department', required: true },
      { name: 'symprev', type: 'html', html: html`<div class="small">Ký hiệu khi cấp số: <b data-symprev></b></div>` },
      { name: 'summary', label: 'Trích yếu nội dung', type: 'textarea', rows: 2, required: true, full: true, placeholder: 'VD: V/v báo cáo tiến độ giải ngân vốn đầu tư công năm 2026' },
      { name: 'sign_mode', label: 'Hình thức ký', type: 'select', required: true, options: Object.entries(m.signModes).map(([value, label]) => ({ value, label })) },
      { name: 'signer_id', label: 'Người ký', type: 'user', required: true },
      { name: 'reviewer_id', label: 'Người ký nháy (trưởng phòng soạn thảo)', type: 'user', help: 'Để trống nếu người soạn là trưởng phòng hoặc trùng người ký' },
      { name: 'copies', label: 'Số bản phát hành', type: 'number', min: 1 },
      { name: 'recipients', label: 'Nơi nhận', type: 'textarea', rows: 3, full: true },
      { name: 'internal_dept_ids', label: 'Nơi nhận nội bộ – phòng (thông báo khi phát hành)', type: 'checks', options: deptOpts(true) },
      { name: 'internal_user_ids', label: 'Nơi nhận nội bộ – cá nhân', type: 'users' },
      { name: 'urgency', label: 'Độ khẩn', type: 'select', required: true, options: Object.entries(m.urgency).map(([value, label]) => ({ value, label })) },
      { name: 'secrecy', label: 'Độ mật', type: 'select', required: true, options: Object.entries(m.secrecy).map(([value, label]) => ({ value, label })) },
      { name: 'reply_to_incoming_id', label: 'Trả lời văn bản đến', type: 'select', numeric: true, full: true, options: inOpts.map((o) => ({ value: o.id, label: o.label })), placeholder: '— Không —' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      !doc ? { name: 'file_ids', label: 'Tệp dự thảo (bắt buộc trước khi trình)', type: 'files' } : null,
      !doc ? { name: 'submit', label: 'Trình ngay', type: 'checkbox', checkLabel: 'Trình ký nháy / ký ngay sau khi lưu' } : null,
    ].filter(Boolean),
    onChange: (v, form) => {
      const sel = (n) => $(`[name=${n}]`, form.container);
      if (v.type_code !== last.type_code) {
        const tl = typeOf(m, v.type_code).tl;
        sel('sign_mode').value = tl ? 'tl' : 'gd';
        v.sign_mode = sel('sign_mode').value;
      }
      if (v.sign_mode !== last.sign_mode || v.type_code !== last.type_code) {
        const s = v.sign_mode === 'tl' ? m.tlSignerIds[0] : v.sign_mode === 'kt' ? (m.deputyIds.includes(v.signer_id) ? v.signer_id : m.deputyIds[0]) : m.directorId;
        if (s) form.widgets.signer_id.setValue(s);
      }
      if (v.dept_id !== last.dept_id) {
        const h = headOf(v.dept_id);
        form.widgets.reviewer_id.setValue(h && h !== store.me.id ? h : null);
      }
      last = { type_code: v.type_code, sign_mode: v.sign_mode, dept_id: v.dept_id };
      const sp = $('[data-symprev]', form.container);
      if (sp) sp.textContent = symbolPreview(m, v.type_code, v.dept_id);
    },
    onSubmit: async (v) => {
      const body = { ...v, internal_dept_ids: nums(v.internal_dept_ids) };
      delete body.symprev;
      if (doc) { await api.put(`/docs/outgoing/${doc.id}`, body); return { id: doc.id }; }
      return api.post('/docs/outgoing', body);
    },
  });
  if (r && r.id) {
    if (r.submit_error) toast(`Đã lưu dự thảo nhưng chưa trình được: ${r.submit_error}`, 'warning', 7000);
    else toast(doc ? 'Đã lưu' : (r.status && r.status !== 'draft' ? 'Đã lưu và trình' : 'Đã lưu dự thảo'), 'success');
    ctx.navigate(`/docs/outgoing/${r.id}`);
  }
}

async function outgoingPage(el, ctx) {
  ctx.setTitle('Văn bản đi');
  const m = await meta(true);
  const q = ctx.query;
  const scope = q.scope || 'all';
  const year = q.year ?? String(new Date().getFullYear());
  const filter = { scope: scope === 'all' ? '' : scope, year: ['todo', 'issue'].includes(scope) ? '' : year, status: q.status || '', q: q.q, type_code: q.type_code, dept_id: q.dept_id };
  const [counts, rows] = await Promise.all([api.get('/docs/outgoing/counts'), api.get('/docs/outgoing', filter)]);
  const link = (patch) => `#/docs/outgoing${qs({ ...q, ...patch })}`;
  const scopes = [
    { key: 'todo', label: 'Chờ tôi xử lý', count: counts.todo, hot: true },
    { key: 'mine', label: 'Tôi soạn', count: counts.mine },
    m.perms.issue ? { key: 'issue', label: 'Chờ cấp số, phát hành', count: counts.issue, hot: true } : null,
    { key: 'received', label: 'Gửi đến tôi/phòng tôi', count: counts.received },
    { key: 'all', label: 'Tất cả được xem' },
  ].filter(Boolean);
  el.innerHTML = String(html`${shell(m, 'outgoing', { actions: html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Soạn văn bản đi</button>` })}
    <div class="filters"><div class="btn-group">${scopes.map((s) => html`<a class="btn sm ${s.key === scope ? 'active' : ''}" href="${link({ scope: s.key })}">${s.label}${s.count ? html` <span class="badge ${s.hot ? 'red' : 'gray'}">${s.count}</span>` : ''}</a>`)}</div></div>
    <div class="filters">
      <input type="search" placeholder="Tìm trích yếu, số ký hiệu, nơi nhận…" value="${q.q || ''}" data-f="q">
      <select data-f="year">${opt('', 'Mọi năm', filter.year)}${years().map((y) => opt(y, `Năm ${y}`, filter.year))}</select>
      <select data-f="status">${opt('', 'Mọi trạng thái', filter.status)}${opt('open', 'Chưa phát hành', filter.status)}${Object.entries(m.outStatus).map(([k, l]) => opt(k, l, filter.status))}</select>
      <select data-f="type_code">${opt('', 'Mọi loại', q.type_code)}${m.types.filter((t) => t.scope === 'all').map((t) => opt(t.code, t.name, q.type_code))}</select>
      <select data-f="dept_id">${opt('', 'Mọi phòng soạn thảo', q.dept_id)}${store.depts.map((x) => opt(x.id, x.name, q.dept_id))}</select>
      <div class="ml-auto row"><span class="small muted">${rows.length} văn bản</span><button class="btn sm" data-act="csv" title="Xuất Excel (CSV)">${icon('download', 'sm')}</button></div>
    </div>
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Số, ký hiệu</th><th>Ngày ban hành</th><th>Loại</th><th>Trích yếu</th><th>Phòng soạn</th><th>Người ký</th><th>Trạng thái</th></tr></thead>
      <tbody>${rows.map((d) => html`<tr class="clickable" data-id="${d.id}">
        <td class="nowrap bold">${d.symbol || html`<span class="muted">Chưa cấp số</span>`}</td><td class="nowrap">${fmtDate(d.issued_date) || '—'}</td>
        <td class="small">${d.type_name}</td>
        <td><div>${isSecret(d) ? html`${icon('lock', 'sm')} ` : ''}${d.summary}</div><div class="small muted">Soạn: ${d.drafter_name || ''}${d.reply_to_label ? `, Trả lời VB đến ${d.reply_to_label}` : ''}${d.urgency !== 'normal' ? html`, ${badge(m.urgency[d.urgency], URG_COLOR[d.urgency])}` : ''}</div></td>
        <td class="small">${d.dept_name || ''}</td>
        <td class="small">${d.sign_mode !== 'gd' ? html`<span class="muted">${d.sign_mode === 'tl' ? 'TL.' : 'KT.'}</span> ` : ''}${d.signer_name || ''}</td>
        <td>${statusBadge(mapOf(m.outStatus, OUT_COLOR), d.status)}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Không có văn bản đi', 'send')}</div>`}`);
  bindShell(el, ctx);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => {
    const patch = {};
    $$('[data-f]', el).forEach((x) => { patch[x.dataset.f] = x.value; });
    ctx.setQuery({ ...patch, scope }, { replace: true });
  }));
  on(el, 'click', '[data-id]', (e, t) => ctx.navigate(`/docs/outgoing/${t.dataset.id}`));
  on(el, 'click', '[data-act=csv]', () => download(`/api/docs/outgoing${qs({ ...filter, format: 'csv' })}`));
  on(el, 'click', '[data-act=new]', () => openOutgoingForm(ctx));
  if (q.new === '1') {
    history.replaceState(null, '', link({ new: '', reply: '' }));
    openOutgoingForm(ctx, { values: q.reply ? { reply_to_incoming_id: Number(q.reply) } : {} });
  }
}

function outSteps(d) {
  const steps = [['draft', 'Dự thảo'], d.reviewer_id ? ['reviewing', 'Ký nháy'] : null, ['signing', 'Ký'], ['signed', 'Cấp số'], ['issued', 'Phát hành']].filter(Boolean);
  const idx = { draft: 0, returned: 0, reviewing: 1, signing: d.reviewer_id ? 2 : 1, signed: d.reviewer_id ? (d.number ? 4 : 3) : (d.number ? 3 : 2), issued: 99 };
  const cur = idx[d.status];
  const rejectedAt = d.status === 'returned' ? d.returned_step : null;
  return html`<div class="steps">${steps.map(([k, l], i) => {
    const cls = rejectedAt === k ? 'rejected' : i < cur ? 'done' : i === cur ? 'current' : '';
    return html`<div class="step ${cls}"><span class="n">${cls === 'done' ? '✓' : cls === 'rejected' ? '!' : i + 1}</span>${l}</div>`;
  })}</div>`;
}

/** Ký điện tử nội bộ (module esign): nút “Trình ký điện tử” cho tệp PDF của dự thảo / văn bản đang trình ký. */
async function mountEsignBlock(host, d) {
  if (!host || !store.hasModule('esign') || !store.can('esign.use')) return;
  const canStart = ['draft', 'returned', 'reviewing', 'signing'].includes(d.status);
  let files = []; let flows = [];
  try {
    [files, flows] = await Promise.all([
      api.get('/files', { entity: 'doc_outgoing', entity_id: d.id }),
      api.get('/esign/by-source', { source_type: 'doc_outgoing', source_id: d.id }).catch(() => []),
    ]);
  } catch (_) { return; }
  const pdfs = canStart ? files.filter((f) => f.mime === 'application/pdf' || /\.pdf$/i.test(f.original_name)) : [];
  host.hidden = !pdfs.length && !flows.length;
  const ES = { pending: ['Chờ ký', 'orange'], completed: ['Hoàn thành', 'green'], rejected: ['Đã từ chối', 'red'], voided: ['Đã vô hiệu', 'gray'] };
  host.innerHTML = String(html`<div class="bold mb">${icon('edit', 'sm')} Ký điện tử nội bộ</div>
    ${pdfs.map((f) => html`<div class="file-row">${icon('paperclip', 'sm')}<span class="name">${f.original_name}</span>
      <button class="btn xs primary" data-esign-file="${f.id}" title="Trình ký điện tử tệp PDF này">${icon('send', 'sm')} Trình ký điện tử</button></div>`)}
    ${flows.map((x) => html`<div class="small mt"><a href="#/esign/${x.id}">${x.code}</a> ${statusBadge(ES, x.status)} <span class="muted">${x.done_count}/${x.signer_count} người đã ký</span></div>`)}
    <div class="small muted mt">Chữ ký điện tử nội bộ — không thay thế chữ ký số CA (MISA eSign) trên văn bản phát hành.</div>`);
  host._esignFiles = files;
  if (host.dataset.bound) return;
  host.dataset.bound = '1';
  on(host, 'click', '[data-esign-file]', async (e, b) => {
    const f = (host._esignFiles || []).find((x) => String(x.id) === b.dataset.esignFile) || {};
    try {
      const { openSignFlow } = await import('./esign.js');
      const label = d.symbol ? `Văn bản đi số ${d.symbol}` : `Dự thảo ${String(d.type_name || '').toLowerCase()} #${d.id}`;
      const r = await openSignFlow({ fileId: Number(b.dataset.esignFile), fileName: f.original_name, title: `${label}: ${d.summary}`.slice(0, 300), sourceType: 'doc_outgoing', sourceId: d.id });
      if (r && r.id) mountEsignBlock(host, d);
    } catch (err) { toastError(err); }
  });
}

async function outgoingDetail(el, ctx) {
  const [m, d] = await Promise.all([meta(), api.get(`/docs/outgoing/${ctx.params.id}`)]);
  ctx.setTitle(d.symbol ? `Văn bản đi ${d.symbol}` : `Dự thảo #${d.id}`);
  const p = d.perm;
  const reload = () => ctx.navigate(`/docs/outgoing/${d.id}`);
  const act = async (fn, ok) => { try { await fn(); if (ok) toast(ok, 'success'); reload(); } catch (e) { toastError(e); } };
  const actions = [
    p.submit ? html`<button class="btn primary" data-act="submit">${icon('send', 'sm')} ${d.reviewer_id ? 'Trình ký nháy' : 'Trình ký'}</button>` : '',
    p.review ? html`<button class="btn success" data-act="review">${icon('check', 'sm')} Ký nháy, trình ký</button>` : '',
    p.sign ? html`<button class="btn success" data-act="sign">${icon('edit', 'sm')} Ký duyệt</button>` : '',
    p.number ? html`<button class="btn" data-act="number">${icon('hash', 'sm')} Cấp số</button>` : '',
    p.issue ? html`<button class="btn primary" data-act="issue">${icon('send', 'sm')} ${d.number ? 'Phát hành' : 'Cấp số & phát hành'}</button>` : '',
    p.returnBack ? html`<button class="btn warning" data-act="return">${icon('undo', 'sm')} Trả lại</button>` : '',
    html`<button class="btn ghost" data-act="more">${icon('more')}</button>`,
  ];
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/docs/outgoing">Văn bản đi</a>`,
    title: d.symbol ? html`Văn bản đi số ${d.symbol}` : html`Dự thảo ${d.type_name.toLowerCase()} #${d.id}`,
    sub: html`${d.dept_name || ''}, Người soạn ${d.drafter_name || ''}`, actions,
  })}
  <div class="card card-body mb">${outSteps(d)}</div>
  ${d.status === 'returned' && d.return_reason ? html`<div class="card card-body mb" style="border-left:4px solid var(--danger)">${icon('undo', 'sm')} <b>Bị trả lại</b> bởi ${userName(d.returned_by)} lúc ${fmtDateTime(d.returned_at)}: ${d.return_reason}</div>` : ''}
  <div class="grid side"><div class="stack">
    <div class="card card-body">
      <div class="row wrap mb">${docBadges(m, d, 'out')}</div>
      <div class="detail-grid">
        <div class="k">Số, ký hiệu</div><div class="bold">${d.symbol || html`<span class="muted">Chưa cấp số — dự kiến ${d.preview_symbol || ''}</span>`}</div>
        <div class="k">Ngày ban hành</div><div>${fmtDate(d.issued_date) || '—'}</div>
        <div class="k">Loại văn bản</div><div>${d.type_name}${d.type_abbr ? ` (${d.type_abbr})` : ''}</div>
        <div class="k">Trích yếu</div><div class="bold pre">${d.summary}</div>
        <div class="k">Phòng soạn thảo</div><div>${d.dept_name || '—'}</div>
        <div class="k">Người soạn</div><div>${userCell(d.drafter_id)}</div>
        <div class="k">Người ký nháy</div><div>${d.reviewer_id ? html`${userCell(d.reviewer_id)}${d.reviewed_at ? html` <span class="small text-success">✓ ${fmtDateTime(d.reviewed_at)}</span>` : ''}${d.review_note ? html`<div class="small muted">${d.review_note}</div>` : ''}` : html`<span class="muted">Không qua ký nháy</span>`}</div>
        <div class="k">Người ký</div><div>${userCell(d.signer_id)} <span class="small muted">${m.signModes[d.sign_mode]}</span>${d.signed_at ? html` <span class="small text-success">✓ ${fmtDateTime(d.signed_at)}</span>` : ''}${d.sign_note ? html`<div class="small muted">${d.sign_note}</div>` : ''}</div>
        <div class="k">Nơi nhận</div><div class="pre small">${d.recipients || '—'}</div>
        ${d.internal_dept_ids.length || d.internal_user_ids.length ? html`<div class="k">Nơi nhận nội bộ</div><div class="small">${d.internal_dept_ids.map((x) => (store.dept(x) || {}).name).filter(Boolean).join(', ')}${d.internal_user_ids.length ? html`<div>${d.internal_user_ids.map((u) => userName(u)).join(', ')}</div>` : ''}</div>` : ''}
        <div class="k">Số bản</div><div>${d.copies || '—'}</div>
        ${d.reply_to ? html`<div class="k">Trả lời văn bản đến</div><div>${d.reply_to.can_view ? html`<a href="#/docs/incoming/${d.reply_to.id}">Số đến ${d.reply_to.number}/${d.reply_to.year}</a>` : `Số đến ${d.reply_to.number}/${d.reply_to.year}`} – ${d.reply_to.symbol || ''} của ${d.reply_to.issuer}</div>` : ''}
        ${d.issued_at ? html`<div class="k">Phát hành</div><div>${fmtDateTime(d.issued_at)} – ${d.issued_by_name || ''}</div>` : ''}
        ${d.note ? html`<div class="k">Ghi chú</div><div class="pre">${d.note}</div>` : ''}
      </div>
    </div>
    ${versionsCard(d.versions)}
    <div class="card card-body" data-comments></div>
  </div>
  <div class="stack">
    <div class="card card-body" data-signed></div>
    <div class="card card-body" data-files></div>
    ${d.status === 'issued' ? archiveCard('out', d, true) : ''}
    <div class="card card-body" data-esign hidden></div>
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử</h3></div><div class="card-body" style="max-height:480px;overflow:auto">${historyTimeline(d.history)}</div></div>
  </div></div>`);
  mountComments($('[data-comments]', el), { entity: 'doc_outgoing', entityId: d.id });
  mountAttachments($('[data-files]', el), { entity: 'doc_outgoing', entityId: d.id, canUpload: p.uploadDraft, title: 'Tệp dự thảo, tài liệu kèm theo', onChange: () => mountEsignBlock($('[data-esign]', el), d) });
  mountAttachments($('[data-signed]', el), { entity: 'doc_outgoing_signed', entityId: d.id, canUpload: p.uploadSigned, title: 'Bản đã ký (phát hành)' });
  mountEsignBlock($('[data-esign]', el), d);

  on(el, 'click', '[data-act=submit]', async () => {
    if (await confirmDialog(d.reviewer_id ? `Trình ${userName(d.reviewer_id)} ký nháy?` : `Trình ${userName(d.signer_id)} ký?`)) act(() => api.post(`/docs/outgoing/${d.id}/submit`), 'Đã trình');
  });
  on(el, 'click', '[data-act=review]', async () => {
    const note = await promptDialog({ title: 'Ký nháy', label: 'Ý kiến (không bắt buộc)', multiline: true, okText: 'Ký nháy, trình ký' });
    if (note !== null) act(() => api.post(`/docs/outgoing/${d.id}/review`, { note }), 'Đã ký nháy');
  });
  on(el, 'click', '[data-act=sign]', async () => {
    const r = await formModal({
      title: 'Ký duyệt văn bản', size: 'sm',
      fields: [{ name: 'note', label: 'Ý kiến (không bắt buộc)', type: 'textarea', rows: 2, full: true }, { name: 'file_ids', label: 'Bản đã ký số (nếu ký số)', type: 'files' }],
      submitText: 'Ký duyệt', onSubmit: (v) => api.post(`/docs/outgoing/${d.id}/sign`, v),
    });
    if (r) { toast('Đã ký — chuyển văn thư cấp số, phát hành', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=return]', async () => {
    const reason = await promptDialog({ title: 'Trả lại văn bản', label: 'Lý do trả lại / yêu cầu chỉnh sửa', required: true, multiline: true, okText: 'Trả lại' });
    if (reason) act(() => api.post(`/docs/outgoing/${d.id}/return`, { reason }), 'Đã trả lại người soạn');
  });
  on(el, 'click', '[data-act=number]', async () => {
    const r = await formModal({
      title: 'Cấp số văn bản đi', size: 'sm', values: { issued_date: todayStr() }, submitText: 'Cấp số',
      intro: html`<div class="small muted">Số được cấp liên tiếp theo năm cho toàn cơ quan, duy nhất trong năm (Điều 15 NĐ 30/2020/NĐ-CP). Ký hiệu dự kiến: <b>${d.preview_symbol}</b></div>`,
      fields: [{ name: 'issued_date', label: 'Ngày ban hành', type: 'date', required: true, full: true }],
      onSubmit: (v) => api.post(`/docs/outgoing/${d.id}/number`, v),
    });
    if (r) { toast(`Đã cấp số ${r.symbol}`, 'success'); reload(); }
  });
  on(el, 'click', '[data-act=issue]', async () => {
    const r = await formModal({
      title: d.number ? `Phát hành văn bản ${d.symbol}` : 'Cấp số & phát hành văn bản', size: 'lg',
      values: { issued_date: todayStr(), copies: d.copies, recipients: d.recipients }, submitText: 'Phát hành',
      intro: html`<div class="small muted">Bắt buộc có bản văn bản đã ký (bản scan có dấu hoặc bản ký số). ${d.signed_count ? html`Đã có <b>${d.signed_count}</b> tệp bản đã ký.` : html`<b class="text-danger">Chưa có bản đã ký — tải lên bên dưới.</b>`}</div>`,
      fields: [
        !d.number ? { name: 'issued_date', label: 'Ngày ban hành', type: 'date', required: true } : null,
        { name: 'copies', label: 'Số bản', type: 'number', min: 1 },
        { name: 'recipients', label: 'Nơi nhận', type: 'textarea', rows: 3, full: true },
        { name: 'file_ids', label: 'Bản đã ký', type: 'files' },
      ].filter(Boolean),
      onSubmit: (v) => {
        if (!d.signed_count && !(v.file_ids || []).length) throw new Error('Vui lòng tải lên bản văn bản đã ký');
        return api.post(`/docs/outgoing/${d.id}/issue`, v);
      },
    });
    if (r) { toast(`Đã phát hành văn bản số ${r.symbol}`, 'success'); reload(); }
  });
  on(el, 'click', '[data-act=tofile]', () => addToFileDialog('out', d.id, reload));
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    p.amend ? { label: 'Sửa sau ban hành (nhập lý do)', icon: 'edit', onClick: () => amendOutgoingDialog(m, d, reload) } : null,
    p.edit ? { label: p.editFull ? 'Sửa dự thảo' : 'Sửa nơi nhận, số bản', icon: 'edit', onClick: async () => {
      if (p.editFull) { openOutgoingForm(ctx, { doc: d }); return; }
      const r = await formModal({ title: 'Sửa nơi nhận, số bản', values: d, fields: [{ name: 'copies', label: 'Số bản', type: 'number', min: 1 }, { name: 'recipients', label: 'Nơi nhận', type: 'textarea', rows: 3, full: true }, { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }],
        onSubmit: (v) => api.put(`/docs/outgoing/${d.id}`, v) });
      if (r) reload();
    } } : null,
    p.withdraw ? { label: 'Rút lại để chỉnh sửa', icon: 'undo', onClick: async () => { if (await confirmDialog('Rút lại dự thảo đang trình?')) act(() => api.post(`/docs/outgoing/${d.id}/withdraw`), 'Đã rút lại'); } } : null,
    { label: 'Sao chép liên kết', icon: 'link', onClick: () => { navigator.clipboard.writeText(`${location.origin}/#/docs/outgoing/${d.id}`); toast('Đã sao chép liên kết', 'success'); } },
    p.remove ? { sep: true } : null,
    p.remove ? { label: 'Xóa dự thảo', icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog('Xóa dự thảo này?', { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/docs/outgoing/${d.id}`); toast('Đã xóa', 'success'); ctx.navigate('/docs/outgoing'); } catch (err) { toastError(err); }
    } } : null,
  ]));
}

// =====================================================================================================
// SỔ VĂN BẢN (mẫu Phụ lục IV NĐ 30/2020/NĐ-CP)
// =====================================================================================================
const BOOKS = {
  incoming: { title: 'SỔ ĐĂNG KÝ VĂN BẢN ĐẾN', label: 'Sổ đăng ký văn bản đến',
    cols: ['Ngày đến', 'Số đến', 'Tác giả', 'Số, ký hiệu văn bản', 'Ngày tháng văn bản', 'Tên loại và trích yếu nội dung văn bản', 'Đơn vị hoặc người nhận', 'Ngày chuyển', 'Ký nhận', 'Ghi chú'],
    row: (x) => [fmtDate(x.received_date), x.number, x.issuer, x.symbol || '', fmtDate(x.doc_date), x.type_summary, x.recipients, fmtDate(x.transfer_date), '', x.note],
    link: (x) => `/docs/incoming/${x.id}` },
  outgoing: { title: 'SỔ ĐĂNG KÝ VĂN BẢN ĐI', label: 'Sổ đăng ký văn bản đi',
    cols: ['Số, ký hiệu văn bản', 'Ngày tháng văn bản', 'Tên loại và trích yếu nội dung văn bản', 'Người ký', 'Nơi nhận văn bản', 'Đơn vị, người nhận bản lưu', 'Số lượng bản', 'Ngày chuyển', 'Ký nhận', 'Ghi chú'],
    row: (x) => [x.symbol, fmtDate(x.issued_date), x.type_summary, x.signer, x.recipients, x.archive, x.copies, fmtDate(x.transfer_date), '', x.note],
    link: (x) => `/docs/outgoing/${x.id}` },
  internal: { title: 'SỔ ĐĂNG KÝ VĂN BẢN NỘI BỘ', label: 'Sổ đăng ký văn bản nội bộ',
    cols: ['Số, ký hiệu văn bản', 'Ngày tháng văn bản', 'Tên loại và trích yếu nội dung văn bản', 'Người ký', 'Nơi nhận văn bản', 'Đơn vị, người nhận bản lưu', 'Số lượng bản', 'Ngày chuyển', 'Ký nhận', 'Ghi chú'],
    row: (x) => [x.symbol, fmtDate(x.issued_date), x.type_summary, x.signer, x.recipients, x.archive, x.copies, fmtDate(x.transfer_date), '', x.note],
    link: (x) => `/docs/internal/${x.id}` },
  tracking: { title: 'SỔ THEO DÕI GIẢI QUYẾT VĂN BẢN ĐẾN', label: 'Sổ theo dõi giải quyết văn bản đến',
    cols: ['Số đến', 'Tên loại, số, ký hiệu, ngày, tháng và tên cơ quan, tổ chức ban hành văn bản', 'Đơn vị hoặc người nhận', 'Thời hạn giải quyết', 'Tiến độ giải quyết', 'Số, ký hiệu văn bản trả lời', 'Ghi chú'],
    row: (x) => [x.number, x.doc_info, x.recipients, fmtDate(x.due_date), x.progress, x.reply_symbol, x.note],
    link: (x) => `/docs/incoming/${x.id}` },
};
async function registersPage(el, ctx) {
  ctx.setTitle('Sổ văn bản');
  const m = await meta();
  const q = ctx.query;
  const book = BOOKS[q.book] ? q.book : 'incoming';
  const y = new Date().getFullYear();
  const from = q.from || `${y}-01-01`;
  const to = q.to || todayStr();
  const bookId = book === 'internal' ? (q.book_id || '') : '';
  const data = await api.get(`/docs/registers/${book}`, { from, to, book_id: bookId });
  const B = BOOKS[book];
  const intBook = bookId ? (m.books || []).find((b) => String(b.id) === String(bookId)) : null;
  el.innerHTML = String(html`<div class="no-print">${shell(m, 'registers', { actions: html`<button class="btn" data-act="csv">${icon('download', 'sm')} Xuất Excel (CSV)</button><button class="btn" data-act="print">${icon('printer', 'sm')} In sổ</button>` })}
    <div class="filters"><select data-f="book">${Object.entries(BOOKS).map(([k, b]) => opt(k, b.label, book))}</select>
      ${book === 'internal' ? html`<select data-f="book_id">${opt('', 'Mọi sổ văn bản nội bộ', bookId)}${(m.books || []).map((b) => opt(b.id, b.name, bookId))}</select>` : ''}
      <label>Từ ngày <input type="date" value="${from}" data-f="from"></label><label>Đến ngày <input type="date" value="${to}" data-f="to"></label>
      <span class="small muted ml-auto">${data.rows.length} dòng, mẫu Phụ lục IV Nghị định 30/2020/NĐ-CP</span></div></div>
    <div class="print-only" style="text-align:center;margin-bottom:10px">
      <div>${String(store.meta.parentOrg || '').toUpperCase()}</div><div class="bold">${String(store.meta.orgName || '').toUpperCase()}</div>
      <h2 style="margin:14px 0 4px">${B.title}</h2>${intBook ? html`<div>${intBook.name}</div>` : ''}<div>Năm: ${from.slice(0, 4)}${to.slice(0, 4) !== from.slice(0, 4) ? `–${to.slice(0, 4)}` : ''}</div>
      <div><i>Từ ngày ${fmtDate(from)} đến ngày ${fmtDate(to)}</i></div></div>
    ${data.rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr>${B.cols.map((c) => html`<th style="white-space:normal">${c}</th>`)}</tr>
      <tr>${B.cols.map((c, i) => html`<th class="center">(${i + 1})</th>`)}</tr></thead>
      <tbody>${data.rows.map((x) => html`<tr class="clickable" data-link="${B.link(x)}">${B.row(x).map((v, i) => html`<td class="small ${i === 1 && book !== 'tracking' ? 'nowrap' : ''}">${v ?? ''}</td>`)}</tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Không có văn bản trong khoảng thời gian này', 'book')}</div>`}`);
  bindShell(el, ctx);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-link]', (e, t) => ctx.navigate(t.dataset.link));
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-act=csv]', () => download(`/api/docs/registers/${book}${qs({ from, to, book_id: bookId, format: 'csv' })}`));
}

// =====================================================================================================
// THỐNG KÊ
// =====================================================================================================
function bars(list, total) {
  if (!list.length) return html`<div class="muted small">Không có dữ liệu</div>`;
  const max = Math.max(...list.map((x) => x.count), 1);
  return html`${list.map((x) => html`<div class="bar-row"><span class="ellipsis" title="${x.label}">${x.label}</span>${progressBar((x.count / max) * 100)}<span class="num bold">${x.count}${total ? html` <span class="muted small">(${fmtNum((x.count / total) * 100, 0)}%)</span>` : ''}</span></div>`)}`;
}
async function statsPage(el, ctx) {
  ctx.setTitle('Thống kê văn bản');
  const m = await meta();
  const q = ctx.query;
  const y = new Date().getFullYear();
  const from = q.from || `${y}-01-01`;
  const to = q.to || todayStr();
  const s = await api.get('/docs/stats', { from, to });
  const I = s.incoming; const O = s.outgoing;
  el.innerHTML = String(html`${shell(m, 'stats', { actions: html`<button class="btn" data-act="print">${icon('printer', 'sm')} In</button>` })}
    <div class="filters"><label>Từ ngày <input type="date" value="${from}" data-f="from"></label><label>Đến ngày <input type="date" value="${to}" data-f="to"></label>
      <div class="btn-group">${[['Tháng này', `${todayStr().slice(0, 7)}-01`, todayStr()], ['Quý này', (() => { const d = new Date(); const qm = Math.floor(d.getMonth() / 3) * 3 + 1; return `${d.getFullYear()}-${String(qm).padStart(2, '0')}-01`; })(), todayStr()], ['Năm nay', `${y}-01-01`, todayStr()]]
        .map(([l, f, t]) => html`<button class="btn sm" data-range="${f}|${t}">${l}</button>`)}</div></div>
    <div class="grid c4 mb">
      <div class="card stat"><div class="ic">${icon('inbox')}</div><div><div class="val">${I.total}</div><div class="lbl">Văn bản đến trong kỳ</div></div></div>
      <div class="card stat tone-green"><div class="ic">${icon('send')}</div><div><div class="val">${O.total}</div><div class="lbl">Văn bản đi đã phát hành</div></div></div>
      <div class="card stat tone-cyan"><div class="ic">${icon('check')}</div><div><div class="val">${I.done}</div><div class="lbl">Văn bản đến đã xử lý (trễ hạn: ${I.done_late})</div></div></div>
      <div class="card stat tone-red"><div class="ic">${icon('alert')}</div><div><div class="val">${I.overdue}</div><div class="lbl">Quá hạn xử lý (đến trong kỳ, chưa xong)</div></div></div>
    </div>
    <div class="grid c2 mb">
      <div class="card"><div class="card-head"><h3>Văn bản đến theo loại</h3></div><div class="card-body">${bars(I.by_type, I.total)}</div></div>
      <div class="card"><div class="card-head"><h3>Văn bản đi theo loại</h3></div><div class="card-body">${bars(O.by_type, O.total)}</div></div>
      <div class="card"><div class="card-head"><h3>Văn bản đến theo phòng chủ trì xử lý</h3></div><div class="card-body">${bars(I.by_dept)}</div></div>
      <div class="card"><div class="card-head"><h3>Văn bản đi theo phòng soạn thảo</h3></div><div class="card-body">${bars(O.by_dept, O.total)}</div></div>
      <div class="card"><div class="card-head"><h3>Văn bản đến theo trạng thái</h3></div><div class="card-body">${bars(I.by_status, I.total)}</div></div>
      <div class="card"><div class="card-head"><h3>Cơ quan gửi nhiều nhất</h3></div><div class="card-body">${bars(I.by_issuer)}</div></div>
    </div>
    <div class="card"><div class="card-head">${icon('alert', 'sm')}<h3>Văn bản đến quá hạn xử lý (toàn bộ, đến ngày hôm nay)</h3><div class="actions"><span class="small muted">Văn bản đi đang chờ ký/cấp số: ${O.pending}</span></div></div>
      ${s.overdue_list.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Số đến</th><th>Số, ký hiệu – Cơ quan</th><th>Trích yếu</th><th>Chủ trì</th><th>Hạn xử lý</th><th class="num">Quá (ngày)</th></tr></thead>
        <tbody>${s.overdue_list.map((x) => html`<tr class="clickable" data-link="/docs/incoming/${x.id}"><td class="nowrap bold">${x.number}/${x.year}</td><td class="small">${x.symbol || ''} – ${x.issuer}</td><td>${x.summary}</td>
          <td class="small">${x.main_dept_name || x.main_user_name || html`<span class="muted">${m.inStatus[x.status]}</span>`}</td><td class="nowrap text-danger">${fmtDate(x.due_date)}</td><td class="num text-danger bold">${x.days}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card-body">${empty('Không có văn bản quá hạn', 'check')}</div>`}</div>`);
  bindShell(el, ctx);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-range]', (e, b) => { const [f, t] = b.dataset.range.split('|'); ctx.setQuery({ from: f, to: t }, { replace: true }); });
  on(el, 'click', '[data-link]', (e, t) => ctx.navigate(t.dataset.link));
  on(el, 'click', '[data-act=print]', () => window.print());
}

// ------------------------------------------------------------------ Cấu hình
async function settingsDialog(ctx) {
  const m = await meta(true);
  const s = await api.get('/docs/settings');
  const r = await formModal({
    title: 'Cấu hình văn bản', size: 'lg', values: { ...s, separateSeries: s.separateSeries || [] },
    intro: html`<div class="small muted">Ký hiệu văn bản đi: <b>&lt;số&gt;/&lt;viết tắt loại&gt;-${s.orgCode}-&lt;mã phòng soạn&gt;</b>; công văn: <b>&lt;số&gt;/${s.orgCode}-&lt;mã phòng&gt;</b>. Mặc định một dãy số chung theo năm cho toàn cơ quan.</div>`,
    fields: [
      { name: 'orgCode', label: 'Chữ viết tắt tên cơ quan', required: true },
      { name: 'tlDeptCode', label: 'Mã phòng có Trưởng phòng ký thừa lệnh (TL.)', required: true },
      { name: 'dueDays', label: 'Thời hạn xử lý mặc định (ngày làm việc)', type: 'number', min: 1, max: 60 },
      { name: 'secretSeries', label: 'Văn bản mật', type: 'checkbox', checkLabel: 'Cấp hệ thống số riêng cho văn bản mật (khoản 2 Điều 15 NĐ 30)' },
      { name: 'separateSeries', label: 'Loại văn bản dùng dãy số riêng (để trống = một dãy số chung)', type: 'checks', options: m.types.filter((t) => t.scope === 'all').map((t) => ({ value: t.code, label: t.name })) },
    ],
    onSubmit: (v) => api.put('/docs/settings', v),
  });
  if (r) { META = null; toast('Đã lưu cấu hình', 'success'); ctx.setQuery({}, { replace: true }); }
}

// =====================================================================================================
// DÙNG CHUNG: lịch sử sửa đổi sau ban hành, hồ sơ lưu trữ của văn bản
// =====================================================================================================
const INT_COLOR = { draft: 'gray', pending: 'orange', returned: 'red', issued: 'green' };
const ARC_COLOR = { open: 'blue', closed: 'orange', submitted: 'green' };
const KIND_LINK = { in: (id) => `/docs/incoming/${id}`, out: (id) => `/docs/outgoing/${id}`, internal: (id) => `/docs/internal/${id}` };
const twoCol = 'display:flex;flex-wrap:wrap;gap:18px;align-items:flex-start';
const retentionLabel = (f) => (f.retention_permanent ? 'Vĩnh viễn' : f.retention_years ? `${f.retention_years} năm` : '—');
/** Vị trí lưu: thêm chữ “Kho/kệ/hộp” nếu người nhập chưa ghi. */
const locPart = (w, v) => (v ? (String(v).toLowerCase().startsWith(w.toLowerCase()) ? String(v) : `${w} ${v}`) : '');
const locationLabel = (f) => [locPart('Kho', f.storage), locPart('kệ', f.shelf), locPart('hộp', f.box)].filter(Boolean).join(', ');

/** Thẻ "Lịch sử sửa đổi sau ban hành": mỗi lần sửa gồm lý do và bảng nội dung trước, sau khi sửa. */
function versionsCard(versions) {
  if (!versions || !versions.length) return '';
  return html`<div class="card"><div class="card-head">${icon('layers', 'sm')}<h3>Lịch sử sửa đổi sau ban hành (${versions.length} lần)</h3></div>
    <div class="card-body" style="max-height:560px;overflow:auto">${versions.map((v, i) => html`<div style="${i ? 'margin-top:14px;padding-top:14px;border-top:1px solid var(--line)' : ''}">
      <div class="row wrap"><b>Lần sửa ${versions.length - i}</b><span class="small muted">${fmtDateTime(v.created_at)}, ${v.user_name || ''}</span></div>
      <div class="small mt"><b>Lý do:</b> <span class="pre">${v.reason}</span></div>
      <div class="table-wrap mt"><table class="table"><thead><tr><th style="width:150px">Nội dung</th><th>Trước khi sửa</th><th>Sau khi sửa</th></tr></thead>
        <tbody>${(v.changes || []).map((c) => html`<tr><td class="small">${c.label}</td><td class="small pre">${c.before || html`<span class="muted">(trống)</span>`}</td><td class="small pre">${c.after || html`<span class="muted">(trống)</span>`}</td></tr>`)}</tbody></table></div>
    </div>`)}</div></div>`;
}

/** Thẻ hồ sơ lưu trữ chứa văn bản; nút “Đưa vào hồ sơ” (data-act=tofile) khi văn bản chưa thuộc hồ sơ nào. */
function archiveCard(kind, d, canAdd) {
  const f = d.archive_file;
  return html`<div class="card card-body"><div class="bold mb">${icon('archive', 'sm')} Hồ sơ lưu trữ</div>
    ${f ? html`<div>${f.can_view ? html`<a href="#/docs/archive/${f.id}">${f.code}</a>` : html`<b>${f.code}</b>`}: ${f.title}</div>
      <div class="small muted">Năm ${f.year}${META && META.archiveStatus ? `, ${META.archiveStatus[f.status] || ''}` : ''}</div>`
    : html`<div class="small muted mb">Văn bản chưa được đưa vào hồ sơ nào.</div>${canAdd ? html`<button class="btn sm" data-act="tofile">${icon('plus', 'sm')} Đưa vào hồ sơ</button>` : ''}`}</div>`;
}

/** Chọn hồ sơ đang lập (người dùng được thêm) để đưa văn bản vào. */
async function addToFileDialog(kind, docId, reload) {
  let info;
  try { info = await api.get('/docs/archive/by-doc', { kind, id: docId }); } catch (e) { toastError(e); return; }
  if (info.file) { toast(`Văn bản đã thuộc hồ sơ ${info.file.code}`, 'warning'); return; }
  if (!info.open_files.length) {
    if (await confirmDialog('Bạn chưa có hồ sơ đang lập nào để đưa văn bản vào. Lập hồ sơ mới?', { okText: 'Lập hồ sơ' })) {
      const r = await openFileForm(null);
      if (r && r.id) { try { await api.post(`/docs/archive/${r.id}/items`, { doc_kind: kind, doc_id: docId }); toast(`Đã đưa văn bản vào hồ sơ ${r.code}`, 'success'); reload(); } catch (e) { toastError(e); } }
    }
    return;
  }
  const r = await formModal({
    title: 'Đưa văn bản vào hồ sơ lưu trữ', size: 'sm', submitText: 'Đưa vào hồ sơ',
    fields: [
      { name: 'file_id', label: 'Hồ sơ', type: 'select', numeric: true, required: true, full: true, options: info.open_files.map((f) => ({ value: f.id, label: `${f.code} (${f.year}): ${f.title}` })) },
      { name: 'pages', label: 'Số tờ (để tính tờ số trong mục lục)', type: 'number', min: 1 },
      { name: 'note', label: 'Ghi chú', placeholder: 'VD: Bản chính, bản sao' },
    ],
    onSubmit: (v) => api.post(`/docs/archive/${v.file_id}/items`, { doc_kind: kind, doc_id: docId, pages: v.pages || null, note: v.note || null }),
  });
  if (r) { toast('Đã đưa văn bản vào hồ sơ', 'success'); reload(); }
}

/** Sửa văn bản đi sau phát hành: bắt buộc lý do, hệ thống lưu phiên bản cũ. */
async function amendOutgoingDialog(m, d, reload) {
  const r = await formModal({
    title: `Sửa văn bản ${d.symbol} sau ban hành`, size: 'lg', submitText: 'Lưu sửa đổi',
    intro: html`<div class="small muted">Số, ký hiệu không thay đổi. Nội dung cũ được lưu thành phiên bản trong “Lịch sử sửa đổi sau ban hành”; người soạn, người ký nhận thông báo.</div>`,
    values: { summary: d.summary, recipients: d.recipients, copies: d.copies, urgency: d.urgency, issued_date: d.issued_date, note: d.note, internal_dept_ids: d.internal_dept_ids, internal_user_ids: d.internal_user_ids },
    fields: [
      { name: 'reason', label: 'Lý do sửa đổi', type: 'textarea', rows: 2, required: true, full: true, placeholder: 'VD: Sai sót nơi nhận theo ý kiến của Giám đốc' },
      { name: 'summary', label: 'Trích yếu', type: 'textarea', rows: 2, required: true, full: true },
      { name: 'issued_date', label: 'Ngày ban hành', type: 'date', required: true },
      { name: 'copies', label: 'Số bản', type: 'number', min: 1 },
      { name: 'urgency', label: 'Độ khẩn', type: 'select', required: true, options: Object.entries(m.urgency).map(([value, label]) => ({ value, label })) },
      { name: 'recipients', label: 'Nơi nhận', type: 'textarea', rows: 3, full: true },
      { name: 'internal_dept_ids', label: 'Nơi nhận nội bộ – phòng', type: 'checks', options: deptOpts(true) },
      { name: 'internal_user_ids', label: 'Nơi nhận nội bộ – cá nhân', type: 'users' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      { name: 'file_ids', label: 'Bản đã ký bổ sung, thay thế (nếu có)', type: 'files' },
    ],
    onSubmit: (v) => api.post(`/docs/outgoing/${d.id}/amend`, { ...v, internal_dept_ids: nums(v.internal_dept_ids) }),
  });
  if (r) { toast(`Đã lưu sửa đổi (lần ${r.version})`, 'success'); reload(); }
}

// =====================================================================================================
// VĂN BẢN NỘI BỘ
// =====================================================================================================
const bookOf = (m, id) => (m.books || []).find((b) => String(b.id) === String(id)) || null;
const bookTypeList = (m, b) => {
  const out = m.types.filter((t) => t.scope === 'all');
  if (b && b.type_codes && b.type_codes.length) return out.filter((t) => b.type_codes.includes(t.code));
  // Sổ dùng cho mọi loại: bỏ các loại đã có sổ riêng
  const owned = new Set((m.books || []).filter((x) => x.active && (!b || x.id !== b.id)).flatMap((x) => x.type_codes || []));
  return out.filter((t) => !owned.has(t.code));
};
function intSymbolPreview(m, b, typeCode, deptId) {
  if (!b) return '';
  const t = typeOf(m, typeCode);
  const dp = store.dept(deptId);
  return `…/${[b.abbr || t.abbr || null, m.orgCode, b.dept_in_symbol && dp && dp.code ? dp.code : null, b.suffix || null].filter(Boolean).join('-')}`;
}

async function openInternalForm(ctx, doc = null, { bookId = null } = {}) {
  const m = await meta(true);
  const books = (m.books || []).filter((b) => b.active);
  if (!books.length) { toast('Chưa có sổ văn bản nội bộ nào đang sử dụng', 'warning'); return; }
  const b0 = bookOf(m, doc ? doc.book_id : bookId) || books[0];
  const myDept = store.me.department_id;
  const head = headOf(myDept);
  const values = doc
    ? { ...doc, recipient_dept_ids: doc.recipient_dept_ids, recipient_user_ids: doc.recipient_user_ids, require_confirm: !!doc.require_confirm }
    : { book_id: b0.id, type_code: (bookTypeList(m, b0)[0] || {}).code, dept_id: myDept, signer_id: head && head !== store.me.id ? head : null, urgency: 'normal', require_confirm: true, issued_date: todayStr() };
  let lastBook = String(values.book_id);
  const typeOptsHtml = (b, cur) => bookTypeList(m, b).map((t) => html`<option value="${t.code}" ${t.code === cur ? raw('selected') : ''}>${t.name}${t.abbr ? ` (${t.abbr})` : ''}</option>`);
  const r = await formModal({
    title: doc ? `Sửa ${doc.symbol ? `văn bản ${doc.symbol}` : 'dự thảo văn bản nội bộ'}` : 'Soạn văn bản nội bộ', size: 'lg', values, submitText: doc ? 'Lưu' : 'Lưu',
    intro: html`<div class="small muted">Văn bản nội bộ được cấp số theo sổ riêng (mỗi sổ một dãy số theo năm). Người soạn trình văn thư cấp số, ban hành; người nhận đọc và xác nhận đã đọc.</div>`,
    fields: [
      { name: 'book_id', label: 'Sổ văn bản', type: 'select', numeric: true, required: true, options: books.map((b) => ({ value: b.id, label: b.name })) },
      { name: 'type_code', label: 'Loại văn bản', type: 'select', required: true, options: bookTypeList(m, b0).map((t) => ({ value: t.code, label: `${t.name}${t.abbr ? ` (${t.abbr})` : ''}` })) },
      { name: 'dept_id', label: 'Đơn vị soạn thảo', type: 'department', required: true },
      { name: 'symprev', type: 'html', html: html`<div class="small">Ký hiệu khi cấp số: <b data-symprev></b></div>` },
      { name: 'summary', label: 'Trích yếu nội dung', type: 'textarea', rows: 2, required: true, full: true, placeholder: 'VD: Thông báo lịch trực Tết Nguyên đán' },
      { name: 'content', label: 'Nội dung (không bắt buộc nếu đính kèm tệp văn bản)', type: 'textarea', rows: 8, full: true },
      { name: 'signer_id', label: 'Người ký', type: 'user' },
      { name: 'urgency', label: 'Độ khẩn', type: 'select', required: true, options: Object.entries(m.urgency).map(([value, label]) => ({ value, label })) },
      { name: 'effective_date', label: 'Ngày hiệu lực', type: 'date' },
      { name: 'read_deadline', label: 'Hạn đọc', type: 'date', help: 'Quá hạn chưa đọc/xác nhận, hệ thống tự nhắc một lần' },
      { name: 'require_confirm', label: 'Xác nhận', type: 'checkbox', checkLabel: 'Yêu cầu người nhận xác nhận đã đọc' },
      { type: 'section', label: 'Nơi nhận (phòng và cá nhân)' },
      { name: 'recipient_dept_ids', label: 'Phòng nhận (toàn bộ nhân sự của phòng, tổ trực thuộc)', type: 'checks', options: deptOpts(true) },
      { name: 'recipient_user_ids', label: 'Cá nhân nhận', type: 'users' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      !doc ? { name: 'file_ids', label: 'Tệp văn bản (dự thảo, bản đã ký)', type: 'files' } : null,
      !doc && !m.perms.intIssue ? { name: 'submit', label: 'Trình', type: 'checkbox', checkLabel: 'Trình văn thư cấp số, ban hành ngay sau khi lưu' } : null,
      !doc && m.perms.intIssue ? { name: 'issue', label: 'Ban hành', type: 'checkbox', checkLabel: 'Cấp số và ban hành ngay (văn thư)' } : null,
      !doc && m.perms.intIssue ? { name: 'issued_date', label: 'Ngày ban hành', type: 'date' } : null,
    ].filter(Boolean),
    onChange: (v, form) => {
      const b = bookOf(m, v.book_id);
      if (String(v.book_id) !== lastBook) {
        lastBook = String(v.book_id);
        const sel = $('[name=type_code]', form.container);
        const list = bookTypeList(m, b);
        const cur = list.some((t) => t.code === v.type_code) ? v.type_code : (list[0] || {}).code;
        sel.innerHTML = String(html`${typeOptsHtml(b, cur)}`);
        v.type_code = cur;
      }
      form.show('issued_date', !!v.issue);
      const sp = $('[data-symprev]', form.container);
      if (sp) sp.textContent = intSymbolPreview(m, b, v.type_code, v.dept_id);
    },
    onSubmit: async (v) => {
      const body = { ...v, recipient_dept_ids: nums(v.recipient_dept_ids), recipient_user_ids: v.recipient_user_ids || [] };
      delete body.symprev;
      if (!body.recipient_dept_ids.length && !body.recipient_user_ids.length && (body.issue || body.submit)) throw new Error('Chọn nơi nhận (phòng hoặc cá nhân) trước khi trình, ban hành');
      if (doc) { await api.put(`/docs/internal/${doc.id}`, body); return { id: doc.id }; }
      return api.post('/docs/internal', body);
    },
  });
  if (r && r.id) {
    if (r.error) toast(`Đã lưu dự thảo nhưng chưa trình, ban hành được: ${r.error}`, 'warning', 7000);
    else toast(doc ? 'Đã lưu' : r.status === 'issued' ? `Đã ban hành văn bản số ${r.symbol}` : r.status === 'pending' ? 'Đã lưu và trình cấp số' : 'Đã lưu dự thảo', 'success');
    ctx.navigate(`/docs/internal/${r.id}`);
  }
}

/** Quản lý sổ văn bản nội bộ (văn thư). */
async function openBooksDialog(ctx) {
  const m = await meta(true);
  const outTypes = m.types.filter((t) => t.scope === 'all');
  const dlg = modal({ title: 'Sổ văn bản nội bộ', size: 'lg', body: loading(), footer: html`<button class="btn left" data-add>${icon('plus', 'sm')} Thêm sổ</button><button class="btn primary" data-close>Đóng</button>`,
    onClose: () => { META = null; ctx.setQuery({}, { replace: true }); } });
  let rows = [];
  const load = async () => {
    rows = await api.get('/docs/internal/books');
    dlg.body.innerHTML = String(html`<div class="small muted mb">Ký hiệu: &lt;số&gt;/&lt;viết tắt sổ hoặc loại&gt;-${m.orgCode}-&lt;mã phòng soạn&gt;-&lt;hậu tố&gt;. Hậu tố (mặc định NB) phân biệt văn bản nội bộ với văn bản đi; để trống thì hệ thống tự tránh trùng ký hiệu với văn bản đi.</div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Mã</th><th>Tên sổ</th><th>Loại văn bản</th><th>Ký hiệu mẫu</th><th class="num">Đã cấp số</th><th>Trạng thái</th><th></th></tr></thead>
      <tbody>${rows.map((b) => html`<tr><td class="bold">${b.code}</td><td>${b.name}</td><td class="small">${b.type_codes.length ? b.type_codes.map((c) => typeName(m, c)).join(', ') : 'Mọi loại'}</td>
        <td class="small nowrap">${intSymbolPreview(m, b, b.type_codes[0] || 'TB', store.me.department_id)}</td><td class="num">${b.issued_total ?? ''}</td>
        <td>${b.active ? badge('Đang dùng', 'green') : badge('Ngừng dùng', 'gray')}</td>
        <td class="nowrap"><button class="btn xs ghost" data-edit="${b.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-del="${b.id}" title="Xóa">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>`);
  };
  const edit = async (b) => {
    const r = await formModal({
      title: b ? `Sửa ${b.name}` : 'Thêm sổ văn bản nội bộ', size: 'lg',
      values: b ? { ...b, active: !!b.active, dept_in_symbol: !!b.dept_in_symbol } : { suffix: 'NB', dept_in_symbol: true, active: true, type_codes: [] },
      fields: [
        { name: 'code', label: 'Mã sổ', required: true, maxlength: 20, placeholder: 'VD: QDNS' },
        { name: 'name', label: 'Tên sổ', required: true, maxlength: 200 },
        { name: 'abbr', label: 'Viết tắt trong ký hiệu (để trống: theo loại văn bản)', maxlength: 20 },
        { name: 'suffix', label: 'Hậu tố ký hiệu', maxlength: 20 },
        { name: 'dept_in_symbol', label: 'Mã phòng', type: 'checkbox', checkLabel: 'Ghi mã phòng soạn thảo trong ký hiệu' },
        { name: 'active', label: 'Trạng thái', type: 'checkbox', checkLabel: 'Đang sử dụng' },
        { name: 'sort_order', label: 'Thứ tự', type: 'number', min: 0 },
        { name: 'type_codes', label: 'Loại văn bản dùng sổ này (để trống: mọi loại)', type: 'checks', options: outTypes.map((t) => ({ value: t.code, label: t.name })) },
        { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      ],
      onSubmit: (v) => (b ? api.put(`/docs/internal/books/${b.id}`, v) : api.post('/docs/internal/books', v)),
    });
    if (r) { toast('Đã lưu sổ', 'success'); load(); }
  };
  on(dlg.el, 'click', '[data-add]', () => edit(null));
  on(dlg.body, 'click', '[data-edit]', (e, t) => edit(rows.find((b) => String(b.id) === t.dataset.edit)));
  on(dlg.body, 'click', '[data-del]', async (e, t) => {
    const b = rows.find((x) => String(x.id) === t.dataset.del);
    if (!(await confirmDialog(`Xóa ${b.name}? Chỉ xóa được sổ chưa có văn bản.`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/docs/internal/books/${b.id}`); toast('Đã xóa sổ', 'success'); load(); } catch (err) { toastError(err); }
  });
  load();
}

/** Cây thư mục bên trái: sổ, loại văn bản, năm. */
function internalTree(m, counts, q, link) {
  const item = (label, href, active, count, ic = 'book') => html`<li><a class="tree-item ${active ? 'active' : ''}" href="${href}">${icon(ic, 'sm')}<span class="ellipsis">${label}</span>${count ? html`<span class="ml-auto small muted">${count}</span>` : ''}</a></li>`;
  const total = Object.values(counts.books || {}).reduce((s, n) => s + n, 0);
  const types = Object.entries(counts.types || {}).sort((a, b) => b[1] - a[1]);
  const years = Object.keys(counts.years || {}).sort().reverse();
  return html`<div class="card" style="flex:0 0 260px;max-width:100%"><div class="card-head">${icon('layers', 'sm')}<h3>Cây thư mục</h3>
    ${m.perms.intIssue ? html`<div class="actions"><button class="btn xs ghost" data-act="books" title="Quản lý sổ">${icon('settings', 'sm')}</button></div>` : ''}</div>
    <div class="card-body" style="padding:10px 8px"><ul class="tree">
      ${item('Tất cả văn bản nội bộ', link({ book_id: '', type_code: '', year: '' }), !q.book_id && !q.type_code && !q.year, total, 'folder')}</ul>
      <div class="small muted" style="padding:10px 8px 4px">Sổ văn bản</div>
      <ul class="tree">${(m.books || []).map((b) => item(b.name, link({ book_id: b.id, type_code: '' }), String(q.book_id) === String(b.id), counts.books[b.id]))}</ul>
      ${types.length ? html`<div class="small muted" style="padding:10px 8px 4px">Loại văn bản</div>
        <ul class="tree">${types.map(([code, n]) => item(typeName(m, code) || code, link({ type_code: code, book_id: '' }), q.type_code === code, n, 'file-text'))}</ul>` : ''}
      ${years.length ? html`<div class="small muted" style="padding:10px 8px 4px">Năm</div>
        <ul class="tree">${years.map((y) => item(`Năm ${y}`, link({ year: y }), String(q.year) === String(y), counts.years[y], 'calendar'))}</ul>` : ''}
    </div></div>`;
}

async function internalPage(el, ctx) {
  ctx.setTitle('Văn bản nội bộ');
  const m = await meta(true);
  const q = ctx.query;
  const scope = q.scope || 'all';
  const filter = { scope: scope === 'all' ? '' : scope, book_id: q.book_id, type_code: q.type_code, year: q.year, status: q.status, q: q.q, dept_id: q.dept_id };
  const [counts, rows] = await Promise.all([api.get('/docs/internal/counts'), api.get('/docs/internal', filter)]);
  const link = (patch) => `#/docs/internal${qs({ ...q, ...patch })}`;
  const scopes = [
    { key: 'received', label: 'Gửi đến tôi', count: counts.scopes.received },
    { key: 'unread', label: 'Chưa đọc, chưa xác nhận', count: counts.scopes.unread, hot: true },
    { key: 'mine', label: 'Tôi soạn', count: counts.scopes.mine },
    m.perms.intIssue ? { key: 'issue', label: 'Chờ cấp số, ban hành', count: counts.scopes.issue, hot: true } : null,
    { key: 'all', label: 'Tất cả được xem' },
  ].filter(Boolean);
  const book = bookOf(m, q.book_id);
  el.innerHTML = String(html`${shell(m, 'internal', { actions: html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Soạn văn bản nội bộ</button>` })}
    <div style="${twoCol}">${internalTree(m, counts, q, link)}
    <div style="flex:1 1 600px;min-width:0">
      <div class="filters"><div class="btn-group">${scopes.map((s) => html`<a class="btn sm ${s.key === scope ? 'active' : ''}" href="${link({ scope: s.key })}">${s.label}${s.count ? html` <span class="badge ${s.hot ? 'red' : 'gray'}">${s.count}</span>` : ''}</a>`)}</div></div>
      <div class="filters">
        <input type="search" placeholder="Tìm trích yếu, số ký hiệu, nội dung…" value="${q.q || ''}" data-f="q">
        <select data-f="status">${opt('', 'Mọi trạng thái', q.status)}${opt('open', 'Chưa ban hành', q.status)}${Object.entries(m.intStatus).map(([k, l]) => opt(k, l, q.status))}</select>
        <select data-f="dept_id">${opt('', 'Mọi đơn vị soạn', q.dept_id)}${store.depts.map((x) => opt(x.id, x.name, q.dept_id))}</select>
        <div class="ml-auto row"><span class="small muted">${book ? `${book.name}, ` : ''}${rows.length} văn bản</span><button class="btn sm" data-act="csv" title="Xuất Excel (CSV)">${icon('download', 'sm')}</button></div>
      </div>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Số, ký hiệu</th><th>Ngày ban hành</th><th>Sổ, loại</th><th>Trích yếu</th><th>Đơn vị soạn</th><th>Đã đọc</th><th>Trạng thái</th></tr></thead>
        <tbody>${rows.map((d) => html`<tr class="clickable" data-id="${d.id}">
          <td class="nowrap bold">${d.symbol || html`<span class="muted">Chưa cấp số</span>`}</td><td class="nowrap">${fmtDate(d.issued_date) || '—'}</td>
          <td class="small">${d.book_name}<div class="muted">${d.type_name}</div></td>
          <td><div class="${d.my_pending ? 'bold' : ''}">${d.summary}</div><div class="small muted">Soạn: ${d.drafter_name || ''}${d.signer_name ? `, ký: ${d.signer_name}` : ''}${d.version > 1 ? `, đã sửa đổi ${d.version - 1} lần` : ''}</div>
            ${d.my_pending ? badge(d.require_confirm ? 'Chưa xác nhận đã đọc' : 'Chưa đọc', 'red') : ''}</td>
          <td class="small">${d.dept_name || ''}</td>
          <td class="small nowrap">${d.rec_total !== undefined && d.status === 'issued' ? html`${d.require_confirm ? d.rec_confirmed : d.rec_read}/${d.rec_total}<div style="width:80px">${progressBar(d.rec_total ? ((d.require_confirm ? d.rec_confirmed : d.rec_read) / d.rec_total) * 100 : 0, 'green')}</div>` : html`<span class="muted">—</span>`}</td>
          <td>${statusBadge(mapOf(m.intStatus, INT_COLOR), d.status)}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty(scope === 'unread' ? 'Không có văn bản nội bộ chưa đọc' : 'Không có văn bản nội bộ', 'file-text')}</div>`}
    </div></div>`);
  bindShell(el, ctx);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-id]', (e, t) => ctx.navigate(`/docs/internal/${t.dataset.id}`));
  on(el, 'click', '[data-act=csv]', () => download(`/api/docs/internal${qs({ ...filter, format: 'csv' })}`));
  on(el, 'click', '[data-act=new]', () => openInternalForm(ctx, null, { bookId: q.book_id }));
  on(el, 'click', '[data-act=books]', () => openBooksDialog(ctx));
  if (q.new === '1') { history.replaceState(null, '', link({ new: '' })); openInternalForm(ctx, null, { bookId: q.book_id }); }
}

function intSteps(d) {
  const steps = [['draft', 'Dự thảo'], ['pending', 'Trình cấp số'], ['issued', 'Cấp số, ban hành'], ['read', 'Người nhận đọc, xác nhận']];
  const cur = { draft: 0, returned: 0, pending: 1, issued: 3 }[d.status];
  return html`<div class="steps">${steps.map(([k, l], i) => {
    const cls = d.status === 'returned' && k === 'pending' ? 'rejected' : i < cur ? 'done' : i === cur ? 'current' : '';
    return html`<div class="step ${cls}"><span class="n">${i + 1}</span>${l}</div>`;
  })}</div>`;
}

async function openIntReads(d) {
  const s = await api.get(`/docs/internal/${d.id}/reads`);
  let filter = s.require_confirm ? 'unconfirmed' : 'unread';
  const dlg = modal({
    title: `Tình hình đọc văn bản ${d.symbol}`, size: 'lg', body: '',
    footer: html`<button class="btn left" data-remind>${icon('bell', 'sm')} Nhắc người chưa ${s.require_confirm ? 'xác nhận' : 'đọc'}</button><button class="btn primary" data-close>Đóng</button>`,
  });
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const render = () => {
    const rows = s.items.filter((u) => ({ all: true, read: !!u.read_at, unread: !u.read_at, confirmed: !!u.confirmed_at, unconfirmed: !u.confirmed_at }[filter]));
    const opts = [['all', 'Tất cả', s.total], ['read', 'Đã đọc', s.read], ['unread', 'Chưa đọc', s.total - s.read],
      s.require_confirm ? ['confirmed', 'Đã xác nhận', s.confirmed] : null, s.require_confirm ? ['unconfirmed', 'Chưa xác nhận', s.total - s.confirmed] : null].filter(Boolean);
    dlg.body.innerHTML = String(html`<div class="grid c2 mb">
        <div class="card card-body"><div class="small muted">Đã đọc</div><div class="row"><b style="font-size:20px">${s.read}/${s.total}</b>${progressBar(pct(s.read, s.total), 'green')}<span class="small">${pct(s.read, s.total)}%</span></div></div>
        ${s.require_confirm ? html`<div class="card card-body"><div class="small muted">Đã xác nhận đã đọc</div><div class="row"><b style="font-size:20px">${s.confirmed}/${s.total}</b>${progressBar(pct(s.confirmed, s.total), 'green')}<span class="small">${pct(s.confirmed, s.total)}%</span></div></div>` : html`<div></div>`}</div>
      ${s.read_deadline ? html`<div class="small muted mb">Hạn đọc: ${fmtDate(s.read_deadline)}</div>` : ''}
      <div class="btn-group mb">${opts.map(([k, l, n]) => html`<button class="btn sm ${filter === k ? 'active' : ''}" data-filter="${k}">${l} (${n})</button>`)}</div>
      ${rows.length ? html`<div class="table-wrap" style="max-height:50vh"><table class="table"><thead><tr><th>Họ và tên</th><th>Phòng</th><th>Đọc lúc</th>${s.require_confirm ? html`<th>Xác nhận lúc</th>` : ''}<th>Đã nhắc</th></tr></thead>
        <tbody>${rows.map((u) => html`<tr><td>${userCell(u.user_id)}</td><td class="small">${u.department_name || ''}</td>
          <td class="small">${u.read_at ? fmtDateTime(u.read_at) : html`<span class="muted">Chưa đọc</span>`}</td>
          ${s.require_confirm ? html`<td class="small">${u.confirmed_at ? html`<span class="text-success">${fmtDateTime(u.confirmed_at)}</span>` : html`<span class="text-danger">Chưa xác nhận</span>`}</td>` : ''}
          <td class="small">${u.remind_count ? `${u.remind_count} lần, gần nhất ${fmtDateTime(u.reminded_at)}` : ''}</td></tr>`)}</tbody></table></div>`
    : empty('Không có người nào', 'users')}`);
  };
  on(dlg.body, 'click', '[data-filter]', (e, t) => { filter = t.dataset.filter; render(); });
  on(dlg.el, 'click', '[data-remind]', async (e, b) => {
    b.disabled = true;
    try { const r = await api.post(`/docs/internal/${d.id}/remind`); toast(r.count ? `Đã nhắc ${r.count} người` : 'Không còn ai cần nhắc', 'success'); } catch (err) { toastError(err); b.disabled = false; }
  });
  render();
}

async function amendInternalDialog(m, d, reload) {
  const r = await formModal({
    title: `Sửa văn bản ${d.symbol} sau ban hành`, size: 'lg', submitText: 'Lưu sửa đổi',
    intro: html`<div class="small muted">Số, ký hiệu, sổ và loại văn bản không thay đổi. Nội dung cũ được lưu thành phiên bản trong “Lịch sử sửa đổi sau ban hành”. Người nhận bổ sung được gửi văn bản và theo dõi đọc như người nhận ban đầu.</div>`,
    values: { ...d, require_confirm: !!d.require_confirm, reconfirm: false, notify: true },
    fields: [
      { name: 'reason', label: 'Lý do sửa đổi', type: 'textarea', rows: 2, required: true, full: true },
      { name: 'summary', label: 'Trích yếu', type: 'textarea', rows: 2, required: true, full: true },
      { name: 'content', label: 'Nội dung', type: 'textarea', rows: 8, full: true },
      { name: 'issued_date', label: 'Ngày ban hành', type: 'date', required: true },
      { name: 'signer_id', label: 'Người ký', type: 'user' },
      { name: 'urgency', label: 'Độ khẩn', type: 'select', required: true, options: Object.entries(m.urgency).map(([value, label]) => ({ value, label })) },
      { name: 'effective_date', label: 'Ngày hiệu lực', type: 'date' },
      { name: 'read_deadline', label: 'Hạn đọc', type: 'date' },
      { name: 'require_confirm', label: 'Xác nhận', type: 'checkbox', checkLabel: 'Yêu cầu người nhận xác nhận đã đọc' },
      { name: 'recipient_dept_ids', label: 'Phòng nhận', type: 'checks', options: deptOpts(true) },
      { name: 'recipient_user_ids', label: 'Cá nhân nhận', type: 'users' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      { name: 'file_ids', label: 'Tệp bổ sung, thay thế (nếu có)', type: 'files' },
      { name: 'notify', label: 'Thông báo', type: 'checkbox', checkLabel: 'Thông báo cho người nhận về việc sửa đổi' },
      { name: 'reconfirm', label: 'Xác nhận lại', type: 'checkbox', checkLabel: 'Yêu cầu mọi người nhận đọc và xác nhận lại từ đầu' },
    ],
    onSubmit: (v) => api.post(`/docs/internal/${d.id}/amend`, { ...v, recipient_dept_ids: nums(v.recipient_dept_ids), recipient_user_ids: v.recipient_user_ids || [] }),
  });
  if (r) { toast(`Đã lưu sửa đổi, văn bản hiện ở phiên bản ${r.version}`, 'success'); reload(); }
}

async function internalDetail(el, ctx) {
  const [m, d] = await Promise.all([meta(), api.get(`/docs/internal/${ctx.params.id}`)]);
  ctx.setTitle(d.symbol ? `Văn bản nội bộ ${d.symbol}` : `Dự thảo #${d.id}`);
  const p = d.perm;
  const reload = () => ctx.navigate(`/docs/internal/${d.id}`);
  const act = async (fn, ok) => { try { await fn(); if (ok) toast(ok, 'success'); reload(); } catch (e) { toastError(e); } };
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const recDepts = d.recipient_dept_ids.map((x) => (store.dept(x) || {}).name).filter(Boolean);
  const actions = [
    p.submit ? html`<button class="btn primary" data-act="submit">${icon('send', 'sm')} Trình cấp số, ban hành</button>` : '',
    p.issue ? html`<button class="btn primary" data-act="issue">${icon('hash', 'sm')} Cấp số, ban hành</button>` : '',
    p.returnBack ? html`<button class="btn warning" data-act="return">${icon('undo', 'sm')} Trả lại</button>` : '',
    p.confirm ? html`<button class="btn success" data-act="confirm">${icon('check', 'sm')} Xác nhận đã đọc</button>` : '',
    p.track ? html`<button class="btn" data-act="reads">${icon('eye', 'sm')} Tình hình đọc</button>` : '',
    html`<button class="btn ghost" data-act="more">${icon('more')}</button>`,
  ];
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/docs/internal">Văn bản nội bộ</a> › <a href="#/docs/internal?book_id=${d.book_id}">${d.book_name}</a>`,
    title: d.symbol ? html`Văn bản nội bộ số ${d.symbol}` : html`Dự thảo ${d.type_name.toLowerCase()} #${d.id}`,
    sub: html`${d.dept_name || ''}, người soạn ${d.drafter_name || ''}${d.version > 1 ? `, phiên bản ${d.version}` : ''}`, actions,
  })}
  <div class="card card-body mb">${intSteps(d)}</div>
  ${d.status === 'returned' && d.return_reason ? html`<div class="card card-body mb" style="border-left:4px solid var(--danger)">${icon('undo', 'sm')} <b>Bị trả lại</b> lúc ${fmtDateTime(d.returned_at)}: ${d.return_reason}</div>` : ''}
  ${d.my_read && d.status === 'issued' ? html`<div class="card card-body mb row" style="border-left:4px solid ${d.my_read.confirmed_at || !d.require_confirm ? 'var(--success)' : 'var(--danger)'}">
    ${icon(d.my_read.confirmed_at || !d.require_confirm ? 'check' : 'alert', 'sm')}
    <span>${d.require_confirm ? (d.my_read.confirmed_at ? `Bạn đã xác nhận đã đọc lúc ${fmtDateTime(d.my_read.confirmed_at)}.` : `Văn bản gửi đến bạn, yêu cầu xác nhận đã đọc${d.read_deadline ? ` trước ngày ${fmtDate(d.read_deadline)}` : ''}.`) : `Văn bản gửi đến bạn, đã đọc lúc ${fmtDateTime(d.my_read.read_at)}.`}</span>
    ${p.confirm ? html`<button class="btn sm success ml-auto" data-act="confirm">Xác nhận đã đọc</button>` : ''}</div>` : ''}
  <div class="grid side"><div class="stack">
    <div class="card card-body">
      <div class="row wrap mb">${statusBadge(mapOf(m.intStatus, INT_COLOR), d.status)}${d.urgency !== 'normal' ? badge(m.urgency[d.urgency], URG_COLOR[d.urgency]) : ''}${d.require_confirm ? badge('Yêu cầu xác nhận đã đọc', 'violet') : ''}</div>
      <div class="detail-grid">
        <div class="k">Số, ký hiệu</div><div class="bold">${d.symbol || html`<span class="muted">Chưa cấp số — dự kiến ${intSymbolPreview(m, bookOf(m, d.book_id), d.type_code, d.dept_id)}</span>`}</div>
        <div class="k">Ngày ban hành</div><div>${fmtDate(d.issued_date) || '—'}</div>
        <div class="k">Sổ văn bản</div><div>${d.book_name}</div>
        <div class="k">Loại văn bản</div><div>${d.type_name}</div>
        <div class="k">Trích yếu</div><div class="bold pre">${d.summary}</div>
        <div class="k">Đơn vị soạn thảo</div><div>${d.dept_name || '—'}</div>
        <div class="k">Người soạn</div><div>${userCell(d.drafter_id)}</div>
        <div class="k">Người ký</div><div>${d.signer_id ? userCell(d.signer_id) : '—'}</div>
        ${d.effective_date ? html`<div class="k">Ngày hiệu lực</div><div>${fmtDate(d.effective_date)}</div>` : ''}
        ${d.read_deadline ? html`<div class="k">Hạn đọc</div><div>${fmtDate(d.read_deadline)}</div>` : ''}
        <div class="k">Nơi nhận</div><div class="small">${recDepts.length ? html`<div>${recDepts.join(', ')}</div>` : ''}${d.recipient_user_ids.length ? html`<div>${d.recipient_user_ids.map((u) => userName(u)).join(', ')}</div>` : ''}${!recDepts.length && !d.recipient_user_ids.length ? html`<span class="muted">Chưa chọn</span>` : ''}</div>
        ${d.issued_at ? html`<div class="k">Ban hành</div><div>${fmtDateTime(d.issued_at)}, ${d.issued_by_name || ''}</div>` : ''}
        ${d.note ? html`<div class="k">Ghi chú</div><div class="pre">${d.note}</div>` : ''}
      </div>
    </div>
    ${d.content ? html`<div class="card"><div class="card-head">${icon('file-text', 'sm')}<h3>Nội dung</h3></div><div class="card-body pre" style="line-height:1.6">${textToHtml(d.content)}</div></div>` : ''}
    ${versionsCard(d.versions)}
    <div class="card card-body" data-comments></div>
  </div>
  <div class="stack">
    ${p.track && d.rec_total !== undefined ? html`<div class="card"><div class="card-head">${icon('eye', 'sm')}<h3>Tình hình đọc</h3><div class="actions"><button class="btn xs" data-act="reads">Chi tiết</button></div></div>
      <div class="card-body"><div class="small muted">Đã đọc ${d.rec_read}/${d.rec_total} người nhận</div>
        <div class="row mb">${progressBar(pct(d.rec_read, d.rec_total), 'green')}<b class="small">${pct(d.rec_read, d.rec_total)}%</b></div>
        ${d.require_confirm ? html`<div class="small muted">Đã xác nhận ${d.rec_confirmed}/${d.rec_total}</div>
        <div class="row">${progressBar(pct(d.rec_confirmed, d.rec_total), d.rec_confirmed < d.rec_total ? 'red' : 'green')}<b class="small">${pct(d.rec_confirmed, d.rec_total)}%</b></div>` : ''}
        <button class="btn sm mt" data-act="remind">${icon('bell', 'sm')} Nhắc người chưa ${d.require_confirm ? 'xác nhận' : 'đọc'}</button></div></div>` : ''}
    <div class="card card-body" data-files></div>
    ${d.status === 'issued' ? archiveCard('internal', d, true) : ''}
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử</h3></div><div class="card-body" style="max-height:480px;overflow:auto">${historyTimeline(d.history)}</div></div>
  </div></div>`);
  mountComments($('[data-comments]', el), { entity: 'doc_internal', entityId: d.id });
  mountAttachments($('[data-files]', el), { entity: 'doc_internal', entityId: d.id, canUpload: p.upload, title: 'Tệp văn bản' });

  on(el, 'click', '[data-act=submit]', async () => { if (await confirmDialog('Trình văn thư cấp số, ban hành văn bản này?')) act(() => api.post(`/docs/internal/${d.id}/submit`), 'Đã trình'); });
  on(el, 'click', '[data-act=issue]', async () => {
    const b = bookOf(m, d.book_id);
    const r = await formModal({
      title: 'Cấp số, ban hành văn bản nội bộ', size: 'sm', values: { issued_date: todayStr() }, submitText: 'Cấp số, ban hành',
      intro: html`<div class="small muted">Số được cấp liên tiếp theo năm trong <b>${d.book_name}</b>. Ký hiệu dự kiến: <b>${intSymbolPreview(m, b, d.type_code, d.dept_id)}</b>. Văn bản được gửi tới nơi nhận ngay sau khi ban hành.</div>`,
      fields: [{ name: 'issued_date', label: 'Ngày ban hành', type: 'date', required: true, full: true }],
      onSubmit: (v) => api.post(`/docs/internal/${d.id}/issue`, v),
    });
    if (r) { toast(`Đã cấp số ${r.symbol}`, 'success'); reload(); }
  });
  on(el, 'click', '[data-act=return]', async () => {
    const reason = await promptDialog({ title: 'Trả lại văn bản', label: 'Lý do trả lại', required: true, multiline: true, okText: 'Trả lại' });
    if (reason) act(() => api.post(`/docs/internal/${d.id}/return`, { reason }), 'Đã trả lại người soạn');
  });
  on(el, 'click', '[data-act=confirm]', () => act(() => api.post(`/docs/internal/${d.id}/confirm`), 'Đã xác nhận đã đọc'));
  on(el, 'click', '[data-act=reads]', () => openIntReads(d).catch(toastError));
  on(el, 'click', '[data-act=remind]', async (e, b) => {
    b.disabled = true;
    try { const r = await api.post(`/docs/internal/${d.id}/remind`); toast(r.count ? `Đã nhắc ${r.count} người` : 'Không còn ai cần nhắc', 'success'); } catch (err) { toastError(err); b.disabled = false; }
  });
  on(el, 'click', '[data-act=tofile]', () => addToFileDialog('internal', d.id, reload));
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    p.edit ? { label: 'Sửa văn bản', icon: 'edit', onClick: () => openInternalForm(ctx, d) } : null,
    p.amend ? { label: 'Sửa sau ban hành (nhập lý do)', icon: 'edit', onClick: () => amendInternalDialog(m, d, reload) } : null,
    { label: 'Sao chép liên kết', icon: 'link', onClick: () => { navigator.clipboard.writeText(`${location.origin}/#/docs/internal/${d.id}`); toast('Đã sao chép liên kết', 'success'); } },
    p.remove ? { sep: true } : null,
    p.remove ? { label: 'Xóa dự thảo', icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog('Xóa dự thảo này?', { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/docs/internal/${d.id}`); toast('Đã xóa', 'success'); ctx.navigate('/docs/internal'); } catch (err) { toastError(err); }
    } } : null,
  ]));
}

// =====================================================================================================
// KHO LƯU TRỮ HỒ SƠ (Chương IV NĐ 30/2020/NĐ-CP)
// =====================================================================================================
async function openFileForm(f = null) {
  const m = await meta();
  const y = new Date().getFullYear();
  const values = f
    ? { ...f, retention_kind: f.retention_permanent ? 'permanent' : 'years', retention_years: f.retention_years ? String(f.retention_years) : '' }
    : { year: y, dept_id: store.me.department_id, owner_id: store.me.id, retention_kind: 'years', retention_years: '10' };
  const r = await formModal({
    title: f ? `Sửa hồ sơ ${f.code}` : 'Lập hồ sơ', size: 'lg', values, submitText: f ? 'Lưu' : 'Lập hồ sơ',
    intro: html`<div class="small muted">Hồ sơ gồm các văn bản liên quan về một vấn đề, sự việc (Điều 28 NĐ 30/2020/NĐ-CP). Mã hồ sơ để trống sẽ được cấp tự động theo đơn vị và năm.</div>`,
    fields: [
      { name: 'code', label: 'Mã hồ sơ (số và ký hiệu)', maxlength: 50, placeholder: 'Tự cấp nếu để trống' },
      { name: 'year', label: 'Năm hồ sơ', type: 'number', required: true, min: 1900, max: 2200 },
      { name: 'title', label: 'Tiêu đề hồ sơ', type: 'textarea', rows: 2, required: true, full: true, placeholder: 'VD: Hồ sơ bồi thường, hỗ trợ, tái định cư dự án …' },
      { name: 'dept_id', label: 'Đơn vị lập hồ sơ', type: 'department', required: true },
      m.perms.archive ? { name: 'owner_id', label: 'Người lập hồ sơ', type: 'user', required: true } : null,
      { name: 'retention_kind', label: 'Thời hạn bảo quản', type: 'radio', required: true, options: [{ value: 'permanent', label: 'Vĩnh viễn' }, { value: 'years', label: 'Có thời hạn' }] },
      { name: 'retention_years', label: 'Số năm bảo quản', type: 'select', options: m.retentionYears.map((n) => ({ value: String(n), label: `${n} năm` })) },
      { name: 'start_date', label: 'Ngày bắt đầu', type: 'date' },
      { name: 'end_date', label: 'Ngày kết thúc', type: 'date' },
      { name: 'sheets', label: 'Số tờ', type: 'number', min: 0, help: 'Để trống: tự tính khi đóng hồ sơ theo số tờ từng văn bản' },
      { type: 'section', label: 'Vị trí lưu' },
      { name: 'storage', label: 'Kho', maxlength: 100 }, { name: 'shelf', label: 'Kệ', maxlength: 100 }, { name: 'box', label: 'Hộp', maxlength: 100 },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ].filter(Boolean),
    onChange: (v, form) => form.show('retention_years', v.retention_kind === 'years'),
    onSubmit: (v) => {
      const body = { ...v, retention_permanent: v.retention_kind === 'permanent', retention_years: v.retention_kind === 'years' ? Number(v.retention_years) || null : null };
      delete body.retention_kind;
      if (!body.code) delete body.code;
      return f ? api.put(`/docs/archive/${f.id}`, body).then(() => ({ id: f.id, code: f.code })) : api.post('/docs/archive', body);
    },
  });
  if (r) toast(f ? 'Đã lưu hồ sơ' : `Đã lập hồ sơ ${r.code}`, 'success');
  return r;
}

function archiveTree(m, tree, q, link) {
  const item = (label, href, active, count, ic) => html`<li><a class="tree-item ${active ? 'active' : ''}" href="${href}">${icon(ic, 'sm')}<span class="ellipsis">${label}</span>${count ? html`<span class="ml-auto small muted">${count}</span>` : ''}</a></li>`;
  const total = tree.years.reduce((s, y) => s + y.total, 0);
  const none = !q.year && !q.status && !q.loans && !q.mine;
  return html`<div class="card" style="flex:0 0 260px;max-width:100%"><div class="card-head">${icon('archive', 'sm')}<h3>Kho lưu trữ</h3></div>
    <div class="card-body" style="padding:10px 8px"><ul class="tree">
      ${item('Tất cả hồ sơ', link({ year: '', status: '', loans: '', mine: '' }), none, total, 'folder')}
      ${item('Hồ sơ tôi lập', link({ mine: '1', loans: '', year: '', status: '' }), q.mine === '1', 0, 'user')}</ul>
      <div class="small muted" style="padding:10px 8px 4px">Theo năm</div>
      <ul class="tree">${tree.years.map((y) => html`${item(`Năm ${y.year}`, link({ year: y.year, status: '', loans: '', mine: '' }), String(q.year) === String(y.year) && !q.status, y.total, 'calendar')}
        ${String(q.year) === String(y.year) ? html`<ul>${Object.entries(m.archiveStatus).map(([k, l]) => (y[k] ? item(l, link({ year: y.year, status: k, loans: '' }), q.status === k, y[k], 'folder') : ''))}</ul>` : ''}`)}
        ${!tree.years.length ? html`<li class="small muted" style="padding:4px 8px">Chưa có hồ sơ</li>` : ''}</ul>
      <div class="small muted" style="padding:10px 8px 4px">Mượn – trả hồ sơ</div>
      <ul class="tree">${tree.can_manage ? html`${item('Đang cho mượn', link({ loans: 'borrowed', year: '', status: '', mine: '' }), q.loans === 'borrowed', tree.loans, 'clock')}
        ${item('Quá hạn chưa trả', link({ loans: 'overdue', year: '', status: '', mine: '' }), q.loans === 'overdue', tree.overdue, 'alert')}
        ${item('Đã trả', link({ loans: 'returned', year: '', status: '', mine: '' }), q.loans === 'returned', 0, 'check')}` : ''}
        ${item('Hồ sơ tôi mượn', link({ loans: 'mine', year: '', status: '', mine: '' }), q.loans === 'mine', 0, 'user')}</ul>
    </div></div>`;
}

async function archivePage(el, ctx) {
  ctx.setTitle('Kho lưu trữ hồ sơ');
  const m = await meta(true);
  const q = ctx.query;
  const loanMode = q.loans || '';
  const filter = { year: q.year, status: q.status, q: q.q, dept_id: q.dept_id, mine: q.mine };
  const [tree, rows] = await Promise.all([
    api.get('/docs/archive/tree'),
    loanMode ? api.get('/docs/archive/loans', { status: loanMode === 'mine' ? 'all' : loanMode, mine: loanMode === 'mine' ? '1' : '' }) : api.get('/docs/archive', filter),
  ]);
  const link = (patch) => `#/docs/archive${qs({ ...q, ...patch })}`;
  const loanTitle = { borrowed: 'Hồ sơ đang cho mượn', overdue: 'Hồ sơ mượn quá hạn chưa trả', returned: 'Hồ sơ đã trả', mine: 'Hồ sơ tôi mượn' }[loanMode];
  el.innerHTML = String(html`${shell(m, 'archive', { actions: html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Lập hồ sơ</button>` })}
    <div style="${twoCol}">${archiveTree(m, tree, q, link)}
    <div style="flex:1 1 600px;min-width:0">
    ${loanMode ? html`<h3>${loanTitle}</h3>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Hồ sơ</th><th>Người mượn</th><th>Mục đích</th><th>Ngày mượn</th><th>Hạn trả</th><th>Ngày trả</th><th>Trạng thái</th></tr></thead>
        <tbody>${rows.map((l) => html`<tr class="clickable" data-file="${l.file_id}"><td><b>${l.code}</b><div class="small muted">${l.title}</div></td><td>${userCell(l.borrower_id)}</td>
          <td class="small">${l.purpose || ''}</td><td class="nowrap">${fmtDate(l.borrowed_at)}</td>
          <td class="nowrap ${l.overdue ? 'text-danger bold' : ''}">${l.overdue ? html`${icon('alert', 'sm')} ` : ''}${fmtDate(l.due_date)}</td><td class="nowrap">${fmtDate(l.returned_at) || '—'}</td>
          <td>${l.overdue ? badge('Quá hạn', 'red') : statusBadge(mapOf(m.loanStatus, { borrowed: 'orange', returned: 'green' }), l.status)}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Không có phiếu mượn', 'archive')}</div>`}`
    : html`<div class="filters">
        <input type="search" placeholder="Tìm mã, tiêu đề hồ sơ, vị trí lưu…" value="${q.q || ''}" data-f="q">
        <select data-f="status">${opt('', 'Mọi trạng thái', q.status)}${Object.entries(m.archiveStatus).map(([k, l]) => opt(k, l, q.status))}</select>
        <select data-f="dept_id">${opt('', 'Mọi đơn vị lập', q.dept_id)}${store.depts.map((x) => opt(x.id, x.name, q.dept_id))}</select>
        <div class="ml-auto row"><span class="small muted">${rows.length} hồ sơ</span><button class="btn sm" data-act="csv" title="Xuất danh mục hồ sơ (CSV)">${icon('download', 'sm')}</button></div></div>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Mã hồ sơ</th><th>Tiêu đề hồ sơ</th><th>Năm</th><th>Đơn vị, người lập</th><th>Thời hạn bảo quản</th><th class="num">Văn bản</th><th>Vị trí lưu</th><th>Trạng thái</th></tr></thead>
        <tbody>${rows.map((f) => html`<tr class="clickable" data-file="${f.id}"><td class="nowrap bold">${f.code}</td><td>${f.title}</td><td>${f.year}</td>
          <td class="small">${f.dept_name}<div class="muted">${f.owner_name}</div></td><td class="small">${retentionLabel(f)}</td><td class="num">${f.item_count}</td>
          <td class="small">${locationLabel(f) || html`<span class="muted">—</span>`}</td>
          <td>${statusBadge(mapOf(m.archiveStatus, ARC_COLOR), f.status)}${f.loan ? html` ${badge(f.loan.overdue ? 'Mượn quá hạn' : 'Đang cho mượn', f.loan.overdue ? 'red' : 'orange')}` : ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Chưa có hồ sơ', 'archive')}</div>`}`}
    </div></div>`);
  bindShell(el, ctx);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-file]', (e, t) => ctx.navigate(`/docs/archive/${t.dataset.file}`));
  on(el, 'click', '[data-act=csv]', () => download(`/api/docs/archive${qs({ ...filter, format: 'csv' })}`));
  on(el, 'click', '[data-act=new]', async () => { const r = await openFileForm(null); if (r && r.id) ctx.navigate(`/docs/archive/${r.id}`); });
}

/** Hộp thoại tìm và thêm văn bản (đến, đi, nội bộ) vào hồ sơ. */
async function addDocsDialog(f, reload) {
  const m = await meta();
  const dlg = modal({
    title: `Thêm văn bản vào hồ sơ ${f.code}`, size: 'lg',
    body: html`<div class="filters"><select data-k>${Object.entries(m.docKinds).map(([k, l]) => opt(k, l, 'in'))}</select>
      <select data-y>${opt('', 'Mọi năm', '')}${years().map((y) => opt(y, `Năm ${y}`, ''))}</select>
      <input type="search" placeholder="Tìm số ký hiệu, trích yếu…" data-q style="flex:1"></div>
      <div data-list style="max-height:46vh;overflow:auto"></div>
      <div class="form-grid mt"><div class="field"><label class="lbl">Số tờ</label><input type="number" min="1" data-pages></div>
        <div class="field"><label class="lbl">Ghi chú</label><input type="text" data-note placeholder="VD: Bản chính"></div></div>`,
    footer: html`<button class="btn" data-close>Đóng</button><button class="btn primary" data-add>${icon('plus', 'sm')} Thêm vào hồ sơ</button>`,
    onClose: () => { if (added) reload(); },
  });
  let added = 0;
  const load = async () => {
    const list = $('[data-list]', dlg.el);
    list.innerHTML = String(loading());
    try {
      const rows = await api.get('/docs/archive/doc-options', { kind: $('[data-k]', dlg.el).value, q: $('[data-q]', dlg.el).value, year: $('[data-y]', dlg.el).value });
      list.innerHTML = String(rows.length ? html`<div class="list">${rows.map((r) => html`<label class="list-item check" style="cursor:pointer"><input type="checkbox" value="${r.id}" data-pages-def="${r.pages || ''}"><span class="grow">${r.label}</span></label>`)}</div>`
        : empty('Không có văn bản phù hợp (chỉ hiện văn bản bạn xem được, chưa thuộc hồ sơ nào; văn bản đi, nội bộ phải đã ban hành)', 'file-text'));
    } catch (e) { list.innerHTML = String(html`<div class="text-danger small">${e.message}</div>`); }
  };
  let tmr;
  $('[data-q]', dlg.el).addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(load, 300); });
  $('[data-k]', dlg.el).addEventListener('change', load);
  $('[data-y]', dlg.el).addEventListener('change', load);
  on(dlg.el, 'click', '[data-add]', async (e, b) => {
    const picks = $$('[data-list] input:checked', dlg.el);
    if (!picks.length) { toast('Chọn văn bản cần thêm', 'warning'); return; }
    b.disabled = true;
    const kind = $('[data-k]', dlg.el).value;
    const pages = Number($('[data-pages]', dlg.el).value) || null;
    const note = $('[data-note]', dlg.el).value.trim() || null;
    for (const i of picks) {
      try { await api.post(`/docs/archive/${f.id}/items`, { doc_kind: kind, doc_id: Number(i.value), pages: pages || Number(i.dataset.pagesDef) || null, note }); added++; } catch (err) { toastError(err); }
    }
    b.disabled = false;
    toast(`Đã thêm ${added} văn bản`, 'success');
    load();
  });
  load();
}

function archiveSteps(f) {
  const order = ['open', 'closed', 'submitted'];
  const labels = ['Đang lập', 'Đã đóng', 'Đã nộp lưu'];
  const cur = order.indexOf(f.status);
  return html`<div class="steps">${labels.map((l, i) => html`<div class="step ${i < cur || (i === cur && f.status === 'submitted') ? 'done' : i === cur ? 'current' : ''}"><span class="n">${i + 1}</span>${l}</div>`)}</div>`;
}

async function archiveDetail(el, ctx) {
  const [m, f] = await Promise.all([meta(), api.get(`/docs/archive/${ctx.params.id}`)]);
  ctx.setTitle(`Hồ sơ ${f.code}`);
  const p = f.perm;
  const reload = () => ctx.navigate(`/docs/archive/${f.id}`);
  const act = async (fn, ok) => { try { await fn(); if (ok) toast(ok, 'success'); reload(); } catch (e) { toastError(e); } };
  const actions = [
    p.items ? html`<button class="btn primary" data-act="add">${icon('plus', 'sm')} Thêm văn bản</button>` : '',
    p.close ? html`<button class="btn" data-act="close">${icon('lock', 'sm')} Đóng hồ sơ</button>` : '',
    p.submit ? html`<button class="btn success" data-act="submit">${icon('archive', 'sm')} Nhận nộp lưu</button>` : '',
    p.lend ? html`<button class="btn" data-act="lend">${icon('send', 'sm')} Cho mượn</button>` : '',
    p.giveBack ? html`<button class="btn warning" data-act="giveback">${icon('undo', 'sm')} Nhận trả</button>` : '',
    html`<a class="btn" href="#/docs/archive/${f.id}/print">${icon('printer', 'sm')} In mục lục</a>`,
    html`<button class="btn ghost" data-act="more">${icon('more')}</button>`,
  ];
  const expiry = !f.retention_permanent && f.retention_years ? Number(String(f.end_date || '').slice(0, 4) || f.year) + f.retention_years : null;
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/docs/archive">Kho lưu trữ</a> › <a href="#/docs/archive?year=${f.year}">Năm ${f.year}</a>`,
    title: html`Hồ sơ ${f.code}`, sub: f.title, actions,
  })}
  <div class="card card-body mb">${archiveSteps(f)}</div>
  ${f.loan ? html`<div class="card card-body mb row" style="border-left:4px solid ${f.loan.overdue ? 'var(--danger)' : 'var(--warning)'}">${icon(f.loan.overdue ? 'alert' : 'clock', 'sm')}
    <span>Hồ sơ đang cho <b>${f.loan.borrower_name}</b> mượn, hạn trả ${fmtDate(f.loan.due_date)}${f.loan.overdue ? ' — đã quá hạn' : ''}.</span>
    ${p.manage ? html`<button class="btn sm ml-auto" data-act="remindloan">${icon('bell', 'sm')} Nhắc trả</button>` : ''}</div>` : ''}
  <div class="grid side"><div class="stack">
    <div class="card card-body"><div class="detail-grid">
      <div class="k">Mã hồ sơ</div><div class="bold">${f.code}</div>
      <div class="k">Tiêu đề</div><div class="bold pre">${f.title}</div>
      <div class="k">Năm</div><div>${f.year}</div>
      <div class="k">Đơn vị lập</div><div>${f.dept_name || '—'}</div>
      <div class="k">Người lập</div><div>${f.owner_id ? userCell(f.owner_id) : '—'}</div>
      <div class="k">Thời hạn bảo quản</div><div>${retentionLabel(f)}${expiry ? html` <span class="small muted">(đến năm ${expiry})</span>` : ''}</div>
      <div class="k">Thời gian</div><div>${f.start_date ? fmtDate(f.start_date) : '…'} - ${f.end_date ? fmtDate(f.end_date) : '…'}</div>
      <div class="k">Số tờ</div><div>${f.sheets || f.total_pages || '—'}</div>
      <div class="k">Vị trí lưu</div><div>${locationLabel(f) || '—'}</div>
      <div class="k">Trạng thái</div><div>${statusBadge(mapOf(m.archiveStatus, ARC_COLOR), f.status)}${f.submitted_at ? html` <span class="small muted">nộp lưu ${fmtDateTime(f.submitted_at)}</span>` : f.closed_at ? html` <span class="small muted">đóng ${fmtDateTime(f.closed_at)}</span>` : ''}</div>
      ${f.note ? html`<div class="k">Ghi chú</div><div class="pre">${f.note}</div>` : ''}
    </div></div>
    <div class="card"><div class="card-head">${icon('list', 'sm')}<h3>Mục lục văn bản (${f.items.length})</h3>${p.items ? html`<div class="actions"><button class="btn xs" data-act="add">${icon('plus', 'sm')} Thêm</button></div>` : ''}</div>
      ${f.items.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th class="num">STT</th><th>Số, ký hiệu</th><th>Ngày</th><th>Tác giả</th><th>Trích yếu nội dung</th><th>Tờ số</th><th>Ghi chú</th>${p.items ? html`<th></th>` : ''}</tr></thead>
        <tbody>${f.items.map((it, i) => html`<tr><td class="num">${it.stt}</td>
          <td class="small nowrap">${it.link ? html`<a href="#${it.link}">${it.symbol || it.label}</a>` : (it.symbol || it.label)}<div class="muted">${it.kind_name}</div></td>
          <td class="small nowrap">${fmtDate(it.date)}</td><td class="small">${it.author_short || it.author || ''}</td><td class="small">${it.summary}</td>
          <td class="small nowrap">${it.sheets || ''}</td><td class="small">${it.note || ''}</td>
          ${p.items ? html`<td class="nowrap"><button class="btn xs ghost" data-move="up" data-item="${it.id}" title="Lên" ${i === 0 ? raw('disabled') : ''}>${icon('arrow-up', 'sm')}</button><button class="btn xs ghost" data-move="down" data-item="${it.id}" title="Xuống" ${i === f.items.length - 1 ? raw('disabled') : ''}>${icon('arrow-down', 'sm')}</button>
            <button class="btn xs ghost" data-edit-item="${it.id}" title="Sửa số tờ, ghi chú">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-del-item="${it.id}" title="Bỏ khỏi hồ sơ">${icon('trash', 'sm')}</button></td>` : ''}</tr>`)}</tbody></table></div>
        <div class="card-body small muted">Tổng ${f.items.length} văn bản${f.total_pages ? `, ${f.total_pages} tờ` : ''}.</div>`
    : html`<div class="card-body">${empty('Hồ sơ chưa có văn bản', 'file-text')}</div>`}</div>
    <div class="card"><div class="card-head">${icon('send', 'sm')}<h3>Mượn – trả hồ sơ</h3></div>
      ${f.loans.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Người mượn</th><th>Mục đích</th><th>Ngày mượn</th><th>Hạn trả</th><th>Ngày trả</th><th>Người cho mượn, nhận trả</th></tr></thead>
        <tbody>${f.loans.map((l) => html`<tr><td>${userCell(l.borrower_id)}</td><td class="small">${l.purpose || ''}</td><td class="small nowrap">${fmtDate(l.borrowed_at)}</td>
          <td class="small nowrap ${l.overdue ? 'text-danger bold' : ''}">${fmtDate(l.due_date)}${l.overdue ? ' (quá hạn)' : ''}</td>
          <td class="small nowrap">${l.returned_at ? fmtDate(l.returned_at) : badge('Đang mượn', 'orange')}${l.returned_at && l.returned_at > l.due_date ? html` ${badge('Trả trễ', 'red')}` : ''}</td>
          <td class="small">${l.lent_by_name || ''}${l.received_by_name ? `, ${l.received_by_name}` : ''}${l.return_note ? html`<div class="muted">${l.return_note}</div>` : ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card-body small muted">Hồ sơ chưa được cho mượn lần nào.</div>`}</div>
  </div>
  <div class="stack">
    <div class="card card-body" data-files></div>
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử hồ sơ</h3></div><div class="card-body" style="max-height:480px;overflow:auto">${historyTimeline(f.history)}</div></div>
  </div></div>`);
  mountAttachments($('[data-files]', el), { entity: 'doc_archive_file', entityId: f.id, canUpload: p.edit, title: 'Tài liệu kèm hồ sơ (biên bản giao nhận…)' });

  on(el, 'click', '[data-act=add]', () => addDocsDialog(f, reload));
  on(el, 'click', '[data-move]', (e, b) => act(() => api.post(`/docs/archive/${f.id}/items/${b.dataset.item}/move`, { dir: b.dataset.move })));
  on(el, 'click', '[data-edit-item]', async (e, b) => {
    const it = f.items.find((x) => String(x.id) === b.dataset.editItem);
    const r = await formModal({ title: 'Sửa mục văn bản trong hồ sơ', size: 'sm', values: { pages: it.item_pages || it.pages, note: it.note },
      fields: [{ name: 'pages', label: 'Số tờ', type: 'number', min: 1 }, { name: 'note', label: 'Ghi chú', full: true }],
      onSubmit: (v) => api.put(`/docs/archive/${f.id}/items/${it.id}`, v) });
    if (r) reload();
  });
  on(el, 'click', '[data-del-item]', async (e, b) => {
    const it = f.items.find((x) => String(x.id) === b.dataset.delItem);
    if (await confirmDialog(`Bỏ “${it.symbol || it.label}” ra khỏi hồ sơ?`, { danger: true, okText: 'Bỏ ra' })) act(() => api.del(`/docs/archive/${f.id}/items/${it.id}`), 'Đã bỏ văn bản khỏi hồ sơ');
  });
  on(el, 'click', '[data-act=close]', async () => {
    if (await confirmDialog('Đóng hồ sơ? Sau khi đóng, người lập không thêm, bớt văn bản được nữa (người làm công tác lưu trữ có thể mở lại).', { okText: 'Đóng hồ sơ' })) act(() => api.post(`/docs/archive/${f.id}/close`), 'Đã đóng hồ sơ');
  });
  on(el, 'click', '[data-act=submit]', async () => {
    const r = await formModal({ title: 'Nhận nộp lưu hồ sơ vào lưu trữ cơ quan', size: 'sm', values: f, submitText: 'Nhận nộp lưu',
      fields: [{ name: 'storage', label: 'Kho', required: true }, { name: 'shelf', label: 'Kệ' }, { name: 'box', label: 'Hộp' }, { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }],
      onSubmit: (v) => api.post(`/docs/archive/${f.id}/submit`, v) });
    if (r) { toast('Đã nhận nộp lưu', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=lend]', async () => {
    const due = new Date(); due.setDate(due.getDate() + 7);
    const r = await formModal({ title: `Cho mượn hồ sơ ${f.code}`, size: 'sm', submitText: 'Cho mượn',
      values: { borrowed_at: todayStr(), due_date: `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}-${String(due.getDate()).padStart(2, '0')}` },
      fields: [{ name: 'borrower_id', label: 'Người mượn', type: 'user', required: true, full: true }, { name: 'purpose', label: 'Mục đích mượn', type: 'textarea', rows: 2, full: true },
        { name: 'borrowed_at', label: 'Ngày mượn', type: 'date', required: true }, { name: 'due_date', label: 'Hạn trả', type: 'date', required: true }],
      onSubmit: (v) => api.post(`/docs/archive/${f.id}/loans`, v) });
    if (r) { toast('Đã ghi nhận cho mượn', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=giveback]', async () => {
    const r = await formModal({ title: `Nhận trả hồ sơ ${f.code}`, size: 'sm', submitText: 'Nhận trả', values: { returned_at: todayStr() },
      fields: [{ name: 'returned_at', label: 'Ngày trả', type: 'date', required: true, full: true }, { name: 'note', label: 'Ghi chú (tình trạng hồ sơ)', type: 'textarea', rows: 2, full: true }],
      onSubmit: (v) => api.post(`/docs/archive/${f.id}/loans/${f.loan.id}/return`, v) });
    if (r) { toast('Đã nhận trả hồ sơ', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=remindloan]', () => act(() => api.post(`/docs/archive/${f.id}/loans/${f.loan.id}/remind`), 'Đã nhắc người mượn'));
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    p.edit ? { label: 'Sửa thông tin hồ sơ', icon: 'edit', onClick: async () => { if (await openFileForm(f)) reload(); } } : null,
    p.reopen ? { label: 'Mở lại hồ sơ', icon: 'unlock', onClick: async () => {
      const note = await promptDialog({ title: 'Mở lại hồ sơ', label: 'Lý do mở lại', required: true, multiline: true, okText: 'Mở lại' });
      if (note) act(() => api.post(`/docs/archive/${f.id}/reopen`, { note }), 'Đã mở lại hồ sơ');
    } } : null,
    { label: 'Sao chép liên kết', icon: 'link', onClick: () => { navigator.clipboard.writeText(`${location.origin}/#/docs/archive/${f.id}`); toast('Đã sao chép liên kết', 'success'); } },
    p.remove ? { sep: true } : null,
    p.remove ? { label: 'Xóa hồ sơ', icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog('Xóa hồ sơ trống này?', { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/docs/archive/${f.id}`); toast('Đã xóa hồ sơ', 'success'); ctx.navigate('/docs/archive'); } catch (err) { toastError(err); }
    } } : null,
  ]));
}

/** In mục lục văn bản trong hồ sơ (lớp .print-sheet). */
async function archivePrint(el, ctx) {
  const f = await api.get(`/docs/archive/${ctx.params.id}`);
  ctx.setTitle(`Mục lục hồ sơ ${f.code}`);
  const now = new Date();
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/docs/archive">Kho lưu trữ</a> › <a href="#/docs/archive/${f.id}">Hồ sơ ${f.code}</a>`, title: 'Mục lục văn bản',
    actions: html`<button class="btn primary" data-act="print">${icon('printer', 'sm')} In mục lục</button>`,
  })}</div>
  <div class="print-sheet landscape">
    <div class="center">${String(f.parent_org || '').toUpperCase()}<br><b>${String(f.org_name || '').toUpperCase()}</b></div>
    <h2 style="margin:18px 0 6px">MỤC LỤC VĂN BẢN</h2>
    <div class="center">Hồ sơ số: <b>${f.code}</b>, năm ${f.year}</div>
    <div class="center"><b>${f.title}</b></div>
    <div class="center" style="margin-bottom:12px">Thời gian: ${f.start_date ? fmtDate(f.start_date) : '…'} - ${f.end_date ? fmtDate(f.end_date) : '…'}; thời hạn bảo quản: ${retentionLabel(f)}${locationLabel(f) ? `; vị trí lưu: ${locationLabel(f)}` : ''}</div>
    <table><thead><tr><th class="center" style="width:6%">STT</th><th class="center" style="width:15%">Số, ký hiệu văn bản</th><th class="center" style="width:11%">Ngày tháng văn bản</th>
      <th class="center" style="width:16%">Tác giả văn bản</th><th class="center">Trích yếu nội dung văn bản</th><th class="center" style="width:8%">Tờ số</th><th class="center" style="width:12%">Ghi chú</th></tr>
      <tr>${[1, 2, 3, 4, 5, 6, 7].map((n) => html`<th class="center">(${n})</th>`)}</tr></thead>
      <tbody>${f.items.length ? f.items.map((it) => html`<tr><td class="center">${it.stt}</td><td>${it.symbol || it.label}</td><td class="center">${fmtDate(it.date)}</td><td>${it.author || ''}</td>
        <td>${it.summary}</td><td class="center">${it.sheets || ''}</td><td>${it.note || ''}</td></tr>`) : html`<tr><td colspan="7" class="center">Hồ sơ chưa có văn bản</td></tr>`}</tbody></table>
    <p style="margin-top:10px">Mục lục này gồm ${f.items.length} văn bản${f.total_pages ? `, ${f.total_pages} tờ` : ''}.</p>
    <div class="sign-row"><div></div><div><i>Bình Quới, ngày ${String(now.getDate()).padStart(2, '0')} tháng ${String(now.getMonth() + 1).padStart(2, '0')} năm ${now.getFullYear()}</i><br><b>Người lập hồ sơ</b>
      <div style="height:60px"></div><b>${f.owner_name || ''}</b></div></div>
  </div>`);
  on(el, 'click', '[data-act=print]', () => window.print());
}

export default {
  routes: [
    { path: '/docs', render: incomingPage },
    { path: '/docs/incoming', render: incomingPage },
    { path: '/docs/outgoing', render: outgoingPage },
    { path: '/docs/internal', render: internalPage },
    { path: '/docs/archive', render: archivePage },
    { path: '/docs/registers', render: registersPage },
    { path: '/docs/stats', render: statsPage },
    { path: '/docs/incoming/:id', render: incomingDetail },
    { path: '/docs/incoming/:id/phieu', render: phieuPage },
    { path: '/docs/outgoing/:id', render: outgoingDetail },
    { path: '/docs/internal/:id', render: internalDetail },
    { path: '/docs/archive/:id', render: archiveDetail },
    { path: '/docs/archive/:id/print', render: archivePrint },
  ],
};
