// Giao diện module VĂN BẢN – VĂN THƯ: văn bản đến (vào sổ, trình, chỉ đạo, theo dõi xử lý), văn bản đi (dự thảo → ký nháy → ký
// → cấp số, phát hành), văn bản nội bộ (sổ riêng, cấp số theo sổ, xác nhận đã đọc, nhắc đọc), kho lưu trữ hồ sơ (mục lục,
// đóng, nộp lưu, mượn – trả), sửa sau ban hành có lý do và lịch sử phiên bản, sổ đăng ký văn bản đến/đi/nội bộ,
// sổ theo dõi giải quyết, phiếu giải quyết văn bản đến, thống kê.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, userCell, badge, statusBadge, fmtDate, fmtDateTime, relTime, pageHead, tabs, empty, formModal,
  confirmDialog, promptDialog, toast, toastError, progressBar, textToHtml, download, qs, todayStr, dropdownMenu, userName, fmtNum,
  modal, loading, debounce, fmtSize, loadCss,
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
    { key: 'numbers', label: 'Cấp số', href: '#/docs/numbers', icon: 'hash' },
    m.perms.setup ? { key: 'setup', label: 'Thiết lập', href: '#/docs/setup', icon: 'list' } : null,
  ].filter(Boolean);
  loadCss('/css/m-docs.css');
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
    !edit ? { name: 'file_ids', label: 'Tệp văn bản (bản scan / bản điện tử)', type: 'files', help: 'Văn bản mật: tệp chỉ xem trực tuyến có dấu chìm, không tải bản gốc' } : null,
    ...extraFields(m, 'in', { create: !edit, secret: true }),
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
  const values = doc ? { ...doc, viewer_ids: doc.viewers || [], ...extraValues(m, 'in', doc) } : { received_date: todayStr(), channel: 'qlvb', urgency: 'normal', secrecy: 'normal', type_code: 'CV', due_date: m.defaultDue, leader_id: m.directorId };
  const r = await formModal({
    title: doc ? `Sửa văn bản đến số ${doc.number}/${doc.year}` : 'Vào sổ văn bản đến', size: 'lg', fields: incomingFields(m, { edit: !!doc }), values,
    submitText: doc ? 'Lưu' : 'Vào sổ',
    intro: doc ? '' : html`<div class="small muted">Số đến dự kiến: <b>${m.nextIncoming ? `${m.nextIncoming.number}/${m.nextIncoming.year}` : '—'}</b> (cấp tự động, liên tiếp theo năm — Điều 22 NĐ 30/2020/NĐ-CP). Văn bản khẩn phải trình ngay sau khi nhận.</div>`,
    onChange: (v, form) => { attachIssuerList(form); form.show('viewer_ids', v.secrecy && v.secrecy !== 'normal'); extraShow(m, 'in', form, v); },
    onSubmit: async (v) => {
      collectExtra(m, 'in', v);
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
  const filter = { scope: scope === 'all' ? '' : scope, year, status: q.status || '', q: q.q, urgency: q.urgency, overdue: q.overdue, type_code: q.type_code,
    issuer: q.issuer, doc_from: q.doc_from, doc_to: q.doc_to, validity: q.validity, tag: q.tag, secrecy: q.secrecy, ...cfQuery(m, 'in', q) };
  const [counts, rows] = await Promise.all([api.get('/docs/incoming/counts'), api.get('/docs/incoming', filter)]);
  const link = (patch) => `#/docs/incoming${qs({ ...q, ...patch })}`;
  const scopes = [
    { key: 'todo', label: 'Chờ tôi chỉ đạo/xử lý', count: counts.todo },
    { key: 'mine', label: 'Tôi được giao', count: counts.mine },
    { key: 'info', label: 'Chuyển để biết', count: counts.info },
    { key: 'all', label: 'Tất cả được xem' },
  ];
  const COLS = [
    { key: 'number', label: 'Số đến', def: true, cls: 'nowrap bold', cell: (d) => `${d.number}/${d.year}` },
    { key: 'received', label: 'Ngày đến', def: true, cls: 'nowrap', cell: (d) => fmtDate(d.received_date) },
    { key: 'symbol', label: 'Số, ký hiệu – Ngày VB', def: true, cls: 'small', cell: (d) => html`${d.symbol || '—'}${d.doc_date ? html`<div class="muted">${fmtDate(d.doc_date)}</div>` : ''}` },
    { key: 'issuer', label: 'Cơ quan ban hành', def: true, cls: 'small', cell: (d) => d.issuer },
    { key: 'summary', label: 'Trích yếu', def: true, cell: (d) => html`<div>${isSecret(d) ? html`${icon('lock', 'sm')} <span class="muted">${m.secrecy[d.secrecy]}</span> – ` : ''}${d.summary}</div><div class="small muted">${d.type_name}${d.file_count ? html`, ${icon('paperclip', 'sm')} ${d.file_count}` : ''}${d.urgency !== 'normal' ? html`, ${badge(m.urgency[d.urgency], URG_COLOR[d.urgency])}` : ''}${d.tags.length ? html` ${tagBadges(d.tags)}` : ''}</div>` },
    { key: 'main', label: 'Chủ trì xử lý', def: true, cls: 'small', cell: (d) => html`${d.main_dept_name ? html`<div>${d.main_dept_name}</div>` : ''}${d.main_user_id ? userCell(d.main_user_id) : (d.leader_id && d.status === 'pending_direction' ? html`<span class="muted">Trình: ${d.leader_name}</span>` : '')}` },
    { key: 'due', label: 'Hạn xử lý', def: true, cls: 'nowrap small', cell: (d) => dueCell(d) },
    { key: 'status', label: 'Trạng thái', def: true, cell: (d) => html`${statusBadge(mapOf(m.inStatus, IN_COLOR), d.status)}${d.overdue ? html` ${badge('Quá hạn', 'red')}` : ''}` },
    { key: 'type', label: 'Loại văn bản', def: false, cls: 'small', cell: (d) => d.type_name },
    { key: 'urgency', label: 'Độ khẩn', def: false, cell: (d) => badge(m.urgency[d.urgency], URG_COLOR[d.urgency]) },
    { key: 'secrecy', label: 'Độ mật', def: false, cell: (d) => (isSecret(d) ? badge(m.secrecy[d.secrecy], 'red') : '') },
    { key: 'effective', label: 'Ngày hiệu lực', def: false, cls: 'nowrap small', cell: (d) => fmtDate(d.effective_date) },
    ...commonCols(m, 'in'),
  ];
  const cols = activeCols('in', COLS);
  el.innerHTML = String(html`${shell(m, 'incoming', { actions: m.perms.manage ? html`<a class="btn" href="#/docs/import?kind=in">${icon('upload', 'sm')} Nhập Excel</a><button class="btn primary" data-act="new">${icon('plus', 'sm')} Vào sổ văn bản đến</button>` : '' })}
    <div class="filters">
      <div class="btn-group">${scopes.map((s) => html`<a class="btn sm ${s.key === scope ? 'active' : ''}" href="${link({ scope: s.key })}">${s.label}${s.count ? html` <span class="badge ${s.key === 'todo' ? 'red' : 'gray'}">${s.count}</span>` : ''}</a>`)}</div>
    </div>
    <div class="filters">
      <input type="search" placeholder="Tìm trích yếu, số ký hiệu, cơ quan ban hành, số đến, nhãn…" value="${q.q || ''}" data-f="q">
      <select data-f="year">${opt('', 'Mọi năm', year)}${years().map((y) => opt(y, `Sổ năm ${y}`, year))}</select>
      <select data-f="status">${opt('', 'Mọi trạng thái', filter.status)}${opt('open', 'Đang mở (chưa xong)', filter.status)}${Object.entries(m.inStatus).map(([k, l]) => opt(k, l, filter.status))}</select>
      <select data-f="urgency">${opt('', 'Mọi độ khẩn', q.urgency)}${Object.entries(m.urgency).map(([k, l]) => opt(k, l, q.urgency))}</select>
      <select data-f="type_code">${opt('', 'Mọi loại', q.type_code)}${m.types.map((t) => opt(t.code, t.name, q.type_code))}</select>
      <label class="check"><input type="checkbox" data-f="overdue" ${q.overdue === '1' ? raw('checked') : ''}> Quá hạn xử lý</label>
      <div class="ml-auto row"><span class="small muted">${rows.length} văn bản</span><button class="btn sm" data-act="cols" title="Chọn cột hiển thị">${icon('columns', 'sm')}</button><button class="btn sm" data-act="csv" title="Xuất Excel">${icon('download', 'sm')}</button></div>
    </div>
    ${advPanel(m, 'in', q, html`<input data-f="issuer" placeholder="Cơ quan ban hành" value="${q.issuer || ''}">
      <label>Ngày văn bản từ <input type="date" data-f="doc_from" value="${q.doc_from || ''}"></label><label>đến <input type="date" data-f="doc_to" value="${q.doc_to || ''}"></label>
      <select data-f="secrecy">${opt('', 'Mọi độ mật', q.secrecy)}${opt('secret', 'Chỉ văn bản mật', q.secrecy)}${Object.entries(m.secrecy).map(([k, l]) => opt(k, l, q.secrecy))}</select>`)}
    ${rows.length ? colTable(cols, rows, (d) => d.id)
    : html`<div class="card">${empty(scope === 'todo' ? 'Không có văn bản đến chờ bạn chỉ đạo/xử lý' : 'Không có văn bản đến', 'inbox')}</div>`}`);
  bindShell(el, ctx);
  $$('[data-f], [data-cff], [data-cfv]', el).forEach((i) => i.addEventListener('change', () => applyFilters(el, ctx, m, 'in', { scope })));
  on(el, 'click', '[data-id]', (e, t) => ctx.navigate(`/docs/incoming/${t.dataset.id}`));
  on(el, 'click', '[data-act=csv]', () => XLSX('/api/docs/incoming', filter));
  on(el, 'click', '[data-act=cols]', () => chooseCols('in', COLS, () => ctx.setQuery({}, { replace: true })));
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
    html`<a class="btn ghost" href="/api/docs/incoming/${d.id}/print.docx" title="Tải phiếu giải quyết dạng Word (.docx)">${icon('download', 'sm')} Word</a>`,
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
        ${secretInfo(m, d)}
        ${d.note ? html`<div class="k">Ghi chú</div><div class="pre">${d.note}</div>` : ''}
      </div>
    </div>
    <div class="card" data-links></div>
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
  if (isSecret(d)) mountSecureFiles($('[data-files]', el), 'in', d, [{ entity: 'doc_incoming', title: 'Tệp văn bản đến', canUpload: p.upload }]);
  else mountAttachments($('[data-files]', el), { entity: 'doc_incoming', entityId: d.id, canUpload: p.upload, title: 'Tệp văn bản đến' });
  mountLinks($('[data-links]', el), 'in', d.id, m);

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
    actions: html`<a class="btn" href="/api/docs/incoming/${d.id}/print.docx">${icon('download', 'sm')} Tải bản Word (.docx)</a><button class="btn primary" data-act="print">${icon('printer', 'sm')} In phiếu</button>`,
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
  const resv = values.reservation_id ? { id: values.reservation_id, symbol: values._resSymbol } : null;
  delete v0._resSymbol;
  delete v0.reservation_id;
  const locked = !!resv || !!(doc && doc.reservation_id);
  if (doc) Object.assign(v0, extraValues(m, 'out', doc));
  const r = await formModal({
    title: doc ? 'Sửa dự thảo văn bản đi' : resv ? `Soạn văn bản đi từ số đã giữ ${resv.symbol || ''}` : 'Soạn văn bản đi (dự thảo)', size: 'lg', values: v0, submitText: doc ? 'Lưu' : 'Lưu dự thảo',
    intro: html`<div class="small muted">Trưởng phòng HCTH được ký <b>TL. Giám đốc</b> 05 loại: giấy mời, giấy giới thiệu, sao y, thông báo kết luận chỉ đạo hằng tuần, giấy xác nhận. Văn bản khác do Giám đốc ký (hoặc Phó Giám đốc ký thay – KT.).</div>
      ${locked ? html`<div class="small mt">${icon('hash', 'sm')} Văn bản dùng <b>số đã giữ ${resv ? resv.symbol || '' : doc.symbol}</b>: giữ nguyên loại văn bản, đơn vị soạn thảo và độ mật như khi xin số.</div>` : ''}`,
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
      ...extraFields(m, 'out', { create: !doc, secret: true }),
      !doc ? { name: 'submit', label: 'Trình ngay', type: 'checkbox', checkLabel: 'Trình ký nháy / ký ngay sau khi lưu' } : null,
    ].filter(Boolean).map((f) => (locked && ['type_code', 'dept_id', 'secrecy'].includes(f.name) ? { ...f, disabled: true } : f)),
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
      if (sp) sp.textContent = locked ? (resv ? resv.symbol || '' : doc.symbol) : symbolPreview(m, v.type_code, v.dept_id);
      extraShow(m, 'out', form, v);
    },
    onSubmit: async (v) => {
      if (locked) Object.assign(v, { type_code: v0.type_code, dept_id: v0.dept_id, secrecy: v0.secrecy });
      const body = collectExtra(m, 'out', { ...v, internal_dept_ids: nums(v.internal_dept_ids) });
      delete body.symprev;
      if (resv) body.reservation_id = resv.id;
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
  const filter = { scope: scope === 'all' ? '' : scope, year: ['todo', 'issue'].includes(scope) ? '' : year, status: q.status || '', q: q.q, type_code: q.type_code, dept_id: q.dept_id,
    series: q.series, from: q.from, to: q.to, validity: q.validity, tag: q.tag, secrecy: q.secrecy, ...cfQuery(m, 'out', q) };
  const [counts, rows] = await Promise.all([api.get('/docs/outgoing/counts'), api.get('/docs/outgoing', filter)]);
  const link = (patch) => `#/docs/outgoing${qs({ ...q, ...patch })}`;
  const scopes = [
    { key: 'todo', label: 'Chờ tôi xử lý', count: counts.todo, hot: true },
    { key: 'mine', label: 'Tôi soạn', count: counts.mine },
    m.perms.issue ? { key: 'issue', label: 'Chờ cấp số, phát hành', count: counts.issue, hot: true } : null,
    { key: 'received', label: 'Gửi đến tôi/phòng tôi', count: counts.received },
    { key: 'all', label: 'Tất cả được xem' },
  ].filter(Boolean);
  const COLS = [
    { key: 'symbol', label: 'Số, ký hiệu', def: true, cls: 'nowrap bold', cell: (d) => d.symbol || html`<span class="muted">Chưa cấp số</span>` },
    { key: 'issued', label: 'Ngày ban hành', def: true, cls: 'nowrap', cell: (d) => fmtDate(d.issued_date) || '—' },
    { key: 'type', label: 'Loại', def: true, cls: 'small', cell: (d) => d.type_name },
    { key: 'summary', label: 'Trích yếu', def: true, cell: (d) => html`<div>${isSecret(d) ? html`${icon('lock', 'sm')} ` : ''}${d.summary}</div><div class="small muted">Soạn: ${d.drafter_name || ''}${d.reply_to_label ? `, Trả lời VB đến ${d.reply_to_label}` : ''}${d.urgency !== 'normal' ? html`, ${badge(m.urgency[d.urgency], URG_COLOR[d.urgency])}` : ''}${d.tags.length ? html` ${tagBadges(d.tags)}` : ''}</div>` },
    { key: 'dept', label: 'Phòng soạn', def: true, cls: 'small', cell: (d) => d.dept_name || '' },
    { key: 'signer', label: 'Người ký', def: true, cls: 'small', cell: (d) => html`${d.sign_mode !== 'gd' ? html`<span class="muted">${d.sign_mode === 'tl' ? 'TL.' : 'KT.'}</span> ` : ''}${d.signer_name || ''}` },
    { key: 'status', label: 'Trạng thái', def: true, cell: (d) => statusBadge(mapOf(m.outStatus, OUT_COLOR), d.status) },
    { key: 'recipients', label: 'Nơi nhận', def: false, cls: 'small pre', cell: (d) => d.recipients || '' },
    { key: 'secrecy', label: 'Độ mật', def: false, cell: (d) => (isSecret(d) ? badge(m.secrecy[d.secrecy], 'red') : '') },
    { key: 'effective', label: 'Ngày hiệu lực', def: false, cls: 'nowrap small', cell: (d) => fmtDate(d.effective_date) },
    ...commonCols(m, 'out'),
  ];
  const cols = activeCols('out', COLS);
  el.innerHTML = String(html`${shell(m, 'outgoing', { actions: html`${m.perms.issue ? html`<a class="btn" href="#/docs/import?kind=out">${icon('upload', 'sm')} Nhập Excel</a>` : ''}<a class="btn" href="#/docs/numbers?new=1">${icon('hash', 'sm')} Xin số</a><button class="btn primary" data-act="new">${icon('plus', 'sm')} Soạn văn bản đi</button>` })}
    <div class="filters"><div class="btn-group">${scopes.map((s) => html`<a class="btn sm ${s.key === scope ? 'active' : ''}" href="${link({ scope: s.key })}">${s.label}${s.count ? html` <span class="badge ${s.hot ? 'red' : 'gray'}">${s.count}</span>` : ''}</a>`)}</div></div>
    <div class="filters">
      <input type="search" placeholder="Tìm trích yếu, số ký hiệu, nơi nhận, nhãn…" value="${q.q || ''}" data-f="q">
      <select data-f="year">${opt('', 'Mọi năm', filter.year)}${years().map((y) => opt(y, `Năm ${y}`, filter.year))}</select>
      <select data-f="status">${opt('', 'Mọi trạng thái', filter.status)}${opt('open', 'Chưa phát hành', filter.status)}${Object.entries(m.outStatus).map(([k, l]) => opt(k, l, filter.status))}</select>
      <select data-f="type_code">${opt('', 'Mọi loại', q.type_code)}${m.types.filter((t) => t.scope === 'all').map((t) => opt(t.code, t.name, q.type_code))}</select>
      <select data-f="dept_id">${opt('', 'Mọi phòng soạn thảo', q.dept_id)}${store.depts.map((x) => opt(x.id, x.name, q.dept_id))}</select>
      <div class="ml-auto row"><span class="small muted">${rows.length} văn bản</span><button class="btn sm" data-act="cols" title="Chọn cột hiển thị">${icon('columns', 'sm')}</button><button class="btn sm" data-act="csv" title="Xuất Excel">${icon('download', 'sm')}</button></div>
    </div>
    ${advPanel(m, 'out', q, html`<select data-f="series">${opt('', 'Mọi dãy số (sổ)', q.series)}${opt('CHUNG', 'Dãy số chung', q.series)}${opt('MAT', 'Dãy số văn bản mật', q.series)}${(m.separateSeries || []).map((c) => opt(c, `Dãy số riêng: ${typeName(m, c)}`, q.series))}</select>
      <label>Ban hành từ <input type="date" data-f="from" value="${q.from || ''}"></label><label>đến <input type="date" data-f="to" value="${q.to || ''}"></label>
      <select data-f="secrecy">${opt('', 'Mọi độ mật', q.secrecy)}${opt('secret', 'Chỉ văn bản mật', q.secrecy)}${Object.entries(m.secrecy).map(([k, l]) => opt(k, l, q.secrecy))}</select>`)}
    ${rows.length ? colTable(cols, rows, (d) => d.id) : html`<div class="card">${empty('Không có văn bản đi', 'send')}</div>`}`);
  bindShell(el, ctx);
  $$('[data-f], [data-cff], [data-cfv]', el).forEach((i) => i.addEventListener('change', () => applyFilters(el, ctx, m, 'out', { scope })));
  on(el, 'click', '[data-id]', (e, t) => ctx.navigate(`/docs/outgoing/${t.dataset.id}`));
  on(el, 'click', '[data-act=csv]', () => XLSX('/api/docs/outgoing', filter));
  on(el, 'click', '[data-act=cols]', () => chooseCols('out', COLS, () => ctx.setQuery({}, { replace: true })));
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
    p.send ? html`<button class="btn" data-act="sendmail">${icon('mail', 'sm')} Gửi thư điện tử</button>` : '',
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
        ${secretInfo(m, d)}
        ${d.reservation_id ? html`<div class="k">Số giữ trước</div><div class="small">Văn bản dùng số đã được văn thư duyệt cấp trước (<a href="#/docs/numbers?scope=all&id=${d.reservation_id}">yêu cầu giữ số</a>)</div>` : ''}
        ${d.reply_to ? html`<div class="k">Trả lời văn bản đến</div><div>${d.reply_to.can_view ? html`<a href="#/docs/incoming/${d.reply_to.id}">Số đến ${d.reply_to.number}/${d.reply_to.year}</a> – ${d.reply_to.symbol || ''} của ${d.reply_to.issuer}` : html`<span class="muted">Một văn bản đến (không có quyền xem)</span>`}</div>` : ''}
        ${d.issued_at ? html`<div class="k">Phát hành</div><div>${fmtDateTime(d.issued_at)} – ${d.issued_by_name || ''}</div>` : ''}
        ${d.note ? html`<div class="k">Ghi chú</div><div class="pre">${d.note}</div>` : ''}
      </div>
    </div>
    <div class="card" data-links></div>
    ${versionsCard(d.versions)}
    <div class="card card-body" data-comments></div>
  </div>
  <div class="stack">
    ${isSecret(d) ? html`<div class="card card-body" data-secure></div>` : html`<div class="card card-body" data-signed></div>
    <div class="card card-body" data-files></div>`}
    ${d.status === 'issued' && !isSecret(d) ? html`<div class="card card-body" data-sends hidden></div>` : ''}
    ${d.status === 'issued' ? archiveCard('out', d, true) : ''}
    <div class="card card-body" data-esign hidden></div>
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử</h3></div><div class="card-body" style="max-height:480px;overflow:auto">${historyTimeline(d.history)}</div></div>
  </div></div>`);
  mountComments($('[data-comments]', el), { entity: 'doc_outgoing', entityId: d.id });
  if (isSecret(d)) {
    mountSecureFiles($('[data-secure]', el), 'out', d, [{ entity: 'doc_outgoing_signed', title: 'Bản đã ký (phát hành)', canUpload: p.uploadSigned }, { entity: 'doc_outgoing', title: 'Tệp dự thảo, tài liệu kèm theo', canUpload: p.uploadDraft }]);
  } else {
    mountAttachments($('[data-files]', el), { entity: 'doc_outgoing', entityId: d.id, canUpload: p.uploadDraft, title: 'Tệp dự thảo, tài liệu kèm theo', onChange: () => mountEsignBlock($('[data-esign]', el), d) });
    mountAttachments($('[data-signed]', el), { entity: 'doc_outgoing_signed', entityId: d.id, canUpload: p.uploadSigned, title: 'Bản đã ký (phát hành)' });
    mountEsignBlock($('[data-esign]', el), d);
  }
  mountLinks($('[data-links]', el), 'out', d.id, m);
  mountSends($('[data-sends]', el), d);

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
      intro: html`<div class="small muted">Số được cấp liên tiếp theo năm cho toàn cơ quan, duy nhất trong năm (Điều 15 NĐ 30/2020/NĐ-CP). Ký hiệu: <b>${d.symbol || d.preview_symbol}</b>${d.symbol ? ' (số đã giữ trước — chỉ ghi ngày ban hành)' : ''}</div>`,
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
  on(el, 'click', '[data-act=sendmail]', () => openSendDialog(d, reload));
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    p.amend ? { label: 'Sửa sau ban hành (nhập lý do)', icon: 'edit', onClick: () => amendOutgoingDialog(m, d, reload) } : null,
    { label: 'Tải phiếu trình (.docx)', icon: 'printer', href: `/api/docs/outgoing/${d.id}/print.docx` },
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
  el.innerHTML = String(html`<div class="no-print">${shell(m, 'registers', { actions: html`<button class="btn" data-act="csv">${icon('download', 'sm')} Xuất Excel</button>${book !== 'tracking' ? html`<a class="btn" href="/api/docs/registers/${book}/print.docx${qs({ from, to, book_id: bookId })}">${icon('download', 'sm')} Tải sổ (.docx)</a>` : ''}<button class="btn" data-act="print">${icon('printer', 'sm')} In sổ</button>` })}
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
      <tbody>${data.rows.map((x) => html`<tr class="${x.id ? 'clickable' : 'doc-row-res'}" ${x.id ? raw(`data-link="${B.link(x)}"`) : ''}>${B.row(x).map((v, i) => html`<td class="small ${i === 1 && book !== 'tracking' ? 'nowrap' : ''}">${v ?? ''}</td>`)}</tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Không có văn bản trong khoảng thời gian này', 'book')}</div>`}`);
  bindShell(el, ctx);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-link]', (e, t) => ctx.navigate(t.dataset.link));
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-act=csv]', () => XLSX(`/api/docs/registers/${book}`, { from, to, book_id: bookId }));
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

async function openInternalForm(ctx, doc = null, { bookId = null, reservation = null } = {}) {
  const m = await meta(true);
  const books = (m.books || []).filter((b) => b.active);
  if (!books.length) { toast('Chưa có sổ văn bản nội bộ nào đang sử dụng', 'warning'); return; }
  const b0 = bookOf(m, doc ? doc.book_id : bookId) || books[0];
  const myDept = store.me.department_id;
  const head = headOf(myDept);
  const values = doc
    ? { ...doc, recipient_dept_ids: doc.recipient_dept_ids, recipient_user_ids: doc.recipient_user_ids, require_confirm: !!doc.require_confirm }
    : { book_id: b0.id, type_code: (bookTypeList(m, b0)[0] || {}).code, dept_id: myDept, signer_id: head && head !== store.me.id ? head : null, urgency: 'normal', require_confirm: true, issued_date: todayStr() };
  if (doc) Object.assign(values, extraValues(m, 'internal', doc));
  if (reservation) Object.assign(values, { book_id: reservation.book_id, type_code: reservation.type_code, dept_id: reservation.dept_id, summary: reservation.summary });
  const locked = !!reservation || !!(doc && doc.reservation_id);
  let lastBook = String(values.book_id);
  const typeOptsHtml = (b, cur) => bookTypeList(m, b).map((t) => html`<option value="${t.code}" ${t.code === cur ? raw('selected') : ''}>${t.name}${t.abbr ? ` (${t.abbr})` : ''}</option>`);
  const r = await formModal({
    title: doc ? `Sửa ${doc.symbol ? `văn bản ${doc.symbol}` : 'dự thảo văn bản nội bộ'}` : reservation ? `Soạn văn bản nội bộ từ số đã giữ ${reservation.symbol}` : 'Soạn văn bản nội bộ', size: 'lg', values, submitText: doc ? 'Lưu' : 'Lưu',
    intro: html`<div class="small muted">Văn bản nội bộ được cấp số theo sổ riêng (mỗi sổ một dãy số theo năm). Người soạn trình văn thư cấp số, ban hành; người nhận đọc và xác nhận đã đọc.</div>
      ${locked ? html`<div class="small mt">${icon('hash', 'sm')} Dùng số đã giữ <b>${reservation ? reservation.symbol : doc.symbol}</b>: giữ nguyên sổ, loại và đơn vị soạn thảo.</div>` : ''}`,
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
      ...extraFields(m, 'internal', { create: !doc, validity: false }),
      { name: 'expiry_date', label: 'Ngày hết hiệu lực', type: 'date' },
    ].filter(Boolean).map((f) => (locked && ['book_id', 'type_code', 'dept_id'].includes(f.name) ? { ...f, disabled: true } : f)),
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
      if (sp) sp.textContent = locked ? (reservation ? reservation.symbol : doc.symbol) : intSymbolPreview(m, b, v.type_code, v.dept_id);
      extraShow(m, 'internal', form, v);
    },
    onSubmit: async (v) => {
      if (locked) Object.assign(v, { book_id: values.book_id, type_code: values.type_code, dept_id: values.dept_id });
      const body = collectExtra(m, 'internal', { ...v, recipient_dept_ids: nums(v.recipient_dept_ids), recipient_user_ids: v.recipient_user_ids || [] });
      delete body.symprev;
      if (reservation) body.reservation_id = reservation.id;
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
  const filter = { scope: scope === 'all' ? '' : scope, book_id: q.book_id, type_code: q.type_code, year: q.year, status: q.status, q: q.q, dept_id: q.dept_id,
    from: q.from, to: q.to, validity: q.validity, tag: q.tag, ...cfQuery(m, 'internal', q) };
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
  const COLS = [
    { key: 'symbol', label: 'Số, ký hiệu', def: true, cls: 'nowrap bold', cell: (d) => d.symbol || html`<span class="muted">Chưa cấp số</span>` },
    { key: 'issued', label: 'Ngày ban hành', def: true, cls: 'nowrap', cell: (d) => fmtDate(d.issued_date) || '—' },
    { key: 'book', label: 'Sổ, loại', def: true, cls: 'small', cell: (d) => html`${d.book_name}<div class="muted">${d.type_name}</div>` },
    { key: 'summary', label: 'Trích yếu', def: true, cell: (d) => html`<div class="${d.my_pending ? 'bold' : ''}">${d.summary}</div><div class="small muted">Soạn: ${d.drafter_name || ''}${d.signer_name ? `, ký: ${d.signer_name}` : ''}${d.version > 1 ? `, đã sửa đổi ${d.version - 1} lần` : ''}${d.tags.length ? html` ${tagBadges(d.tags)}` : ''}</div>
      ${d.my_pending ? badge(d.require_confirm ? 'Chưa xác nhận đã đọc' : 'Chưa đọc', 'red') : ''}` },
    { key: 'dept', label: 'Đơn vị soạn', def: true, cls: 'small', cell: (d) => d.dept_name || '' },
    { key: 'reads', label: 'Đã đọc', def: true, cls: 'small nowrap', cell: (d) => (d.rec_total !== undefined && d.status === 'issued' ? html`${d.require_confirm ? d.rec_confirmed : d.rec_read}/${d.rec_total}<div class="doc-mini-bar">${progressBar(d.rec_total ? ((d.require_confirm ? d.rec_confirmed : d.rec_read) / d.rec_total) * 100 : 0, 'green')}</div>` : html`<span class="muted">—</span>`) },
    { key: 'status', label: 'Trạng thái', def: true, cell: (d) => statusBadge(mapOf(m.intStatus, INT_COLOR), d.status) },
    { key: 'effective', label: 'Ngày hiệu lực', def: false, cls: 'nowrap small', cell: (d) => fmtDate(d.effective_date) },
    ...commonCols(m, 'internal'),
  ];
  const cols = activeCols('internal', COLS);
  el.innerHTML = String(html`${shell(m, 'internal', { actions: html`<a class="btn" href="#/docs/numbers?new=1">${icon('hash', 'sm')} Xin số</a><button class="btn primary" data-act="new">${icon('plus', 'sm')} Soạn văn bản nội bộ</button>` })}
    <div style="${twoCol}">${internalTree(m, counts, q, link)}
    <div style="flex:1 1 600px;min-width:0">
      <div class="filters"><div class="btn-group">${scopes.map((s) => html`<a class="btn sm ${s.key === scope ? 'active' : ''}" href="${link({ scope: s.key })}">${s.label}${s.count ? html` <span class="badge ${s.hot ? 'red' : 'gray'}">${s.count}</span>` : ''}</a>`)}</div></div>
      <div class="filters">
        <input type="search" placeholder="Tìm trích yếu, số ký hiệu, nội dung…" value="${q.q || ''}" data-f="q">
        <select data-f="status">${opt('', 'Mọi trạng thái', q.status)}${opt('open', 'Chưa ban hành', q.status)}${Object.entries(m.intStatus).map(([k, l]) => opt(k, l, q.status))}</select>
        <select data-f="dept_id">${opt('', 'Mọi đơn vị soạn', q.dept_id)}${store.depts.map((x) => opt(x.id, x.name, q.dept_id))}</select>
        <div class="ml-auto row"><span class="small muted">${book ? `${book.name}, ` : ''}${rows.length} văn bản</span><button class="btn sm" data-act="cols" title="Chọn cột hiển thị">${icon('columns', 'sm')}</button><button class="btn sm" data-act="csv" title="Xuất Excel">${icon('download', 'sm')}</button></div>
      </div>
      ${advPanel(m, 'internal', q, html`<label>Ban hành từ <input type="date" data-f="from" value="${q.from || ''}"></label><label>đến <input type="date" data-f="to" value="${q.to || ''}"></label>`)}
      ${rows.length ? colTable(cols, rows, (d) => d.id)
    : html`<div class="card">${empty(scope === 'unread' ? 'Không có văn bản nội bộ chưa đọc' : 'Không có văn bản nội bộ', 'file-text')}</div>`}
    </div></div>`);
  bindShell(el, ctx);
  $$('[data-f], [data-cff], [data-cfv]', el).forEach((i) => i.addEventListener('change', () => applyFilters(el, ctx, m, 'internal', { scope })));
  on(el, 'click', '[data-id]', (e, t) => ctx.navigate(`/docs/internal/${t.dataset.id}`));
  on(el, 'click', '[data-act=csv]', () => XLSX('/api/docs/internal', filter));
  on(el, 'click', '[data-act=cols]', () => chooseCols('internal', COLS, () => ctx.setQuery({}, { replace: true })));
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
    <div class="card" data-links></div>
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
  mountLinks($('[data-links]', el), 'internal', d.id, m);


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

// =====================================================================================================
// ĐỢT 3: HIỆU LỰC & LIÊN KẾT, NHÃN, TRƯỜNG TÙY CHỈNH, VĂN BẢN MẬT (CHỈ XEM), GỬI THƯ ĐIỆN TỬ, CẤP SỐ, THIẾT LẬP, NHẬP EXCEL
// =====================================================================================================
const VAL_COLOR = { active: 'green', pending: 'orange', expired: 'gray' };
const RES_COLOR = { pending: 'orange', approved: 'blue', used: 'green', rejected: 'red', cancelled: 'gray' };
const TAG_COLORS = { blue: 'Xanh dương', green: 'Xanh lá', orange: 'Cam', red: 'Đỏ', violet: 'Tím', cyan: 'Xanh ngọc', gray: 'Xám' };
const KIND_NAME = { in: 'Văn bản đến', out: 'Văn bản đi', internal: 'Văn bản nội bộ' };
const SEND_STATE = { queued: ['Đã xếp hàng gửi', 'blue'], downloaded: ['Đã tải', 'green'], expired: ['Hết hạn', 'gray'], revoked: ['Đã thu hồi', 'red'], failed: ['Lỗi gửi', 'red'] };
const tagBadges = (list) => html`${(list || []).map((t) => html`<span class="badge ${typeof t === 'object' ? t.color || 'blue' : 'blue'} doc-tag">${icon('flag', 'sm')} ${typeof t === 'object' ? t.name : t}</span>`)}`;
const validityBadge = (m, v) => (v ? badge(m.validity[v], VAL_COLOR[v]) : '');
const XLSX = (url, params) => download(`${url}${qs({ ...params, format: 'xlsx' })}`);

// ------------------------------------------------------------------ Trường bổ sung trong biểu mẫu
const cfDefs = (m, kind) => ((m.customFields && m.customFields[kind]) || []);
function cfField(m, f) {
  const typeNote = f.type_code ? `Chỉ áp dụng cho ${typeName(m, f.type_code).toLowerCase()}` : '';
  const base = { name: `cf__${f.code}`, label: f.label, required: !!f.required, help: [f.help, typeNote].filter(Boolean).join('. ') || undefined };
  if (f.field_type === 'select') return { ...base, type: 'select', options: f.options.map((o) => ({ value: o, label: o })) };
  if (f.field_type === 'textarea') return { ...base, type: 'textarea', rows: 2, full: true };
  if (f.field_type === 'number') return { ...base, type: 'number' };
  if (f.field_type === 'date') return { ...base, type: 'date' };
  return { ...base, type: 'text' };
}
/** Các trường: hiệu lực, nhãn (khi tạo mới), trường tùy chỉnh, độ mật mở rộng. */
function extraFields(m, kind, { create = true, secret = false, validity = true } = {}) {
  const out = [{ type: 'section', label: 'Hiệu lực, nhãn và thông tin bổ sung' }];
  if (validity) out.push({ name: 'effective_date', label: 'Ngày có hiệu lực', type: 'date' }, { name: 'expiry_date', label: 'Ngày hết hiệu lực', type: 'date', help: 'Để trống nếu chưa xác định; văn bản bị thay thế, bãi bỏ tự ghi ngày hết hiệu lực' });
  if (create && m.tags && m.tags.length) out.push({ name: 'tag_ids', label: 'Nhãn', type: 'checks', options: m.tags.map((t) => ({ value: t.id, label: t.name })) });
  for (const f of cfDefs(m, kind)) out.push(cfField(m, f));
  if (secret) {
    out.push({ name: 'secret_until', label: 'Thời hạn bảo vệ bí mật nhà nước đến ngày', type: 'date', hidden: true,
      help: `Để trống: tự tính theo độ mật (Mật ${m.secretTermYears.confidential} năm, Tối mật ${m.secretTermYears.secret} năm, Tuyệt mật ${m.secretTermYears.top_secret} năm — Điều 19 Luật Bảo vệ bí mật nhà nước 2018)` },
    { name: 'secret_marks', label: 'Chỉ dẫn phạm vi lưu hành', type: 'checks', hidden: true, options: Object.entries(m.secretMarks).map(([value, label]) => ({ value, label })) });
  }
  return out;
}
function extraShow(m, kind, form, v) {
  for (const f of cfDefs(m, kind)) form.show(`cf__${f.code}`, !f.type_code || f.type_code === v.type_code);
  const sec = v.secrecy && v.secrecy !== 'normal';
  form.show('secret_until', !!sec); form.show('secret_marks', !!sec);
}
function extraValues(m, kind, doc) {
  const out = {};
  if (!doc) return out;
  for (const f of cfDefs(m, kind)) out[`cf__${f.code}`] = doc.custom ? doc.custom[f.code] ?? '' : '';
  if (doc.secret_marks) out.secret_marks = doc.secret_marks;
  return out;
}
/** Gom giá trị trường tùy chỉnh vào body.custom, nhãn vào tag_ids. */
function collectExtra(m, kind, v) {
  const custom = {};
  for (const f of cfDefs(m, kind)) {
    const k = `cf__${f.code}`;
    if (!f.type_code || f.type_code === v.type_code) custom[f.code] = v[k] === '' || v[k] === undefined ? null : v[k];
    delete v[k];
  }
  v.custom = custom;
  if (v.tag_ids) v.tag_ids = nums(v.tag_ids);
  if (!v.secrecy || v.secrecy === 'normal') { delete v.secret_until; delete v.secret_marks; }
  for (const k of ['effective_date', 'expiry_date', 'secret_until']) if (v[k] === '') v[k] = null;
  return v;
}

// ------------------------------------------------------------------ Danh sách: chọn cột, tìm kiếm nâng cao
function colStore(kind) { try { const v = JSON.parse(localStorage.getItem(`docs.cols.${kind}`) || 'null'); return Array.isArray(v) ? v : null; } catch (_) { return null; } }
function activeCols(kind, cols) { const v = colStore(kind); return v ? cols.filter((c) => v.includes(c.key)) : cols.filter((c) => c.def); }
async function chooseCols(kind, cols, onDone) {
  const r = await formModal({
    title: 'Chọn cột hiển thị', size: 'sm', values: { cols: activeCols(kind, cols).map((c) => c.key) }, submitText: 'Áp dụng',
    fields: [{ name: 'cols', label: 'Cột', type: 'checks', options: cols.map((c) => ({ value: c.key, label: c.label })) }],
    onSubmit: (v) => { if (!v.cols.length) throw new Error('Chọn ít nhất một cột'); return v; },
  });
  if (r) { localStorage.setItem(`docs.cols.${kind}`, JSON.stringify(r.cols)); onDone(); }
}
const cfCols = (m, kind) => cfDefs(m, kind).map((f) => ({ key: `cf:${f.code}`, label: f.label, def: false, cell: (d) => (d.custom && d.custom[f.code] !== undefined ? String(d.custom[f.code]) : '') }));
const commonCols = (m, kind) => [
  { key: 'validity', label: 'Hiệu lực', def: false, cell: (d) => validityBadge(m, d.validity) },
  { key: 'tags', label: 'Nhãn', def: false, cell: (d) => tagBadges(d.tags) },
  ...cfCols(m, kind),
];
function colTable(cols, rows, rowAttr) {
  return html`<div class="table-wrap"><table class="table"><thead><tr>${cols.map((c) => html`<th>${c.label}</th>`)}</tr></thead>
    <tbody>${rows.map((d) => html`<tr class="clickable" data-id="${rowAttr(d)}">${cols.map((c) => html`<td class="${c.cls || ''}">${c.cell(d)}</td>`)}</tr>`)}</tbody></table></div>`;
}
/** Khối tìm kiếm nâng cao (thẻ <details>, ô lọc mang data-f như bộ lọc thường). */
function advPanel(m, kind, q, extra) {
  const defs = cfDefs(m, kind);
  const curCf = defs.find((f) => q[`cf_${f.code}`] !== undefined && q[`cf_${f.code}`] !== '');
  const open = !!(curCf || q.validity || q.tag || q.issuer || q.doc_from || q.doc_to || q.secrecy || q.series || q.from || q.to);
  return html`<details class="doc-adv" ${open ? raw('open') : ''}><summary>${icon('filter', 'sm')} Tìm kiếm nâng cao</summary>
    <div class="filters">${extra}
      <select data-f="validity">${opt('', 'Mọi hiệu lực', q.validity)}${Object.entries(m.validity).map(([k, l]) => opt(k, l, q.validity))}</select>
      ${m.tags.length ? html`<select data-f="tag">${opt('', 'Mọi nhãn', q.tag)}${m.tags.map((t) => opt(t.id, t.name, q.tag))}</select>` : ''}
      ${defs.length ? html`<select data-cff>${opt('', 'Trường tùy chỉnh…', curCf ? curCf.code : '')}${defs.map((f) => opt(f.code, f.label, curCf ? curCf.code : ''))}</select>
        <input data-cfv placeholder="Giá trị cần tìm" value="${curCf ? q[`cf_${curCf.code}`] : ''}">` : ''}
    </div></details>`;
}
/** Áp dụng bộ lọc: các ô data-f + trường tùy chỉnh (xóa giá trị cf_ cũ). */
function applyFilters(el, ctx, m, kind, extra = {}) {
  const patch = { ...extra };
  $$('[data-f]', el).forEach((x) => { patch[x.dataset.f] = x.type === 'checkbox' ? (x.checked ? '1' : '') : x.value; });
  for (const f of cfDefs(m, kind)) patch[`cf_${f.code}`] = '';
  const cf = $('[data-cff]', el); const cv = $('[data-cfv]', el);
  if (cf && cf.value && cv && cv.value.trim()) patch[`cf_${cf.value}`] = cv.value.trim();
  ctx.setQuery(patch, { replace: true });
}
const cfQuery = (m, kind, q) => Object.fromEntries(cfDefs(m, kind).filter((f) => q[`cf_${f.code}`]).map((f) => [`cf_${f.code}`, q[`cf_${f.code}`]]));

// ------------------------------------------------------------------ Thẻ hiệu lực, liên kết, nhãn, trường tùy chỉnh
function mountLinks(host, kind, docId, m) {
  if (!host) return;
  const render = async () => {
    let x;
    try { x = await api.get(`/docs/links/${kind}/${docId}`); } catch (e) { host.innerHTML = String(html`<div class="card-body text-danger small">${e.message}</div>`); return; }
    host._x = x;
    const fieldsShown = x.fields.filter((f) => x.custom[f.code] !== undefined && x.custom[f.code] !== null && x.custom[f.code] !== '');
    host.innerHTML = String(html`<div class="card-head">${icon('link', 'sm')}<h3>Hiệu lực, liên kết văn bản</h3>
      ${x.can_manage ? html`<div class="actions"><button class="btn xs" data-lk="validity">${icon('edit', 'sm')} Hiệu lực</button><button class="btn xs" data-lk="add">${icon('plus', 'sm')} Liên kết</button></div>` : ''}</div>
      <div class="card-body">
        <div class="row wrap mb">${x.validity ? validityBadge(m, x.validity) : html`<span class="muted small">Chưa ban hành</span>`}${x.validity_note ? html`<span class="small muted">${x.validity_note}</span>` : ''}</div>
        <div class="detail-grid mb"><div class="k">Ngày có hiệu lực</div><div>${fmtDate(x.effective_date) || html`<span class="muted">—</span>`}</div>
          <div class="k">Ngày hết hiệu lực</div><div>${fmtDate(x.expiry_date) || html`<span class="muted">—</span>`}</div></div>
        ${x.relations.length ? html`<div class="doc-rel-list">${x.relations.map((r) => html`<div class="doc-rel">
          <div class="grow"><div class="small bold">${r.label}</div>
            <div>${r.other.can_view ? html`<a href="#${r.other.link}">${r.other.label}</a>` : r.other.label}${r.other.summary ? html`<div class="small muted">${r.other.summary}</div>` : ''}</div>
            ${r.note ? html`<div class="small muted">Ghi chú: ${r.note}</div>` : ''}</div>
          ${validityBadge(m, r.other.validity)}
          ${x.can_manage ? html`<button class="btn xs ghost" data-lk-rm="${r.id}" title="Gỡ liên kết">${icon('x', 'sm')}</button>` : ''}</div>`)}</div>`
    : html`<div class="small muted mb">Chưa có liên kết thay thế, sửa đổi, bổ sung hoặc bãi bỏ.</div>`}
        <div class="row wrap mt"><span class="small bold">Nhãn:</span>${x.tags.length ? tagBadges(x.tags) : html`<span class="small muted">Chưa gắn</span>`}
          ${x.can_tag ? html`<button class="btn xs ghost" data-lk="tags">${icon('edit', 'sm')} Gắn nhãn</button>` : ''}</div>
        ${x.fields.length ? html`<div class="detail-grid mt">${fieldsShown.map((f) => html`<div class="k">${f.label}</div><div class="pre">${f.field_type === 'date' ? fmtDate(x.custom[f.code]) : String(x.custom[f.code])}</div>`)}</div>
          ${x.can_manage ? html`<button class="btn xs ghost mt" data-lk="custom">${icon('edit', 'sm')} Thông tin bổ sung</button>` : ''}` : ''}
      </div>`);
  };
  if (!host.dataset.bound) {
    host.dataset.bound = '1';
    on(host, 'click', '[data-lk=add]', async () => {
      let opts = [];
      try { opts = await api.get('/docs/links/options'); } catch (e) { toastError(e); return; }
      opts = opts.filter((o) => !(o.kind === kind && o.id === Number(docId)));
      const r = await formModal({
        title: 'Liên kết văn bản', size: 'lg', values: { rel_type: 'replace' },
        intro: html`<div class="small muted">Văn bản này <b>thay thế / sửa đổi, bổ sung / bãi bỏ</b> văn bản được chọn. Thay thế, bãi bỏ: văn bản được chọn tự hết hiệu lực từ ngày văn bản này có hiệu lực (văn bản đi, nội bộ: áp dụng khi ban hành).</div>`,
        fields: [
          { name: 'rel_type', label: 'Văn bản này', type: 'select', required: true, options: Object.entries(m.relTypes).map(([value, label]) => ({ value, label })) },
          { name: 'target', label: 'Văn bản được liên kết', type: 'select', required: true, full: true, options: opts.map((o) => ({ value: `${o.kind}:${o.id}`, label: `[${KIND_NAME[o.kind]}] ${o.label}` })) },
          { name: 'effective_date', label: 'Ngày văn bản này có hiệu lực (để trống: theo văn bản)', type: 'date' },
          { name: 'note', label: 'Ghi chú (VD: sửa đổi Điều 3)', type: 'text' },
        ],
        onSubmit: (v) => { const [k, id] = String(v.target).split(':'); return api.post(`/docs/links/${kind}/${docId}`, { to_kind: k, to_id: Number(id), rel_type: v.rel_type, note: v.note || null, effective_date: v.effective_date || null }); },
      });
      if (r) { toast(r.expiry_applied ? `Đã liên kết; văn bản cũ hết hiệu lực từ ${fmtDate(r.expiry_applied)}` : 'Đã liên kết văn bản', 'success'); render(); }
    });
    on(host, 'click', '[data-lk-rm]', async (e, b) => {
      if (!(await confirmDialog('Gỡ liên kết này? Ngày hết hiệu lực do liên kết đặt sẽ được khôi phục.', { danger: true, okText: 'Gỡ liên kết' }))) return;
      try { await api.del(`/docs/links/${kind}/${docId}/${b.dataset.lkRm}`); toast('Đã gỡ liên kết', 'success'); render(); } catch (err) { toastError(err); }
    });
    on(host, 'click', '[data-lk=validity]', async () => {
      const x = host._x;
      const r = await formModal({
        title: 'Hiệu lực văn bản', size: 'sm', values: { effective_date: x.effective_date, expiry_date: x.expiry_date, validity_note: x.validity_note },
        fields: [{ name: 'effective_date', label: 'Ngày có hiệu lực', type: 'date' }, { name: 'expiry_date', label: 'Ngày hết hiệu lực', type: 'date' },
          { name: 'validity_note', label: 'Ghi chú hiệu lực', type: 'textarea', rows: 2, full: true }],
        onSubmit: (v) => api.put(`/docs/links/${kind}/${docId}/validity`, { effective_date: v.effective_date || null, expiry_date: v.expiry_date || null, validity_note: v.validity_note || null }),
      });
      if (r) { toast('Đã cập nhật hiệu lực', 'success'); render(); }
    });
    on(host, 'click', '[data-lk=tags]', async () => {
      const x = host._x;
      const r = await formModal({
        title: 'Gắn nhãn văn bản', size: 'sm', values: { tag_ids: x.tags.map((t) => String(t.id)) },
        fields: [{ name: 'tag_ids', label: 'Nhãn', type: 'checks', options: m.tags.map((t) => ({ value: t.id, label: t.name })) }],
        onSubmit: (v) => api.put(`/docs/tags-of/${kind}/${docId}`, { tag_ids: nums(v.tag_ids) }),
      });
      if (r) { toast('Đã gắn nhãn', 'success'); render(); }
    });
    on(host, 'click', '[data-lk=custom]', async () => {
      const x = host._x;
      const r = await formModal({
        title: 'Thông tin bổ sung', size: 'lg', values: Object.fromEntries(x.fields.map((f) => [`cf__${f.code}`, x.custom[f.code] ?? ''])),
        fields: x.fields.map((f) => cfField(m, f)),
        onSubmit: (v) => api.put(`/docs/custom/${kind}/${docId}`, { custom: Object.fromEntries(x.fields.map((f) => [f.code, v[`cf__${f.code}`] === '' ? null : v[`cf__${f.code}`]])) }),
      });
      if (r) { toast('Đã lưu thông tin bổ sung', 'success'); render(); }
    });
  }
  render();
}

// ------------------------------------------------------------------ Văn bản mật: tệp chỉ xem, dấu chìm
let pdfjsP = null;
function loadPdfjs() {
  if (!pdfjsP) pdfjsP = import('/vendor/pdfjs/pdf.min.mjs').then((x) => { x.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs'; return x; }).catch((e) => { pdfjsP = null; throw e; });
  return pdfjsP;
}
/** Xem bản có dấu chìm trong hộp thoại (vẽ lên canvas, không có nút tải của trình xem PDF). */
async function openSecureViewer(fileId, name) {
  const dlg = modal({ title: `Xem văn bản mật: ${name}`, size: 'xl', body: html`<div class="doc-secure-note small">${icon('lock', 'sm')} Chế độ chỉ xem. Mỗi trang có dấu chìm ghi họ tên, tên đăng nhập, thời điểm và địa chỉ IP của bạn; lượt xem được ghi nhật ký.</div><div class="doc-secure-viewer" data-v>${loading('Đang tạo bản xem có dấu chìm…')}</div>`, footer: html`<button class="btn" data-close>Đóng</button>` });
  const host = $('[data-v]', dlg.el);
  try {
    const pdfjs = await loadPdfjs();
    const doc = await pdfjs.getDocument({ url: `/api/docs/secure/file/${fileId}`, isEvalSupported: false, withCredentials: true }).promise;
    host.innerHTML = '';
    const width = Math.max(320, Math.min(860, host.clientWidth - 24 || 820));
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const vp = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
      const cv = document.createElement('canvas');
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = Math.floor(vp.width * dpr); cv.height = Math.floor(vp.height * dpr);
      cv.style.width = `${vp.width}px`; cv.style.height = `${vp.height}px`;
      cv.className = 'doc-secure-page';
      cv.addEventListener('contextmenu', (e) => e.preventDefault());
      host.appendChild(cv);
      await page.render({ canvasContext: cv.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined }).promise;
    }
  } catch (e) { host.innerHTML = String(html`<div class="text-danger">${e.message || 'Không hiển thị được văn bản'}</div>`); }
}
/** Khối tệp của văn bản mật (thay khối đính kèm thường): xem, tải bản có dấu chìm, tải bản gốc (nếu có quyền). */
function mountSecureFiles(host, kind, d, groups) {
  if (!host) return;
  const render = async () => {
    let x;
    try { x = await api.get(`/docs/secure/${kind}/${d.id}/files`); } catch (e) { host.innerHTML = String(html`<div class="text-danger small">${e.message}</div>`); return; }
    host._files = x.files;
    host.innerHTML = String(html`<div class="bold mb">${icon('lock', 'sm')} Tệp văn bản ${String(x.secrecy_label || '').toLowerCase()} – chỉ xem</div>
      <div class="doc-secure-note small mb">Không tải bản gốc qua hệ thống. Bản xem, bản tải đều có dấu chìm ghi họ tên, tên đăng nhập, thời điểm, IP người xem.${x.font_ok ? '' : ' (Máy chủ chưa có phông tiếng Việt: dấu chìm in không dấu.)'}</div>
      ${groups.map((g) => {
        const list = x.files.filter((f) => f.group === g.entity);
        return html`<div class="mb"><div class="small muted mb">${g.title}</div>
          ${list.length ? list.map((f) => html`<div class="file-row">${icon('paperclip', 'sm')}<span class="name">${f.original_name}</span><span class="muted small">${fmtSize(f.size)}</span>
            ${f.viewable ? html`<button class="btn xs" data-sv="${f.id}" title="Xem bản có dấu chìm">${icon('eye', 'sm')}</button>
              <a class="btn xs" href="/api/docs/secure/file/${f.id}?download=1" title="Tải bản có dấu chìm (PDF)">${icon('download', 'sm')}</a>` : html`<span class="small muted">Không xem trực tiếp được</span>`}
            ${x.can_original ? html`<a class="btn xs ghost" href="/api/docs/secure/file/${f.id}/original" title="Tải bản gốc (ghi nhật ký)">${icon('key', 'sm')}</a>` : ''}
            ${g.canUpload ? html`<button class="btn xs ghost" data-sdel="${f.id}" title="Xóa tệp">${icon('trash', 'sm')}</button>` : ''}</div>`)
          : html`<div class="small muted">Chưa có tệp</div>`}
          ${g.canUpload ? html`<label class="btn xs mt">${icon('upload', 'sm')} Tải tệp lên<input type="file" multiple hidden data-sup="${g.entity}"></label>` : ''}</div>`;
      })}`);
  };
  if (!host.dataset.bound) {
    host.dataset.bound = '1';
    on(host, 'click', '[data-sv]', (e, b) => { const f = (host._files || []).find((x) => String(x.id) === b.dataset.sv); openSecureViewer(b.dataset.sv, f ? f.original_name : ''); });
    on(host, 'click', '[data-sdel]', async (e, b) => {
      if (!(await confirmDialog('Xóa tệp này khỏi văn bản?', { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/files/${b.dataset.sdel}`); toast('Đã xóa tệp', 'success'); render(); } catch (err) { toastError(err); }
    });
    host.addEventListener('change', async (e) => {
      const inp = e.target.closest('[data-sup]');
      if (!inp || !inp.files.length) return;
      try { await api.upload(inp.files, { entity: `${inp.dataset.sup}_mat`, entity_id: d.id }); toast('Đã tải tệp lên', 'success'); render(); } catch (err) { toastError(err); }
    });
  }
  render();
}
/** Dòng thông tin độ mật mở rộng trên trang chi tiết. */
function secretInfo(m, d) {
  if (!isSecret(d)) return '';
  return html`<div class="k">Bảo vệ bí mật</div><div>${d.secret_until ? html`Đến ngày ${fmtDate(d.secret_until)}` : html`<span class="muted">Chưa xác định thời hạn</span>`}${(d.secret_marks || []).length ? html`<div class="small">${d.secret_marks.map((k) => m.secretMarks[k]).join(', ')}</div>` : ''}</div>`;
}

// ------------------------------------------------------------------ Gửi văn bản đi qua thư điện tử
async function openSendDialog(d, onDone) {
  let contacts = []; let info;
  try { [contacts, info] = await Promise.all([api.get('/docs/contacts'), api.get(`/docs/outgoing/${d.id}/sends`)]); } catch (e) { toastError(e); return; }
  const withMail = contacts.filter((c) => c.email);
  const r = await formModal({
    title: `Gửi văn bản ${d.symbol} qua thư điện tử`, size: 'lg', values: { days: info.link_days }, submitText: 'Gửi',
    intro: html`<div class="small muted">Hệ thống gửi <b>liên kết tải văn bản</b> (bản đã ký) có thời hạn tới nơi nhận bên ngoài; mỗi nơi nhận một mã riêng, ghi nhật ký lượt tải. Văn bản mật không gửi qua thư điện tử.</div>
      ${info.mail_configured ? '' : html`<div class="small text-danger mt">${icon('alert', 'sm')} Máy chủ thư (SMTP) chưa được cấu hình — quản trị hệ thống cần cấu hình trước khi gửi.</div>`}`,
    fields: [
      { name: 'contact_ids', label: 'Nơi nhận trong danh bạ', type: 'checks', options: withMail.map((c) => ({ value: c.id, label: `${c.name} (${c.email})` })), help: withMail.length ? '' : 'Danh bạ chưa có nơi nhận có thư điện tử — thêm tại Thiết lập, Danh bạ nơi nhận' },
      { name: 'emails', label: 'Địa chỉ khác (cách nhau dấu phẩy)', type: 'textarea', rows: 2, full: true },
      { name: 'days', label: 'Liên kết có hiệu lực (ngày)', type: 'number', min: 1, max: 60 },
      { name: 'message', label: 'Lời nhắn', type: 'textarea', rows: 2, full: true, placeholder: 'VD: Ban QLDA gửi văn bản để Quý cơ quan biết, phối hợp.' },
    ],
    onSubmit: (v) => api.post(`/docs/outgoing/${d.id}/send`, { contact_ids: nums(v.contact_ids), emails: v.emails || '', days: v.days || null, message: v.message || null }),
  });
  if (r) { toast(`Đã xếp hàng gửi tới ${r.count} nơi nhận`, 'success'); if (onDone) onDone(); }
}
async function mountSends(host, d) {
  if (!host) return;
  let info;
  try { info = await api.get(`/docs/outgoing/${d.id}/sends`); } catch (_) { host.hidden = true; return; }
  host.hidden = !info.items.length && !info.can_send;
  host.innerHTML = String(html`<div class="bold mb">${icon('mail', 'sm')} Gửi qua thư điện tử</div>
    ${info.items.length ? html`<div class="list">${info.items.map((s) => html`<div class="list-item"><div class="grow" style="min-width:0"><div class="ellipsis">${s.name || s.email}</div>
      <div class="small muted">${s.email}, ${fmtDateTime(s.sent_at)}, hạn ${fmtDateTime(s.expires_at)}${s.download_count ? `, ${s.download_count} lượt tải` : ''}</div></div>
      ${statusBadge(SEND_STATE, s.state)}${info.can_send && !s.revoked_at && s.state !== 'expired' ? html`<button class="btn xs ghost" data-revoke="${s.id}" title="Thu hồi liên kết">${icon('x', 'sm')}</button>` : ''}</div>`)}</div>`
    : html`<div class="small muted">Chưa gửi cho nơi nhận bên ngoài.</div>`}
    ${info.can_send ? html`<button class="btn sm mt" data-act="send">${icon('send', 'sm')} Gửi văn bản</button>` : ''}`);
  if (host.dataset.bound) return;
  host.dataset.bound = '1';
  on(host, 'click', '[data-act=send]', () => openSendDialog(d, () => mountSends(host, d)));
  on(host, 'click', '[data-revoke]', async (e, b) => {
    if (!(await confirmDialog('Thu hồi liên kết tải đã gửi? Nơi nhận không tải được nữa.', { danger: true, okText: 'Thu hồi' }))) return;
    try { await api.post(`/docs/sends/${b.dataset.revoke}/revoke`); toast('Đã thu hồi liên kết', 'success'); mountSends(host, d); } catch (err) { toastError(err); }
  });
}

// ------------------------------------------------------------------ Cấp số: yêu cầu giữ số, văn thư duyệt
function resForm(m, { kind = 'out', immediate = false } = {}) {
  const types = m.types.filter((t) => t.scope === 'all');
  return [
    { name: 'kind', label: 'Sổ', type: 'radio', required: true, full: true, options: [{ value: 'out', label: 'Văn bản đi (dãy số của cơ quan)' }, { value: 'internal', label: 'Văn bản nội bộ (theo sổ)' }] },
    { name: 'book_id', label: 'Sổ văn bản nội bộ', type: 'select', numeric: true, options: (m.books || []).map((b) => ({ value: b.id, label: b.name })) },
    { name: 'type_code', label: 'Loại văn bản', type: 'select', required: true, options: types.map((t) => ({ value: t.code, label: t.name })) },
    { name: 'dept_id', label: 'Đơn vị soạn thảo', type: 'department', required: true },
    { name: 'secrecy', label: 'Độ mật (văn bản mật dùng dãy số riêng)', type: 'select', options: Object.entries(m.secrecy).map(([value, label]) => ({ value, label })) },
    { name: 'expected_date', label: 'Ngày dự kiến ban hành', type: 'date' },
    { name: 'summary', label: 'Trích yếu văn bản', type: 'textarea', rows: 2, required: true, full: true },
    { name: 'note', label: 'Ghi chú cho văn thư', type: 'text', full: true },
    { name: 'symprev', type: 'html', html: html`<div class="small">Số gợi ý hiện tại: <b data-resprev>…</b></div>` },
    immediate ? { name: 'immediate', label: 'Cấp ngay', type: 'checkbox', checkLabel: 'Cấp số ngay (văn thư)' } : null,
  ].filter(Boolean).map((f) => (f.name === 'kind' ? { ...f, value: kind } : f));
}
const resPreview = debounce(async (v, form) => {
  const sp = $('[data-resprev]', form.container);
  if (!sp || !v.type_code || !v.dept_id || (v.kind === 'internal' && !v.book_id)) { if (sp) sp.textContent = '…'; return; }
  try { const s = await api.get('/docs/numbers/suggest', { kind: v.kind, type_code: v.type_code, dept_id: v.dept_id, book_id: v.book_id, secrecy: v.secrecy }); sp.textContent = s.symbol; } catch (e) { sp.textContent = e.message; }
}, 300);
async function openResRequest(ctx, m, values = {}) {
  const canNow = m.perms.issue || m.perms.intIssue;
  const r = await formModal({
    title: 'Yêu cầu giữ số văn bản', size: 'lg', values: { kind: 'out', type_code: 'CV', dept_id: store.me.department_id, secrecy: 'normal', expected_date: todayStr(), ...values }, submitText: 'Gửi yêu cầu',
    intro: html`<div class="small muted">Văn thư duyệt cấp số (số kế tiếp trong sổ, kiểm trùng số và ký hiệu). Sau khi được cấp, tạo văn bản từ số đã cấp. Số đã cấp nếu không dùng phải báo văn thư hủy để ghi chú trong sổ.</div>`,
    fields: resForm(m, { immediate: canNow }),
    onChange: (v, form) => { form.show('book_id', v.kind === 'internal'); form.show('secrecy', v.kind === 'out'); resPreview(v, form); },
    onSubmit: (v) => { if (v.kind === 'internal' && !v.book_id) throw new Error('Chọn sổ văn bản nội bộ'); const b = { ...v }; delete b.symprev; return api.post('/docs/numbers', b); },
  });
  if (r) { toast(r.status === 'approved' ? `Đã cấp số ${r.symbol}` : 'Đã gửi yêu cầu giữ số tới văn thư', 'success'); ctx.setQuery({ scope: 'mine', id: '' }, { replace: true }); }
}
async function openResApprove(ctx, x) {
  const d = await api.get(`/docs/numbers/${x.id}`);
  const y = Number((d.expected_date || todayStr()).slice(0, 4));
  const r = await formModal({
    title: 'Duyệt cấp số', size: 'sm', values: { number: d.suggest ? d.suggest.number : '', year: y }, submitText: 'Cấp số',
    intro: html`<div class="small"><div><b>${d.type_name}</b>: ${d.summary}</div><div class="muted">${d.series_label}, ${d.dept_name || ''}, yêu cầu của ${d.requested_by_name}</div>
      <div class="mt">Số gợi ý: <b>${d.suggest ? d.suggest.symbol : d.suggest_error || '—'}</b></div><div class="mt" data-chk></div></div>`,
    fields: [{ name: 'number', label: 'Số cấp (có thể đổi, hệ thống kiểm trùng)', type: 'number', min: 1, required: true }, { name: 'year', label: 'Năm', type: 'number', min: 2000, max: 2100, required: true },
      { name: 'note', label: 'Ghi chú', type: 'text', full: true }],
    onChange: debounce(async (v, form) => {
      const host = $('[data-chk]');
      if (!host || !v.number) return;
      try {
        const c = await api.get('/docs/numbers/suggest', { kind: d.kind, type_code: d.type_code, dept_id: d.dept_id, book_id: d.book_id, secrecy: d.secrecy, number: v.number, year: v.year, except: d.id });
        host.innerHTML = String(c.check.ok ? html`<span class="text-success">${icon('check', 'sm')} Số ${c.check.symbol} chưa được dùng</span>` : html`<span class="text-danger">${icon('alert', 'sm')} ${c.check.reason}</span>`);
      } catch (e) { host.textContent = e.message; }
    }, 300),
    onSubmit: (v) => api.post(`/docs/numbers/${x.id}/approve`, { number: v.number, year: v.year, note: v.note || null }),
  });
  if (r) { toast(`Đã cấp số ${r.symbol}`, 'success'); ctx.setQuery({}, { replace: true }); }
}
async function useReservation(ctx, x) {
  if (x.kind === 'out') openOutgoingForm(ctx, { values: { type_code: x.type_code, dept_id: x.dept_id, secrecy: x.secrecy, summary: x.summary, reservation_id: x.id, _resSymbol: x.symbol } });
  else openInternalForm(ctx, null, { bookId: x.book_id, reservation: x });
}
async function numbersPage(el, ctx) {
  ctx.setTitle('Cấp số văn bản');
  const m = await meta(true);
  const q = ctx.query;
  const issuer = m.perms.issue || m.perms.intIssue;
  const scope = q.scope || (issuer ? 'pending' : 'mine');
  const [counts, rows] = await Promise.all([api.get('/docs/numbers/counts'), api.get('/docs/numbers', { scope: scope === 'all' ? '' : scope, status: q.status, kind: q.kind, q: q.q })]);
  const link = (patch) => `#/docs/numbers${qs({ ...q, ...patch })}`;
  const scopes = [
    issuer ? { key: 'pending', label: 'Chờ duyệt cấp số', count: counts.pending, hot: true } : null,
    { key: 'mine', label: 'Tôi yêu cầu', count: counts.mine },
    { key: 'all', label: issuer ? 'Tất cả' : 'Tất cả của tôi' },
  ].filter(Boolean);
  el.innerHTML = String(html`${shell(m, 'numbers', { actions: html`<button class="btn primary" data-act="newres">${icon('hash', 'sm')} Yêu cầu giữ số</button>` })}
    <div class="filters"><div class="btn-group">${scopes.map((s) => html`<a class="btn sm ${s.key === scope ? 'active' : ''}" href="${link({ scope: s.key })}">${s.label}${s.count ? html` <span class="badge ${s.hot ? 'red' : 'gray'}">${s.count}</span>` : ''}</a>`)}</div></div>
    <div class="filters">
      <input type="search" placeholder="Tìm trích yếu, số ký hiệu…" value="${q.q || ''}" data-f="q">
      <select data-f="kind">${opt('', 'Mọi sổ', q.kind)}${opt('out', 'Văn bản đi', q.kind)}${opt('internal', 'Văn bản nội bộ', q.kind)}</select>
      <select data-f="status">${opt('', 'Mọi trạng thái', q.status)}${Object.entries(m.resStatus).map(([k, l]) => opt(k, l, q.status))}</select>
      <div class="ml-auto row"><span class="small muted">${rows.length} yêu cầu</span><button class="btn sm" data-act="xlsx" title="Xuất Excel">${icon('download', 'sm')}</button></div>
    </div>
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Sổ</th><th>Loại, trích yếu</th><th>Đơn vị</th><th>Người yêu cầu</th><th>Số, ký hiệu</th><th>Trạng thái</th><th></th></tr></thead>
      <tbody>${rows.map((x) => html`<tr data-row="${x.id}" class="${String(q.id) === String(x.id) ? 'doc-row-hl' : ''}">
        <td class="small">${x.kind === 'out' ? 'Văn bản đi' : 'Nội bộ'}<div class="muted">${x.series_label}</div></td>
        <td><div class="small muted">${x.type_name}</div><div>${x.summary}</div>${x.note ? html`<div class="small muted">${x.note}</div>` : ''}${x.decision_note ? html`<div class="small muted">Văn thư: ${x.decision_note}</div>` : ''}</td>
        <td class="small">${x.dept_name || ''}</td>
        <td class="small">${x.requested_by_name}<div class="muted">${fmtDateTime(x.requested_at)}</div></td>
        <td class="nowrap bold">${x.symbol || html`<span class="muted">—</span>`}${x.used_kind && x.used_id ? html`<div class="small"><a href="#${KIND_LINK[x.used_kind](x.used_id)}">Văn bản đã tạo</a></div>` : x.source_module ? html`<div class="small muted">Dùng cho ${x.source_module}</div>` : ''}</td>
        <td>${statusBadge(mapOf(m.resStatus, RES_COLOR), x.status)}</td>
        <td class="nowrap">${x.can_decide ? html`<button class="btn xs primary" data-approve="${x.id}">Cấp số</button> <button class="btn xs" data-reject="${x.id}">Từ chối</button>` : ''}
          ${x.can_use ? html`<button class="btn xs primary" data-use="${x.id}">Tạo văn bản</button>` : ''}
          ${x.can_cancel ? html` <button class="btn xs ghost" data-cancel="${x.id}" title="Hủy">${icon('x', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty(scope === 'pending' ? 'Không có yêu cầu giữ số chờ duyệt' : 'Chưa có yêu cầu giữ số', 'hash')}</div>`}`);
  bindShell(el, ctx);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => { const patch = {}; $$('[data-f]', el).forEach((x) => { patch[x.dataset.f] = x.value; }); ctx.setQuery(patch, { replace: true }); }));
  const find = (id) => rows.find((x) => String(x.id) === String(id));
  on(el, 'click', '[data-act=newres]', () => openResRequest(ctx, m));
  on(el, 'click', '[data-act=xlsx]', () => XLSX('/api/docs/numbers', { scope: scope === 'all' ? '' : scope, status: q.status, kind: q.kind, q: q.q }));
  on(el, 'click', '[data-approve]', (e, b) => openResApprove(ctx, find(b.dataset.approve)).catch(toastError));
  on(el, 'click', '[data-use]', (e, b) => useReservation(ctx, find(b.dataset.use)));
  on(el, 'click', '[data-reject]', async (e, b) => {
    const reason = await promptDialog({ title: 'Từ chối yêu cầu giữ số', label: 'Lý do', required: true, multiline: true, okText: 'Từ chối' });
    if (reason) { try { await api.post(`/docs/numbers/${b.dataset.reject}/reject`, { reason }); toast('Đã từ chối', 'success'); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); } }
  });
  on(el, 'click', '[data-cancel]', async (e, b) => {
    const x = find(b.dataset.cancel);
    const reason = await promptDialog({ title: x.status === 'approved' ? `Hủy số đã cấp ${x.symbol}` : 'Hủy yêu cầu giữ số', label: 'Lý do (ghi chú trong sổ)', multiline: true, okText: 'Hủy yêu cầu' });
    if (reason !== null) { try { await api.post(`/docs/numbers/${x.id}/cancel`, { reason }); toast('Đã hủy', 'success'); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); } }
  });
  if (q.new === '1') { history.replaceState(null, '', link({ new: '' })); openResRequest(ctx, m); }
}

// ------------------------------------------------------------------ Thiết lập: trường tùy chỉnh, nhãn, danh bạ, mẫu in, nhật ký gửi
const SETUP_TABS = [['fields', 'Trường tùy chỉnh', 'list'], ['tags', 'Nhãn', 'flag'], ['contacts', 'Danh bạ nơi nhận', 'mail'], ['templates', 'Mẫu in Word', 'printer'], ['sends', 'Nhật ký gửi thư', 'send']];
async function setupPage(el, ctx) {
  ctx.setTitle('Thiết lập văn bản');
  const m = await meta(true);
  const q = ctx.query;
  const tab = SETUP_TABS.some(([k]) => k === q.tab) ? q.tab : 'fields';
  const reload = () => ctx.setQuery({}, { replace: true });
  let body = '';
  if (!m.perms.setup && tab !== 'sends') { el.innerHTML = String(html`${shell(m, 'setup')}<div class="card">${empty('Chỉ văn thư hoặc quản trị được thiết lập danh mục văn bản', 'lock')}</div>`); bindShell(el, ctx); return; }
  if (tab === 'fields') {
    const rows = await api.get('/docs/custom-fields', { all: '1' });
    body = html`<div class="card"><div class="card-head"><h3>Trường tùy chỉnh theo sổ, loại văn bản</h3><div class="actions"><button class="btn sm primary" data-act="cf-new">${icon('plus', 'sm')} Thêm trường</button></div></div>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Sổ</th><th>Áp dụng loại</th><th>Tên trường</th><th>Kiểu</th><th>Bắt buộc</th><th>Trạng thái</th><th></th></tr></thead>
        <tbody>${rows.map((f) => html`<tr><td>${KIND_NAME[f.kind]}</td><td class="small">${f.type_code ? typeName(m, f.type_code) : 'Mọi loại'}</td><td><b>${f.label}</b>${f.options.length ? html`<div class="small muted">${f.options.join(', ')}</div>` : ''}</td>
          <td class="small">${m.cfTypes[f.field_type]}</td><td>${f.required ? 'Có' : ''}</td><td>${f.active ? badge('Đang dùng', 'green') : badge('Ngừng', 'gray')}</td>
          <td class="nowrap"><button class="btn xs" data-cf-edit="${f.id}">${icon('edit', 'sm')}</button> <button class="btn xs ghost" data-cf-del="${f.id}">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>`
      : html`<div class="card-body">${empty('Chưa có trường tùy chỉnh', 'list')}</div>`}</div>`;
    const cfFields = (edit) => [
      edit ? null : { name: 'kind', label: 'Sổ văn bản', type: 'select', required: true, options: Object.entries(KIND_NAME).map(([value, label]) => ({ value, label })) },
      { name: 'type_code', label: 'Áp dụng cho loại (để trống: mọi loại)', type: 'select', options: m.types.map((t) => ({ value: t.code, label: t.name })) },
      { name: 'label', label: 'Tên trường', required: true },
      { name: 'field_type', label: 'Kiểu dữ liệu', type: 'select', required: true, options: Object.entries(m.cfTypes).map(([value, label]) => ({ value, label })) },
      { name: 'options_text', label: 'Các lựa chọn (mỗi dòng một lựa chọn)', type: 'textarea', rows: 3, full: true },
      { name: 'help', label: 'Hướng dẫn nhập', full: true },
      { name: 'required', label: 'Bắt buộc', type: 'checkbox', checkLabel: 'Bắt buộc nhập' },
      { name: 'active', label: 'Trạng thái', type: 'checkbox', checkLabel: 'Đang dùng' },
      { name: 'sort_order', label: 'Thứ tự', type: 'number', min: 0 },
    ].filter(Boolean);
    const toBody = (v) => { const b = { ...v, options: String(v.options_text || '').split('\n').map((s) => s.trim()).filter(Boolean), type_code: v.type_code || '' }; delete b.options_text; if (b.sort_order === null) delete b.sort_order; return b; };
    on(el, 'click', '[data-act=cf-new]', async () => {
      const r = await formModal({ title: 'Thêm trường tùy chỉnh', values: { kind: 'in', field_type: 'text', active: true }, fields: cfFields(false),
        onChange: (v, form) => form.show('options_text', v.field_type === 'select'), onSubmit: (v) => api.post('/docs/custom-fields', toBody(v)) });
      if (r) { META = null; toast('Đã thêm trường', 'success'); reload(); }
    });
    on(el, 'click', '[data-cf-edit]', async (e, b) => {
      const f = rows.find((x) => String(x.id) === b.dataset.cfEdit);
      const r = await formModal({ title: `Sửa trường: ${f.label}`, values: { ...f, type_code: f.type_code || '', options_text: f.options.join('\n') }, fields: cfFields(true),
        onChange: (v, form) => form.show('options_text', v.field_type === 'select'), onSubmit: (v) => api.put(`/docs/custom-fields/${f.id}`, toBody(v)) });
      if (r) { META = null; toast('Đã lưu', 'success'); reload(); }
    });
    on(el, 'click', '[data-cf-del]', async (e, b) => {
      if (!(await confirmDialog('Xóa trường này? Giá trị đã nhập trong các văn bản vẫn được giữ trong dữ liệu.', { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/docs/custom-fields/${b.dataset.cfDel}`); META = null; toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
    });
  } else if (tab === 'tags') {
    const rows = await api.get('/docs/tags');
    body = html`<div class="card"><div class="card-head"><h3>Nhãn văn bản</h3><div class="actions"><button class="btn sm primary" data-act="tag-new">${icon('plus', 'sm')} Thêm nhãn</button></div></div>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Nhãn</th><th class="num">Số văn bản</th><th>Thứ tự</th><th></th></tr></thead>
        <tbody>${rows.map((t) => html`<tr><td>${tagBadges([t])}</td><td class="num">${t.count}</td><td>${t.sort_order}</td>
          <td class="nowrap"><button class="btn xs" data-tag-edit="${t.id}">${icon('edit', 'sm')}</button> <button class="btn xs ghost" data-tag-del="${t.id}">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>`
      : html`<div class="card-body">${empty('Chưa có nhãn', 'flag')}</div>`}</div>`;
    const tf = [{ name: 'name', label: 'Tên nhãn', required: true }, { name: 'color', label: 'Màu', type: 'select', options: Object.entries(TAG_COLORS).map(([value, label]) => ({ value, label })) }, { name: 'sort_order', label: 'Thứ tự', type: 'number', min: 0 }];
    on(el, 'click', '[data-act=tag-new]', async () => { const r = await formModal({ title: 'Thêm nhãn', size: 'sm', values: { color: 'blue', sort_order: rows.length + 1 }, fields: tf, onSubmit: (v) => api.post('/docs/tags', v) }); if (r) { META = null; reload(); } });
    on(el, 'click', '[data-tag-edit]', async (e, b) => { const t = rows.find((x) => String(x.id) === b.dataset.tagEdit); const r = await formModal({ title: 'Sửa nhãn', size: 'sm', values: t, fields: tf, onSubmit: (v) => api.put(`/docs/tags/${t.id}`, v) }); if (r) { META = null; reload(); } });
    on(el, 'click', '[data-tag-del]', async (e, b) => {
      if (!(await confirmDialog('Xóa nhãn này khỏi mọi văn bản?', { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/docs/tags/${b.dataset.tagDel}`); META = null; reload(); } catch (err) { toastError(err); }
    });
  } else if (tab === 'contacts') {
    const rows = await api.get('/docs/contacts', { all: '1', q: q.q });
    body = html`<div class="card"><div class="card-head"><h3>Danh bạ cơ quan, tổ chức nhận văn bản</h3><div class="actions"><button class="btn sm primary" data-act="ct-new">${icon('plus', 'sm')} Thêm nơi nhận</button></div></div>
      <div class="card-body tight"><div class="filters"><input type="search" placeholder="Tìm tên, thư điện tử, nhóm…" value="${q.q || ''}" data-ctq></div></div>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Tên cơ quan, tổ chức</th><th>Thư điện tử</th><th>Nhóm</th><th>Địa chỉ, điện thoại</th><th>Trạng thái</th><th></th></tr></thead>
        <tbody>${rows.map((c) => html`<tr><td><b>${c.name}</b>${c.note ? html`<div class="small muted">${c.note}</div>` : ''}</td><td class="small">${c.email || html`<span class="muted">Chưa có</span>`}</td><td class="small">${c.group_name || ''}</td>
          <td class="small">${c.address || ''}${c.phone ? html`<div>${c.phone}</div>` : ''}</td><td>${c.active ? badge('Đang dùng', 'green') : badge('Ngừng', 'gray')}</td>
          <td class="nowrap"><button class="btn xs" data-ct-edit="${c.id}">${icon('edit', 'sm')}</button> <button class="btn xs ghost" data-ct-del="${c.id}">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>`
      : html`<div class="card-body">${empty('Chưa có nơi nhận trong danh bạ', 'mail')}</div>`}</div>`;
    const cf = [{ name: 'name', label: 'Tên cơ quan, tổ chức', required: true, full: true }, { name: 'email', label: 'Thư điện tử', type: 'email' }, { name: 'group_name', label: 'Nhóm (VD: Sở, ngành)' },
      { name: 'phone', label: 'Điện thoại' }, { name: 'address', label: 'Địa chỉ', full: true }, { name: 'note', label: 'Ghi chú', full: true }, { name: 'active', label: 'Trạng thái', type: 'checkbox', checkLabel: 'Đang dùng' }];
    on(el, 'click', '[data-act=ct-new]', async () => { const r = await formModal({ title: 'Thêm nơi nhận', values: { active: true }, fields: cf, onSubmit: (v) => api.post('/docs/contacts', v) }); if (r) reload(); });
    on(el, 'click', '[data-ct-edit]', async (e, b) => { const c = rows.find((x) => String(x.id) === b.dataset.ctEdit); const r = await formModal({ title: 'Sửa nơi nhận', values: { ...c, active: !!c.active }, fields: cf, onSubmit: (v) => api.put(`/docs/contacts/${c.id}`, v) }); if (r) reload(); });
    on(el, 'click', '[data-ct-del]', async (e, b) => {
      if (!(await confirmDialog('Xóa nơi nhận khỏi danh bạ?', { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/docs/contacts/${b.dataset.ctDel}`); reload(); } catch (err) { toastError(err); }
    });
    on(el, 'change', '[data-ctq]', (e, i) => ctx.setQuery({ q: i.value }, { replace: true }));
  } else if (tab === 'templates') {
    const rows = await api.get('/docs/print/templates');
    body = html`<div class="card"><div class="card-head"><h3>Mẫu in Word (.docx)</h3></div><div class="card-body small muted">Tải mẫu mặc định, sửa trong Word (giữ nguyên các biến dạng {{ten_bien}}; dòng bảng lặp đặt {{#ds}} ở ô đầu và {{/ds}} ở ô cuối của cùng một dòng), rồi tải lên để thay thế. Bản in HTML trên giao diện vẫn dùng được.</div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Mẫu</th><th>Dùng cho</th><th>Đang dùng</th><th>Biến có sẵn</th><th></th></tr></thead>
      <tbody>${rows.map((t) => html`<tr><td><b>${t.name}</b></td><td class="small">${t.scope}</td><td class="small">${t.custom ? html`Mẫu riêng: ${t.custom.name}<div class="muted">${fmtDateTime(t.custom.created_at)}</div>` : 'Mẫu mặc định'}</td>
        <td class="small muted doc-vars">${t.vars.join(', ')}</td>
        <td class="nowrap"><a class="btn xs" href="/api/docs/print/templates/${t.key}/default.docx" title="Tải mẫu mặc định">${icon('download', 'sm')} Mặc định</a>
          ${t.custom ? html`<a class="btn xs" href="/api/docs/print/templates/${t.key}/current.docx">${icon('download', 'sm')} Đang dùng</a>` : ''}
          <label class="btn xs primary">${icon('upload', 'sm')} Tải mẫu riêng<input type="file" accept=".docx" hidden data-tpl-up="${t.key}"></label>
          ${t.custom ? html`<button class="btn xs ghost" data-tpl-reset="${t.key}">Dùng mặc định</button>` : ''}</td></tr>`)}</tbody></table></div></div>`;
    el.addEventListener('change', async (e) => {
      const inp = e.target.closest('[data-tpl-up]');
      if (!inp || !inp.files.length) return;
      try {
        const [f] = await api.upload([inp.files[0]]);
        const r = await api.post(`/docs/print/templates/${inp.dataset.tplUp}`, { file_id: f.id });
        toast(r.unknown && r.unknown.length ? `Đã thay mẫu. Biến chưa có dữ liệu: ${r.unknown.join(', ')}` : 'Đã thay mẫu in', r.unknown && r.unknown.length ? 'warning' : 'success', 7000);
        reload();
      } catch (err) { toastError(err); }
    });
    on(el, 'click', '[data-tpl-reset]', async (e, b) => {
      if (!(await confirmDialog('Dùng lại mẫu mặc định?', { okText: 'Đồng ý' }))) return;
      try { await api.del(`/docs/print/templates/${b.dataset.tplReset}`); reload(); } catch (err) { toastError(err); }
    });
  } else if (tab === 'sends') {
    const y = new Date().getFullYear();
    const from = q.from || `${y}-01-01`; const to = q.to || todayStr();
    let rows = [];
    try { rows = await api.get('/docs/sends', { from, to }); } catch (e) { body = html`<div class="card card-body text-danger">${e.message}</div>`; }
    if (!body) {
      body = html`<div class="filters"><label>Từ ngày <input type="date" value="${from}" data-sf="from"></label><label>Đến ngày <input type="date" value="${to}" data-sf="to"></label>
        <div class="ml-auto row"><span class="small muted">${rows.length} lượt gửi</span><button class="btn sm" data-act="sends-xlsx">${icon('download', 'sm')} Xuất Excel</button></div></div>
        ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Thời điểm</th><th>Văn bản</th><th>Nơi nhận</th><th>Người gửi</th><th>Hết hạn liên kết</th><th class="num">Lượt tải</th><th>Trạng thái</th></tr></thead>
          <tbody>${rows.map((s) => html`<tr class="clickable" data-link="/docs/outgoing/${s.doc_id}"><td class="small nowrap">${fmtDateTime(s.sent_at)}</td><td><b>${s.symbol}</b><div class="small muted">${s.summary}</div></td>
            <td class="small">${s.name || ''}<div class="muted">${s.email}</div></td><td class="small">${s.sent_by_name || ''}</td><td class="small nowrap">${fmtDateTime(s.expires_at)}</td>
            <td class="num">${s.download_count}</td><td>${statusBadge(SEND_STATE, s.state)}</td></tr>`)}</tbody></table></div>`
        : html`<div class="card">${empty('Chưa có lượt gửi trong khoảng thời gian này', 'mail')}</div>`}`;
      on(el, 'change', '[data-sf]', (e, i) => ctx.setQuery({ [i.dataset.sf]: i.value }, { replace: true }));
      on(el, 'click', '[data-act=sends-xlsx]', () => XLSX('/api/docs/sends', { from, to }));
      on(el, 'click', '[data-link]', (e, t) => ctx.navigate(t.dataset.link));
    }
  }
  el.innerHTML = String(html`${shell(m, 'setup', { sub: 'Danh mục dùng chung: trường tùy chỉnh, nhãn, danh bạ nơi nhận, mẫu in, nhật ký gửi' })}
    <div class="btn-group mb">${SETUP_TABS.map(([k, l, ic]) => html`<a class="btn sm ${k === tab ? 'active' : ''}" href="#/docs/setup?tab=${k}">${icon(ic, 'sm')} ${l}</a>`)}</div>${body}`);
  bindShell(el, ctx);
}

// ------------------------------------------------------------------ Nhập văn bản từ Excel
async function importPage(el, ctx) {
  ctx.setTitle('Nhập văn bản từ Excel');
  const m = await meta();
  const kind = ctx.query.kind === 'out' ? 'out' : 'in';
  const allowed = kind === 'in' ? m.perms.manage : m.perms.issue;
  let state = { fileId: null, fileName: '', preview: null, filter: 'all' };
  const render = () => {
    const p = state.preview;
    const rows = p ? p.rows.filter((x) => state.filter === 'all' || (state.filter === 'ok' && !x.errors.length && !x.duplicate) || (state.filter === 'err' && x.errors.length) || (state.filter === 'dup' && x.duplicate)) : [];
    const key = (x) => (kind === 'in' ? html`<div><b>${x.data.number ? `${x.data.number}/${x.data.year}` : x.data.auto_number ? `${x.data.auto_number}/${x.data.year} (tự cấp)` : '—'}</b> ${fmtDate(x.data.received_date)}</div><div class="small">${x.data.symbol || ''} – ${x.data.issuer || ''}</div>`
      : html`<div><b>${x.data.symbol || '—'}</b> ${fmtDate(x.data.issued_date)}</div><div class="small muted">${x.data.series === 'MAT' ? 'Dãy số văn bản mật' : ''}</div>`);
    el.innerHTML = String(html`${shell(m, kind === 'in' ? 'incoming' : 'outgoing', { sub: 'Nhập văn bản hàng loạt từ Excel (chuyển đổi dữ liệu cũ)' })}
      <div class="btn-group mb"><a class="btn sm ${kind === 'in' ? 'active' : ''}" href="#/docs/import?kind=in">Văn bản đến</a><a class="btn sm ${kind === 'out' ? 'active' : ''}" href="#/docs/import?kind=out">Văn bản đi đã phát hành</a></div>
      ${!allowed ? html`<div class="card">${empty(kind === 'in' ? 'Chỉ văn thư vào sổ văn bản đến được nhập' : 'Chỉ văn thư cấp số văn bản đi được nhập', 'lock')}</div>` : html`
      <div class="card card-body mb"><div class="doc-steps-row">
        <div><b>Bước 1.</b> Tải tệp mẫu, điền mỗi dòng một văn bản. <a class="btn sm" href="/api/docs/import/template.xlsx?kind=${kind}">${icon('download', 'sm')} Tải tệp mẫu</a></div>
        <div><b>Bước 2.</b> Chọn tệp .xlsx để xem trước, hệ thống kiểm dữ liệu và kiểm trùng số. <label class="btn sm primary">${icon('upload', 'sm')} Chọn tệp Excel<input type="file" accept=".xlsx" hidden data-xf></label> ${state.fileName ? html`<span class="small">${state.fileName}</span>` : ''}</div>
        <div><b>Bước 3.</b> Ghi các dòng hợp lệ vào sổ.</div></div></div>
      ${p ? html`<div class="grid c4 mb">
        <div class="card stat"><div class="ic">${icon('list')}</div><div><div class="val">${p.total}</div><div class="lbl">Dòng dữ liệu</div></div></div>
        <div class="card stat tone-green"><div class="ic">${icon('check')}</div><div><div class="val">${p.ok}</div><div class="lbl">Hợp lệ</div></div></div>
        <div class="card stat tone-red"><div class="ic">${icon('alert')}</div><div><div class="val">${p.errors}</div><div class="lbl">Có lỗi (bỏ qua)</div></div></div>
        <div class="card stat tone-orange"><div class="ic">${icon('copy')}</div><div><div class="val">${p.duplicates}</div><div class="lbl">Trùng hoặc nghi trùng</div></div></div></div>
      <div class="filters"><div class="btn-group">${[['all', 'Tất cả'], ['ok', 'Hợp lệ'], ['err', 'Có lỗi'], ['dup', 'Trùng']].map(([k, l]) => html`<button class="btn sm ${state.filter === k ? 'active' : ''}" data-xfilter="${k}">${l}</button>`)}</div>
        <label class="check"><input type="checkbox" data-skipdup checked> Bỏ qua dòng nghi trùng</label>
        <button class="btn primary ml-auto" data-act="commit" ${p.ok ? '' : raw('disabled')}>${icon('check', 'sm')} Ghi vào sổ</button></div>
      ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Dòng</th><th>${kind === 'in' ? 'Số đến, ngày đến, số ký hiệu' : 'Số, ký hiệu, ngày ban hành'}</th><th>Trích yếu</th><th>Kiểm tra</th></tr></thead>
        <tbody>${rows.map((x) => html`<tr class="${x.errors.length ? 'doc-row-err' : x.duplicate ? 'doc-row-warn' : ''}"><td>${x.row}</td><td>${key(x)}</td><td class="small">${x.data.summary || ''}</td>
          <td class="small">${x.errors.map((e) => html`<div class="text-danger">${e}</div>`)}${x.warnings.map((w) => html`<div class="text-warning">${w}</div>`)}${!x.errors.length && !x.warnings.length ? html`<span class="text-success">Hợp lệ</span>` : ''}</td></tr>`)}</tbody></table></div>`
      : html`<div class="card">${empty('Không có dòng phù hợp bộ lọc', 'list')}</div>`}` : ''}`}`);
    bindShell(el, ctx);
  };
  render();
  el.addEventListener('change', async (e) => {
    const inp = e.target.closest('[data-xf]');
    if (!inp || !inp.files.length) return;
    try {
      const [f] = await api.upload([inp.files[0]]);
      state = { fileId: f.id, fileName: f.original_name, preview: await api.post('/docs/import/preview', { kind, file_id: f.id }), filter: 'all' };
      render();
    } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-xfilter]', (e, b) => { state.filter = b.dataset.xfilter; render(); });
  on(el, 'click', '[data-act=commit]', async (e, b) => {
    const skip = $('[data-skipdup]', el).checked;
    if (!(await confirmDialog(`Ghi ${state.preview.ok} dòng hợp lệ vào sổ ${kind === 'in' ? 'văn bản đến' : 'văn bản đi'}?${skip ? ' Dòng nghi trùng sẽ bị bỏ qua.' : ''}`, { okText: 'Ghi vào sổ' }))) return;
    b.disabled = true;
    try {
      const r = await api.post('/docs/import/commit', { kind, file_id: state.fileId, skip_warnings: skip });
      toast(`Đã nhập ${r.created} văn bản, bỏ qua ${r.skipped} dòng (lô ${r.batch})`, 'success', 7000);
      ctx.navigate(kind === 'in' ? '/docs/incoming?scope=all&year=' : '/docs/outgoing?scope=all&year=');
    } catch (err) { toastError(err); b.disabled = false; }
  });
}

export default {
  routes: [
    { path: '/docs/numbers', render: numbersPage },
    { path: '/docs/setup', render: setupPage },
    { path: '/docs/import', render: importPage },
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
