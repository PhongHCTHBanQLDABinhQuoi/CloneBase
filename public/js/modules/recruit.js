// Giao diện module TUYỂN DỤNG: kế hoạch năm, đề nghị của phòng, đợt tuyển dụng (vị trí, hội đồng, vòng, tiêu chí),
// ứng viên (bảng kéo thả theo vòng, danh sách, nhập Excel, phát hiện trùng, loại kèm lý do), lịch kiểm tra – phỏng vấn,
// phiếu chấm, tổng hợp điểm, kết quả, biên bản in, chuyển người trúng tuyển, báo cáo, cấu hình.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, badge, statusBadge, fmtDate, fmtDateTime, fmtNum, pageHead, tabs, empty, modal, formModal, confirmDialog,
  promptDialog, toast, toastError, download, qs, todayStr, loadCss, pager, debounce, unaccent, userCell, copyText,
} from '../core/ui.js';
import { mountAttachments, historyTimeline } from '../core/components.js';

const PLAN_COLOR = { draft: 'gray', submitted: 'orange', approved: 'green', rejected: 'red' };
const REQ_COLOR = { pending: 'orange', approved: 'green', rejected: 'red', cancelled: 'gray' };
const CAMP_COLOR = { draft: 'gray', open: 'blue', in_progress: 'violet', finalized: 'cyan', announced: 'green', closed: 'gray', cancelled: 'red' };
const RESULT_COLOR = { passed: 'green', not_passed: 'gray', tie: 'orange' };
const num = (v, d = 2) => (v === null || v === undefined || v === '' ? '' : fmtNum(v, d));
const yearNow = () => Number(todayStr().slice(0, 4));

let metaCache = null;
async function meta(force = false) {
  if (!metaCache || force) metaCache = await api.get('/recruit/meta');
  return metaCache;
}
const map = (obj, color) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, [v, color[k] || 'gray']]));

function shell(m, active, counts = {}) {
  const p = m.perms;
  const council = m.council_campaign_ids.length > 0;
  return html`${pageHead({
    title: 'Tuyển dụng', sub: 'Kế hoạch tuyển dụng năm, đề nghị của phòng, đợt tuyển dụng, hội đồng, chấm điểm và kết quả',
  })}
  ${tabs([
    { key: 'home', label: 'Tổng quan', href: '#/recruit', icon: 'home' },
    p.view ? { key: 'plans', label: 'Kế hoạch năm', href: '#/recruit/plans', icon: 'calendar', count: counts.plans || null } : null,
    p.request || p.view ? { key: 'requests', label: 'Đề nghị của phòng', href: '#/recruit/requests', icon: 'send', count: counts.requests || null } : null,
    p.view || council ? { key: 'campaigns', label: 'Đợt tuyển dụng', href: '#/recruit/campaigns', icon: 'layers' } : null,
    council ? { key: 'scoring', label: 'Phiếu chấm của tôi', href: '#/recruit/scoring', icon: 'check-square', count: counts.sheets || null } : null,
    p.view ? { key: 'reports', label: 'Báo cáo', href: '#/recruit/reports', icon: 'bar-chart' } : null,
    p.admin ? { key: 'settings', label: 'Cấu hình', href: '#/recruit/settings', icon: 'settings' } : null,
  ].filter(Boolean), active)}`;
}
async function start(ctx, title) {
  loadCss('/css/m-recruit.css');
  ctx.setTitle(title);
  const [m, counts] = await Promise.all([meta(), api.get('/recruit/counts')]);
  return { m, counts };
}
const deptName = (id) => (store.dept(id) || {}).name || '';
const deptOptions = () => store.depts.map((d) => ({ value: d.id, label: d.name }));
const methodOptions = (m) => Object.entries(m.methods).map(([value, label]) => ({ value, label }));

/** Trường vị trí việc làm: chọn từ danh mục của module Hồ sơ nếu có, nếu chưa có thì nhập chữ (có gợi ý). */
function positionFields(m) {
  if (Array.isArray(m.positions) && m.positions.length) {
    return [{ name: 'position_ref', label: 'Vị trí việc làm', type: 'select', required: true, numeric: true, options: m.positions.map((p) => ({ value: p.id, label: p.name })) }];
  }
  return [{ name: 'position_name', label: 'Vị trí việc làm', required: true, placeholder: 'VD: Chuyên viên quản lý dự án', help: 'Danh mục vị trí việc làm chưa có trong module Hồ sơ; nhập tên vị trí theo Đề án vị trí việc làm' }];
}
function attachDatalist(form, m) {
  const inp = $('input[name=position_name]', form.container);
  if (!inp || inp.getAttribute('list')) return;
  const id = `rc-pos-${Math.random().toString(36).slice(2, 7)}`;
  inp.setAttribute('list', id);
  const dl = document.createElement('datalist'); dl.id = id;
  dl.innerHTML = String(html`${(m.position_suggestions || []).map((n) => html`<option value="${n}"></option>`)}`);
  inp.after(dl);
}
const posValues = (v) => ({ ...v, position_ref: v.position_ref ? Number(v.position_ref) : undefined });

// =====================================================================================================
// TỔNG QUAN
// =====================================================================================================
async function homePage(el, ctx) {
  const { m, counts } = await start(ctx, 'Tuyển dụng');
  const [camps, mine] = await Promise.all([
    m.perms.view || m.council_campaign_ids.length ? api.get('/recruit/campaigns') : Promise.resolve([]),
    m.council_campaign_ids.length ? api.get('/recruit/scoring/mine') : Promise.resolve({ pending: [] }),
  ]);
  const active = camps.filter((c) => ['open', 'in_progress', 'finalized'].includes(c.status));
  el.innerHTML = String(html`${shell(m, 'home', counts)}
    <div class="grid c4 mb">
      <a class="card stat" href="#/recruit/campaigns"><div class="val">${active.length}</div><div class="lbl">Đợt đang triển khai</div></a>
      <a class="card stat ${mine.pending.length ? 'tone-orange' : ''}" href="#/recruit/scoring"><div class="val">${mine.pending.length}</div><div class="lbl">Phiếu chấm tôi cần chấm</div></a>
      <a class="card stat ${counts.requests ? 'tone-orange' : ''}" href="#/recruit/requests${qs({ scope: counts.requests ? 'pending' : '' })}"><div class="val">${counts.requests || 0}</div><div class="lbl">Đề nghị của phòng chờ duyệt</div></a>
      <a class="card stat ${counts.plans ? 'tone-red' : ''}" href="#/recruit/plans"><div class="val">${counts.plans || 0}</div><div class="lbl">Kế hoạch chờ lãnh đạo duyệt</div></a>
    </div>
    <div class="grid c2">
      <section class="card"><div class="card-head">${icon('layers')}<h3>Đợt tuyển dụng đang triển khai</h3>
        ${m.perms.admin ? html`<div class="actions"><button class="btn sm primary" data-act="new-camp">${icon('plus', 'sm')} Lập đợt</button></div>` : ''}</div>
        ${active.length ? html`<div class="card-body tight">${active.map((c) => html`<a class="rc-line" href="#/recruit/campaigns/${c.id}">
          <div><b>${c.title}</b><div class="small muted">${c.code || ''}, ${m.methods[c.method]}, chỉ tiêu ${c.quota}, ${c.candidate_count} hồ sơ${c.my_role ? `, bạn là ${m.council_roles[c.my_role].toLowerCase()}` : ''}</div></div>
          ${statusBadge(map(m.campaign_status, CAMP_COLOR), c.status)}</a>`)}</div>` : empty('Không có đợt tuyển dụng đang triển khai', 'layers')}</section>
      <section class="card"><div class="card-head">${icon('check-square')}<h3>Phiếu chấm cần chấm</h3></div>
        ${mine.pending.length ? html`<div class="card-body tight">${mine.pending.slice(0, 10).map((x) => html`<a class="rc-line" href="#/recruit/candidates/${x.candidate_id}?round=${x.round_id}">
          <div><b>${x.full_name}</b><div class="small muted">${x.round_name}, ${x.campaign_title}, ${fmtDateTime(x.start_at)}</div></div>${badge('Chưa chấm', 'orange')}</a>`)}</div>`
    : empty(m.council_campaign_ids.length ? 'Không có phiếu chấm đang chờ' : 'Bạn chưa được phân công vào hội đồng tuyển dụng nào', 'check-square')}</section>
    </div>
    ${!m.perms.view && !m.perms.request && !m.council_campaign_ids.length ? html`<div class="notice mt">Mục Tuyển dụng dành cho Phòng Hành chính – Tổng hợp, lãnh đạo Ban, trưởng phòng và thành viên hội đồng tuyển dụng. Khi được phân công vào hội đồng, phiếu chấm của bạn sẽ hiện tại đây.</div>` : ''}
    <div class="small muted mt">${m.legal_basis}</div>`);
  on(el, 'click', '[data-act=new-camp]', async () => { const r = await campaignForm(m); if (r && r.id) ctx.navigate(`/recruit/campaigns/${r.id}`); });
}

// =====================================================================================================
// KẾ HOẠCH TUYỂN DỤNG NĂM
// =====================================================================================================
async function plansPage(el, ctx) {
  const { m, counts } = await start(ctx, 'Kế hoạch tuyển dụng');
  const year = ctx.query.year || '';
  const rows = await api.get('/recruit/plans', { year });
  const pm = map(m.plan_status, PLAN_COLOR);
  el.innerHTML = String(html`${shell(m, 'plans', counts)}
    <div class="filters"><label class="small muted">Năm <input type="number" min="2000" max="2100" data-f="year" value="${year}" placeholder="Tất cả" style="min-width:110px"></label>
      ${m.perms.admin ? html`<button class="btn primary ml-auto" data-act="new">${icon('plus', 'sm')} Lập kế hoạch năm</button>` : ''}</div>
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Năm</th><th>Kế hoạch</th><th class="num">Số vị trí</th><th class="num">Tổng số lượng</th><th>Trạng thái</th><th>Người lập</th><th>Duyệt</th></tr></thead><tbody>
      ${rows.map((p) => html`<tr class="clickable" data-href="/recruit/plans/${p.id}"><td>${p.year}</td><td><b>${p.title}</b></td><td class="num">${p.item_count}</td><td class="num">${p.total_quantity}</td>
        <td>${statusBadge(pm, p.status)}</td><td>${p.created_by_name || ''}</td><td class="small">${p.decided_by_name ? `${p.decided_by_name}, ${fmtDate(p.decided_at)}` : ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Chưa có kế hoạch tuyển dụng', 'calendar')}</div>`}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ year: i.value }, { replace: true })));
  on(el, 'click', 'tr[data-href]', (e, t) => ctx.navigate(t.dataset.href));
  on(el, 'click', '[data-act=new]', async () => {
    const r = await formModal({
      title: 'Lập kế hoạch tuyển dụng năm', fields: [
        { name: 'year', label: 'Năm', type: 'number', required: true, value: yearNow() + 1, min: 2000, max: 2100 },
        { name: 'title', label: 'Tên kế hoạch', required: true, full: true, value: `Kế hoạch tuyển dụng viên chức, người lao động năm ${yearNow() + 1}` },
        { name: 'note', label: 'Căn cứ, ghi chú', type: 'textarea', rows: 3 },
      ],
      onSubmit: (v) => api.post('/recruit/plans', v),
    });
    if (r && r.id) ctx.navigate(`/recruit/plans/${r.id}`);
  });
}

async function planItemForm(m, plan, item = null) {
  return formModal({
    title: item ? 'Sửa vị trí trong kế hoạch' : 'Thêm vị trí tuyển dụng', size: 'lg',
    fields: [
      ...positionFields(m),
      { name: 'department_id', label: 'Phòng', type: 'department' },
      { name: 'quantity', label: 'Số lượng', type: 'number', required: true, min: 1, max: 500, value: 1 },
      { name: 'method', label: 'Hình thức', type: 'select', required: true, options: methodOptions(m), value: 'xet_tuyen' },
      { name: 'expected_time', label: 'Thời gian dự kiến', placeholder: 'VD: Quý II/2027' },
      { name: 'requirements', label: 'Yêu cầu trình độ, chuyên ngành, điều kiện', type: 'textarea', rows: 3 },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ],
    values: item || {},
    onChange: (v, form) => attachDatalist(form, m),
    onSubmit: (v) => (item ? api.put(`/recruit/plans/${plan.id}/items/${item.id}`, posValues(v)) : api.post(`/recruit/plans/${plan.id}/items`, posValues(v))),
  });
}

async function planDetailPage(el, ctx) {
  const { m, counts } = await start(ctx, 'Kế hoạch tuyển dụng');
  const p = await api.get(`/recruit/plans/${ctx.params.id}`);
  ctx.setTitle(p.title);
  const reload = () => ctx.setQuery({}, { replace: true });
  const total = p.items.reduce((s, i) => s + i.quantity, 0);
  el.innerHTML = String(html`${shell(m, 'plans', counts)}
    <div class="row wrap mb"><a class="btn sm ghost" href="#/recruit/plans">${icon('arrow-left', 'sm')} Danh sách kế hoạch</a>
      <h2 style="margin:0">${p.title}</h2>${statusBadge(map(m.plan_status, PLAN_COLOR), p.status)}
      <div class="ml-auto row wrap">
        <button class="btn sm" data-act="export">${icon('download', 'sm')} Xuất Excel</button>
        ${p.can_edit ? html`<button class="btn sm" data-act="edit">${icon('edit', 'sm')} Sửa</button><button class="btn sm" data-act="add">${icon('plus', 'sm')} Thêm vị trí</button>
          <button class="btn sm primary" data-act="submit">${icon('send', 'sm')} Trình lãnh đạo duyệt</button><button class="btn sm ghost" data-act="del" title="Xóa">${icon('trash', 'sm')}</button>` : ''}
        ${p.can_decide ? html`<button class="btn sm success" data-act="approve">${icon('check', 'sm')} Duyệt</button><button class="btn sm danger" data-act="reject">Không duyệt</button>` : ''}
        ${p.status === 'approved' && m.perms.admin ? html`<button class="btn sm primary" data-act="campaign">${icon('layers', 'sm')} Lập đợt tuyển dụng</button>` : ''}
      </div></div>
    <div class="card card-body mb"><div class="detail-grid">
      <div class="k">Năm</div><div>${p.year}</div>
      <div class="k">Người lập</div><div>${p.created_by_name || ''}, ${fmtDateTime(p.created_at)}</div>
      ${p.submitted_at ? html`<div class="k">Trình duyệt</div><div>${p.submitted_by_name || ''}, ${fmtDateTime(p.submitted_at)}</div>` : ''}
      ${p.decided_at ? html`<div class="k">${p.status === 'approved' ? 'Duyệt' : 'Không duyệt'}</div><div>${p.decided_by_name || ''}, ${fmtDateTime(p.decided_at)}${p.decision_no ? `, quyết định số ${p.decision_no}` : ''}${p.decision_note ? html`<div class="muted">${p.decision_note}</div>` : ''}</div>` : ''}
      ${p.note ? html`<div class="k">Căn cứ, ghi chú</div><div class="pre">${p.note}</div>` : ''}
      ${p.campaigns.length ? html`<div class="k">Đợt tuyển dụng</div><div>${p.campaigns.map((c) => html`<a href="#/recruit/campaigns/${c.id}">${c.code || ''} ${c.title}</a> `)}</div>` : ''}
    </div></div>
    ${p.items.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>STT</th><th>Vị trí việc làm</th><th>Phòng</th><th class="num">Số lượng</th><th>Hình thức</th><th>Yêu cầu</th><th>Thời gian</th>${p.can_edit ? html`<th></th>` : ''}</tr></thead><tbody>
      ${p.items.map((i, k) => html`<tr><td>${k + 1}</td><td><b>${i.position_name}</b>${i.request_id ? html`<div class="small muted">Từ đề nghị của phòng</div>` : ''}</td><td>${i.department_name || ''}</td><td class="num">${i.quantity}</td>
        <td>${m.methods[i.method]}</td><td class="small pre">${i.requirements || ''}</td><td>${i.expected_time || ''}</td>
        ${p.can_edit ? html`<td class="nowrap"><button class="btn xs ghost" data-edit="${i.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-rm="${i.id}" title="Xóa">${icon('trash', 'sm')}</button></td>` : ''}</tr>`)}
      <tr><td colspan="3"><b>Tổng cộng</b></td><td class="num"><b>${total}</b></td><td colspan="${p.can_edit ? 4 : 3}"></td></tr></tbody></table></div>`
    : html`<div class="card">${empty('Kế hoạch chưa có vị trí tuyển dụng. Thêm vị trí hoặc đưa đề nghị đã duyệt của các phòng vào kế hoạch.', 'list')}</div>`}
    <div class="card card-body mt" data-files></div>`);
  mountAttachments($('[data-files]', el), { entity: 'rc_plan', entityId: p.id, canUpload: m.perms.admin, title: 'Văn bản kèm theo (tờ trình, quyết định phê duyệt)' });
  on(el, 'click', '[data-act=export]', () => download(`/api/recruit/plans/${p.id}/export?format=xlsx`));
  on(el, 'click', '[data-act=edit]', async () => {
    if (await formModal({ title: 'Sửa kế hoạch', values: p, fields: [{ name: 'year', label: 'Năm', type: 'number', required: true }, { name: 'title', label: 'Tên kế hoạch', required: true, full: true }, { name: 'note', label: 'Căn cứ, ghi chú', type: 'textarea', rows: 3 }], onSubmit: (v) => api.put(`/recruit/plans/${p.id}`, v) })) reload();
  });
  on(el, 'click', '[data-act=add]', async () => { if (await planItemForm(m, p)) reload(); });
  on(el, 'click', '[data-edit]', async (e, t) => { if (await planItemForm(m, p, p.items.find((i) => i.id === Number(t.dataset.edit)))) reload(); });
  on(el, 'click', '[data-rm]', async (e, t) => {
    if (!(await confirmDialog('Bỏ vị trí này khỏi kế hoạch?', { danger: true, okText: 'Bỏ' }))) return;
    try { await api.del(`/recruit/plans/${p.id}/items/${t.dataset.rm}`); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=submit]', async () => {
    if (!(await confirmDialog('Trình lãnh đạo Ban duyệt kế hoạch tuyển dụng này? Sau khi trình sẽ không sửa được.', { okText: 'Trình duyệt' }))) return;
    try { await api.post(`/recruit/plans/${p.id}/submit`); toast('Đã trình duyệt', 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=del]', async () => {
    if (!(await confirmDialog('Xóa kế hoạch này?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/recruit/plans/${p.id}`); ctx.navigate('/recruit/plans'); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=approve]', async () => {
    if (await formModal({ title: 'Duyệt kế hoạch tuyển dụng', submitText: 'Duyệt', fields: [{ name: 'decision_no', label: 'Số quyết định phê duyệt' }, { name: 'note', label: 'Ý kiến', type: 'textarea', rows: 2 }], onSubmit: (v) => api.post(`/recruit/plans/${p.id}/approve`, v) })) { toast('Đã duyệt', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=reject]', async () => {
    const note = await promptDialog({ title: 'Không duyệt kế hoạch', label: 'Lý do', multiline: true, required: true, okText: 'Không duyệt' });
    if (note === null) return;
    try { await api.post(`/recruit/plans/${p.id}/reject`, { note }); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=campaign]', async () => {
    const r = await campaignForm(m, { plan: p });
    if (r && r.id) ctx.navigate(`/recruit/campaigns/${r.id}`);
  });
}

// =====================================================================================================
// ĐỀ NGHỊ TUYỂN DỤNG CỦA PHÒNG
// =====================================================================================================
function requestForm(m, item = null) {
  const depts = m.request_dept_ids ? store.depts.filter((d) => m.request_dept_ids.includes(d.id)) : store.depts;
  return formModal({
    title: item ? 'Sửa đề nghị tuyển dụng' : 'Đề nghị tuyển dụng của phòng', size: 'lg', values: item || { department_id: depts.length === 1 ? depts[0].id : undefined, method: 'xet_tuyen', quantity: 1 },
    fields: [
      { name: 'department_id', label: 'Phòng đề nghị', type: 'select', required: true, numeric: true, options: depts.map((d) => ({ value: d.id, label: d.name })) },
      ...positionFields(m),
      { name: 'quantity', label: 'Số lượng', type: 'number', required: true, min: 1, max: 100 },
      { name: 'method', label: 'Hình thức đề xuất', type: 'select', required: true, options: methodOptions(m) },
      { name: 'needed_by', label: 'Thời gian cần có người', type: 'date' },
      { name: 'reason', label: 'Lý do, sự cần thiết', type: 'textarea', rows: 3, required: true, placeholder: 'Khối lượng công việc, vị trí còn trống theo Đề án vị trí việc làm…' },
      { name: 'requirements', label: 'Yêu cầu trình độ, chuyên ngành, kinh nghiệm', type: 'textarea', rows: 3 },
    ],
    onChange: (v, form) => attachDatalist(form, m),
    onSubmit: (v) => (item ? api.put(`/recruit/requests/${item.id}`, posValues(v)) : api.post('/recruit/requests', posValues(v))),
  });
}
async function requestsPage(el, ctx) {
  const { m, counts } = await start(ctx, 'Đề nghị tuyển dụng');
  const canAll = m.perms.view || m.perms.admin || m.perms.leader;
  const scope = ['mine', 'pending', 'all'].includes(ctx.query.scope) ? ctx.query.scope : (m.perms.request ? 'mine' : 'all');
  const status = ctx.query.status || '';
  const q = ctx.query.q || '';
  const rows = await api.get('/recruit/requests', { scope, status, q });
  const page = Number(ctx.query.page) || 1; const size = 30;
  const shown = rows.slice((page - 1) * size, page * size);
  el.innerHTML = String(html`${shell(m, 'requests', counts)}
    <div class="filters">
      <div class="row">${[['mine', 'Của phòng tôi'], canAll ? ['pending', `Chờ duyệt${counts.requests ? ` (${counts.requests})` : ''}`] : null, canAll ? ['all', 'Tất cả'] : null].filter(Boolean)
    .map(([k, l]) => html`<button class="btn sm ${scope === k ? 'primary' : ''}" data-scope="${k}">${l}</button>`)}</div>
      <select data-f="status"><option value="">Mọi trạng thái</option>${Object.entries(m.req_status).map(([k, l]) => html`<option value="${k}" ${status === k ? raw('selected') : ''}>${l}</option>`)}</select>
      <input type="search" data-q placeholder="Tìm vị trí, lý do…" value="${q}">
      ${m.perms.request ? html`<button class="btn primary ml-auto" data-act="new">${icon('plus', 'sm')} Lập đề nghị</button>` : ''}
    </div>
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Phòng</th><th>Vị trí việc làm</th><th class="num">Số lượng</th><th>Hình thức</th><th>Lý do</th><th>Cần trước</th><th>Người lập</th><th>Trạng thái</th><th></th></tr></thead><tbody>
      ${shown.map((r) => html`<tr><td>${r.department_name || ''}</td><td><b>${r.position_name}</b></td><td class="num">${r.quantity}</td><td>${m.methods[r.method]}</td>
        <td class="small pre" style="max-width:320px">${r.reason || ''}</td><td>${fmtDate(r.needed_by)}</td><td class="small">${r.requested_by_name || ''}<div class="muted">${fmtDate(r.created_at)}</div></td>
        <td>${statusBadge(map(m.req_status, REQ_COLOR), r.status)}${r.decision_note ? html`<div class="small muted">${r.decision_note}</div>` : ''}${r.plan_title ? html`<div class="small"><a href="#/recruit/plans/${r.plan_id}">${r.plan_title}</a></div>` : ''}</td>
        <td class="nowrap">${r.can_decide ? html`<button class="btn xs success" data-approve="${r.id}">Duyệt</button> <button class="btn xs" data-reject="${r.id}">Không duyệt</button>` : ''}
          ${r.status === 'approved' && !r.plan_id && m.perms.admin ? html`<button class="btn xs" data-toplan="${r.id}">Đưa vào kế hoạch</button>` : ''}
          ${r.can_edit ? html`<button class="btn xs ghost" data-edit="${r.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-cancel="${r.id}" title="Hủy đề nghị">${icon('x', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>
      ${rows.length > size ? pager({ page, size, total: rows.length }) : ''}`
    : html`<div class="card">${empty('Chưa có đề nghị tuyển dụng', 'send')}</div>`}`);
  const find = (id) => rows.find((r) => r.id === Number(id));
  on(el, 'click', '[data-scope]', (e, t) => ctx.setQuery({ scope: t.dataset.scope, page: '' }, { replace: true }));
  on(el, 'click', '[data-page]', (e, t) => ctx.setQuery({ page: t.dataset.page }, { replace: true }));
  $('[data-f=status]', el).addEventListener('change', (e) => ctx.setQuery({ status: e.target.value, page: '' }, { replace: true }));
  $('[data-q]', el).addEventListener('input', debounce((e) => ctx.setQuery({ q: e.target.value, page: '' }, { replace: true }), 400));
  on(el, 'click', '[data-act=new]', async () => { if (await requestForm(m)) { toast('Đã gửi đề nghị', 'success'); ctx.setQuery({}, { replace: true }); } });
  on(el, 'click', '[data-edit]', async (e, t) => { if (await requestForm(m, find(t.dataset.edit))) ctx.setQuery({}, { replace: true }); });
  on(el, 'click', '[data-cancel]', async (e, t) => {
    if (!(await confirmDialog('Hủy đề nghị tuyển dụng này?', { danger: true, okText: 'Hủy đề nghị' }))) return;
    try { await api.post(`/recruit/requests/${t.dataset.cancel}/cancel`); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); }
  });
  const draftPlans = async () => (await api.get('/recruit/plans')).filter((p) => ['draft', 'rejected'].includes(p.status));
  on(el, 'click', '[data-approve]', async (e, t) => {
    const plans = m.perms.admin ? await draftPlans() : [];
    const r = await formModal({
      title: 'Duyệt đề nghị tuyển dụng', submitText: 'Duyệt',
      fields: [
        plans.length ? { name: 'plan_id', label: 'Đưa vào kế hoạch đang soạn', type: 'select', numeric: true, options: plans.map((p) => ({ value: p.id, label: `${p.year}: ${p.title}` })), placeholder: 'Không đưa vào kế hoạch' } : null,
        { name: 'note', label: 'Ý kiến', type: 'textarea', rows: 2 },
      ].filter(Boolean),
      onSubmit: (v) => api.post(`/recruit/requests/${t.dataset.approve}/approve`, v),
    });
    if (r) { toast('Đã duyệt đề nghị', 'success'); ctx.setQuery({}, { replace: true }); }
  });
  on(el, 'click', '[data-reject]', async (e, t) => {
    const note = await promptDialog({ title: 'Không duyệt đề nghị', label: 'Lý do', multiline: true, required: true, okText: 'Không duyệt' });
    if (note === null) return;
    try { await api.post(`/recruit/requests/${t.dataset.reject}/reject`, { note }); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-toplan]', async (e, t) => {
    const plans = await draftPlans();
    if (!plans.length) { toast('Chưa có kế hoạch đang soạn. Lập kế hoạch năm trước.', 'warning'); return; }
    const r = await formModal({ title: 'Đưa vào kế hoạch', fields: [{ name: 'plan_id', label: 'Kế hoạch', type: 'select', required: true, numeric: true, options: plans.map((p) => ({ value: p.id, label: `${p.year}: ${p.title}` })) }], onSubmit: (v) => api.post(`/recruit/requests/${t.dataset.toplan}/to-plan`, v) });
    if (r) { toast('Đã đưa vào kế hoạch', 'success'); ctx.setQuery({}, { replace: true }); }
  });
}

// =====================================================================================================
// ĐỢT TUYỂN DỤNG
// =====================================================================================================
async function campaignForm(m, { plan = null, camp = null } = {}) {
  let approved = [];
  if (!camp) approved = (await api.get('/recruit/plans')).filter((p) => p.status === 'approved');
  const planItems = plan ? plan.items : [];
  const fields = [
    { name: 'title', label: 'Tên đợt tuyển dụng', required: true, full: true, placeholder: 'VD: Xét tuyển viên chức đợt 1 năm 2027' },
    { name: 'code', label: 'Số hiệu', placeholder: 'Để trống: hệ thống tự đặt' },
    { name: 'year', label: 'Năm', type: 'number', required: true, min: 2000, max: 2100 },
    { name: 'method', label: 'Hình thức', type: 'select', required: true, options: methodOptions(m), help: camp ? '' : 'Hệ thống tạo sẵn vòng 1, vòng 2 theo hình thức; sửa được sau' },
    !camp && !plan ? { name: 'plan_id', label: 'Theo kế hoạch đã duyệt', type: 'select', numeric: true, options: approved.map((p) => ({ value: p.id, label: `${p.year}: ${p.title}` })), placeholder: 'Không gắn kế hoạch' } : null,
    plan ? { name: 'plan_item_ids', label: 'Vị trí lấy từ kế hoạch', type: 'checks', options: planItems.map((i) => ({ value: i.id, label: `${i.position_name} (${i.quantity})` })), value: planItems.map((i) => String(i.id)) } : null,
    { name: 'notice_date', label: 'Ngày thông báo tuyển dụng', type: 'date' },
    { name: 'apply_from', label: 'Nhận phiếu đăng ký từ ngày', type: 'date' },
    { name: 'apply_to', label: 'Đến ngày', type: 'date', help: `Tối thiểu ${m.cfg.apply_min_days} ngày theo cấu hình` },
    { name: 'apply_place', label: 'Nơi nhận hồ sơ' },
    { name: 'contact', label: 'Liên hệ', value: `Phòng Hành chính – Tổng hợp, điện thoại ${m.cfg.contact_phone}` },
    { name: 'conditions', label: 'Điều kiện, tiêu chuẩn dự tuyển', type: 'textarea', rows: 4 },
    { name: 'description', label: 'Mô tả, ghi chú', type: 'textarea', rows: 2 },
    camp ? { name: 'legal_basis', label: 'Căn cứ pháp lý', type: 'textarea', rows: 2 } : null,
  ].filter(Boolean);
  const values = camp || { year: plan ? plan.year : yearNow(), method: planItems[0] ? planItems[0].method : 'xet_tuyen', plan_id: plan ? plan.id : undefined };
  return formModal({
    title: camp ? 'Sửa đợt tuyển dụng' : 'Lập đợt tuyển dụng', size: 'lg', fields, values,
    onSubmit: (v) => {
      const body = { ...v };
      if (plan) { body.plan_id = plan.id; body.plan_item_ids = (v.plan_item_ids || []).map(Number); }
      return camp ? api.put(`/recruit/campaigns/${camp.id}`, body) : api.post('/recruit/campaigns', body);
    },
  });
}

async function campaignsPage(el, ctx) {
  const { m, counts } = await start(ctx, 'Đợt tuyển dụng');
  const q = ctx.query;
  const rows = await api.get('/recruit/campaigns', { year: q.year, status: q.status, q: q.q });
  el.innerHTML = String(html`${shell(m, 'campaigns', counts)}
    <div class="filters">
      <label class="small muted">Năm <input type="number" data-f="year" value="${q.year || ''}" placeholder="Tất cả" style="min-width:110px"></label>
      <select data-f="status"><option value="">Mọi trạng thái</option>${Object.entries(m.campaign_status).map(([k, l]) => html`<option value="${k}" ${q.status === k ? raw('selected') : ''}>${l}</option>`)}</select>
      <input type="search" data-q placeholder="Tìm tên, số hiệu đợt…" value="${q.q || ''}">
      ${m.perms.admin ? html`<button class="btn primary ml-auto" data-act="new">${icon('plus', 'sm')} Lập đợt tuyển dụng</button>` : ''}
    </div>
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Số hiệu</th><th>Đợt tuyển dụng</th><th>Hình thức</th><th>Nhận hồ sơ</th><th class="num">Chỉ tiêu</th><th class="num">Hồ sơ</th><th class="num">Trúng tuyển</th><th>Trạng thái</th></tr></thead><tbody>
      ${rows.map((c) => html`<tr class="clickable" data-href="/recruit/campaigns/${c.id}"><td class="nowrap">${c.code || ''}</td><td><b>${c.title}</b>${c.my_role ? html`<div class="small muted">Bạn là ${m.council_roles[c.my_role].toLowerCase()}</div>` : ''}</td>
        <td>${m.methods[c.method]}</td><td class="small nowrap">${c.apply_from ? `${fmtDate(c.apply_from)} đến ${fmtDate(c.apply_to)}` : ''}</td><td class="num">${c.quota}</td><td class="num">${c.candidate_count}</td><td class="num">${c.passed_count}</td>
        <td>${statusBadge(map(m.campaign_status, CAMP_COLOR), c.status)}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Chưa có đợt tuyển dụng', 'layers')}</div>`}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  $('[data-q]', el).addEventListener('input', debounce((e) => ctx.setQuery({ q: e.target.value }, { replace: true }), 400));
  on(el, 'click', 'tr[data-href]', (e, t) => ctx.navigate(t.dataset.href));
  on(el, 'click', '[data-act=new]', async () => { const r = await campaignForm(m); if (r && r.id) ctx.navigate(`/recruit/campaigns/${r.id}`); });
}

const CTABS = [
  ['info', 'Thông tin chung', 'file-text'], ['setup', 'Hội đồng và các vòng', 'users'], ['candidates', 'Ứng viên', 'user'],
  ['schedule', 'Lịch kiểm tra, phỏng vấn', 'calendar'], ['scores', 'Chấm điểm', 'check-square'], ['result', 'Kết quả', 'award'],
];
async function campaignPage(el, ctx) {
  const { m, counts } = await start(ctx, 'Đợt tuyển dụng');
  const c = await api.get(`/recruit/campaigns/${ctx.params.id}`);
  ctx.setTitle(c.title);
  const a = c.access;
  const tab = CTABS.some(([k]) => k === ctx.query.tab) ? ctx.query.tab : 'info';
  const visibleTabs = CTABS.filter(([k]) => k === 'info' || k === 'setup' || a.candidates);
  const locked = ['announced', 'closed', 'cancelled'].includes(c.status);
  const cand = (c.counts || []).reduce((s, x) => s + x.n, 0);
  el.innerHTML = String(html`${shell(m, 'campaigns', counts)}
    <div class="row wrap mb"><a class="btn sm ghost" href="#/recruit/campaigns">${icon('arrow-left', 'sm')} Danh sách đợt</a>
      <h2 style="margin:0">${c.title}</h2>${statusBadge(map(m.campaign_status, CAMP_COLOR), c.status)}<span class="muted small">${c.code || ''}, ${c.method_label}</span>
      <div class="ml-auto row wrap" data-actions></div></div>
    ${c.warnings.length && a.config && !locked ? html`<div class="notice mb">${c.warnings.map((w) => html`<div>${icon('alert', 'sm')} ${w}</div>`)}</div>` : ''}
    <div class="tabs">${visibleTabs.map(([k, l, ic]) => html`<a href="#/recruit/campaigns/${c.id}?tab=${k}" class="${k === tab ? 'active' : ''}">${icon(ic, 'sm')}${l}${k === 'candidates' && a.candidates ? html`<span class="count">${cand}</span>` : ''}</a>`)}</div>
    <div data-body></div>`);
  const body = $('[data-body]', el);
  const reload = () => ctx.setQuery({}, { replace: true });
  // Nút thao tác trạng thái đợt
  const acts = [];
  if (a.config) {
    if (c.status === 'draft') acts.push(['open', 'Mở nhận hồ sơ', 'primary']);
    if (c.status === 'open') acts.push(['in_progress', 'Kết thúc nhận hồ sơ, tổ chức xét chọn', '']);
    if (c.status === 'in_progress') acts.push(['open', 'Mở lại nhận hồ sơ', 'ghost']);
    if (c.status === 'finalized') acts.push(['in_progress', 'Mở lại để sửa điểm', 'ghost']);
    if (c.status === 'announced') acts.push(['closed', 'Kết thúc đợt', '']);
    if (!['closed', 'cancelled', 'announced'].includes(c.status)) acts.push(['cancelled', 'Hủy đợt', 'ghost']);
  }
  $('[data-actions]', el).innerHTML = String(html`${a.candidates ? html`<a class="btn sm" href="#/recruit/campaigns/${c.id}/print">${icon('printer', 'sm')} In biên bản kết quả</a>` : ''}
    ${a.config && !locked ? html`<button class="btn sm" data-act="edit">${icon('edit', 'sm')} Sửa</button>` : ''}
    ${acts.map(([s, l, cls]) => html`<button class="btn sm ${cls}" data-status="${s}">${l}</button>`)}
    ${a.config && c.status === 'draft' ? html`<button class="btn sm ghost" data-act="del" title="Xóa đợt">${icon('trash', 'sm')}</button>` : ''}`);
  on(el, 'click', '[data-act=edit]', async () => { if (await campaignForm(m, { camp: c })) reload(); });
  on(el, 'click', '[data-act=del]', async () => {
    if (!(await confirmDialog('Xóa đợt tuyển dụng đang chuẩn bị này?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/recruit/campaigns/${c.id}`); ctx.navigate('/recruit/campaigns'); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-status]', async (e, t) => {
    const s = t.dataset.status;
    let reason = null;
    if (s === 'cancelled') { reason = await promptDialog({ title: 'Hủy đợt tuyển dụng', label: 'Lý do hủy', multiline: true, required: true, okText: 'Hủy đợt' }); if (reason === null) return; } else if (!(await confirmDialog(`Chuyển đợt sang “${m.campaign_status[s]}”?${s === 'in_progress' && c.status === 'finalized' ? ' Kết quả đã xác định sẽ bị xóa để xác định lại.' : ''}`))) return;
    try { await api.post(`/recruit/campaigns/${c.id}/status`, { status: s, reason }); toast('Đã cập nhật trạng thái', 'success'); reload(); } catch (err) { toastError(err); }
  });
  const T = { info: tabInfo, setup: tabSetup, candidates: tabCandidates, schedule: tabSchedule, scores: tabScores, result: tabResult };
  await T[tab](body, ctx, m, c, reload);
}

// ---- Thẻ Thông tin chung
async function tabInfo(body, ctx, m, c, reload) {
  const a = c.access;
  const locked = ['announced', 'closed', 'cancelled'].includes(c.status);
  body.innerHTML = String(html`<div class="grid side"><div class="stack">
    <div class="card card-body"><div class="detail-grid">
      <div class="k">Hình thức</div><div>${c.method_label}</div><div class="k">Năm</div><div>${c.year}</div>
      ${c.plan_title ? html`<div class="k">Kế hoạch</div><div><a href="#/recruit/plans/${c.plan_id}">${c.plan_title}</a></div>` : ''}
      <div class="k">Ngày thông báo</div><div>${fmtDate(c.notice_date) || html`<span class="muted">Chưa có</span>`}</div>
      <div class="k">Nhận phiếu đăng ký</div><div>${c.apply_from ? `Từ ${fmtDate(c.apply_from)} đến ${fmtDate(c.apply_to)}` : html`<span class="muted">Chưa đặt</span>`}</div>
      ${c.apply_place ? html`<div class="k">Nơi nhận hồ sơ</div><div>${c.apply_place}</div>` : ''}${c.contact ? html`<div class="k">Liên hệ</div><div>${c.contact}</div>` : ''}
      <div class="k">Điều kiện, tiêu chuẩn</div><div class="pre">${c.conditions || html`<span class="muted">Chưa nhập</span>`}</div>
      ${c.description ? html`<div class="k">Ghi chú</div><div class="pre">${c.description}</div>` : ''}
      <div class="k">Căn cứ pháp lý</div><div class="pre small">${c.legal_basis || ''}</div>
      ${c.cancel_reason ? html`<div class="k">Lý do hủy</div><div class="text-danger">${c.cancel_reason}</div>` : ''}
      ${c.result_decision_no ? html`<div class="k">Quyết định công nhận kết quả</div><div>${c.result_decision_no}</div>` : ''}
    </div></div>
    <section class="card"><div class="card-head">${icon('briefcase')}<h3>Vị trí, chỉ tiêu</h3>${a.config && !locked ? html`<div class="actions"><button class="btn sm" data-act="add-pos">${icon('plus', 'sm')} Thêm vị trí</button></div>` : ''}</div>
      ${c.positions.length ? html`<table class="table"><thead><tr><th>Vị trí việc làm</th><th>Phòng</th><th class="num">Chỉ tiêu</th><th class="num">Hồ sơ</th><th>Yêu cầu</th>${a.config && !locked ? html`<th></th>` : ''}</tr></thead><tbody>
        ${c.positions.map((p) => html`<tr><td><b>${p.position_name}</b></td><td>${p.department_name || ''}</td><td class="num">${p.quota}</td><td class="num">${a.candidates ? p.candidate_count : ''}</td><td class="small pre">${p.requirements || ''}</td>
          ${a.config && !locked ? html`<td class="nowrap"><button class="btn xs ghost" data-epos="${p.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-dpos="${p.id}" title="Xóa">${icon('trash', 'sm')}</button></td>` : ''}</tr>`)}</tbody></table>`
    : empty('Chưa có vị trí tuyển dụng', 'briefcase')}</section>
    <div class="card card-body" data-files></div>
  </div><div class="stack">
    <section class="card"><div class="card-head">${icon('users')}<h3>Hội đồng</h3></div><div class="card-body">${c.council.length ? c.council.map((x) => html`<div class="mb">${userCell(x.user_id, m.council_roles[x.role])}</div>`) : html`<span class="muted">Chưa thành lập</span>`}</div></section>
    <section class="card"><div class="card-head">${icon('clock')}<h3>Lịch sử</h3></div><div class="card-body">${historyTimeline(c.history.map((h) => ({ ...h, text: h.text })))}</div></section>
  </div></div>`);
  mountAttachments($('[data-files]', body), { entity: 'rc_campaign', entityId: c.id, canUpload: a.config, title: 'Văn bản của đợt (thông báo tuyển dụng, quyết định thành lập hội đồng, biên bản)' });
  const posForm = (p) => formModal({
    title: p ? 'Sửa vị trí' : 'Thêm vị trí tuyển dụng', values: p || { quota: 1 },
    fields: [...positionFields(m), { name: 'department_id', label: 'Phòng', type: 'department' }, { name: 'quota', label: 'Chỉ tiêu', type: 'number', required: true, min: 1 }, { name: 'requirements', label: 'Yêu cầu trình độ, chuyên ngành', type: 'textarea', rows: 3 }],
    onChange: (v, form) => attachDatalist(form, m),
    onSubmit: (v) => (p ? api.put(`/recruit/campaigns/${c.id}/positions/${p.id}`, posValues(v)) : api.post(`/recruit/campaigns/${c.id}/positions`, posValues(v))),
  });
  on(body, 'click', '[data-act=add-pos]', async () => { if (await posForm()) reload(); });
  on(body, 'click', '[data-epos]', async (e, t) => { if (await posForm(c.positions.find((p) => p.id === Number(t.dataset.epos)))) reload(); });
  on(body, 'click', '[data-dpos]', async (e, t) => {
    if (!(await confirmDialog('Xóa vị trí này khỏi đợt?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/recruit/campaigns/${c.id}/positions/${t.dataset.dpos}`); reload(); } catch (err) { toastError(err); }
  });
}

// ---- Thẻ Hội đồng và các vòng
async function tabSetup(body, ctx, m, c, reload) {
  const a = c.access;
  const edit = a.config && !['announced', 'closed', 'cancelled'].includes(c.status);
  body.innerHTML = String(html`<div class="grid c2">
    <section class="card"><div class="card-head">${icon('users')}<h3>Hội đồng tuyển dụng</h3>${edit ? html`<div class="actions"><button class="btn sm" data-act="council">${icon('edit', 'sm')} Cập nhật hội đồng</button></div>` : ''}</div>
      ${c.council.length ? html`<table class="table"><thead><tr><th>Thành viên</th><th>Vai trò</th><th>Ghi chú</th></tr></thead><tbody>${c.council.map((x) => html`<tr><td>${userCell(x.user_id, x.title || x.department_name)}</td><td>${m.council_roles[x.role]}</td><td class="small">${x.note || ''}</td></tr>`)}</tbody></table>`
    : empty('Chưa có thành viên hội đồng', 'users')}
      <div class="small muted card-body">Thành viên hội đồng tự động được xem hồ sơ ứng viên của đợt này (không gồm thông tin liên hệ) và chấm điểm. Chủ tịch, Phó Chủ tịch, thư ký xem được toàn bộ phiếu chấm.</div></section>
    <section class="card"><div class="card-head">${icon('layers')}<h3>Các vòng xét chọn</h3>${edit ? html`<div class="actions"><button class="btn sm" data-act="add-round">${icon('plus', 'sm')} Thêm vòng</button><button class="btn sm ghost" data-act="defaults">Bộ vòng mặc định</button></div>` : ''}</div>
      <div class="card-body">${c.rounds.length ? c.rounds.map((r) => html`<div class="rc-round">
        <div class="row wrap"><b>${r.name}</b>${r.is_final ? badge('Vòng tính kết quả', 'blue') : ''}<span class="small muted">${m.round_kinds[r.kind]}, ${m.scoring[r.scoring]}${r.scoring !== 'pass_fail' ? `, thang ${num(r.max_score)}, đạt từ ${num(r.pass_score)}` : ''}</span>
          ${edit ? html`<span class="ml-auto nowrap"><button class="btn xs ghost" data-eround="${r.id}" title="Sửa vòng">${icon('edit', 'sm')}</button>${r.scoring === 'sheet' ? html`<button class="btn xs" data-crit="${r.id}">Tiêu chí</button>` : ''}<button class="btn xs ghost" data-dround="${r.id}" title="Xóa vòng">${icon('trash', 'sm')}</button></span>` : ''}</div>
        ${r.description ? html`<div class="small muted">${r.description}</div>` : ''}
        ${r.scoring === 'sheet' ? html`<table class="table mt"><thead><tr><th>Tiêu chí</th><th class="num">Điểm tối đa</th></tr></thead><tbody>${r.criteria.length ? r.criteria.map((x) => html`<tr><td>${x.name}${x.description ? html`<div class="small muted">${x.description}</div>` : ''}</td><td class="num">${num(x.max_score)}</td></tr>`) : html`<tr><td colspan="2" class="muted">Chưa có tiêu chí</td></tr>`}
          <tr><td><b>Cộng</b></td><td class="num"><b>${num(r.criteria.reduce((s, x) => s + Number(x.max_score), 0))}</b></td></tr></tbody></table>` : ''}</div>`) : empty('Chưa cấu hình vòng', 'layers')}
      <div class="small muted mt">Điểm vòng chấm bằng phiếu = trung bình cộng tổng điểm các phiếu đã nộp. Người trúng tuyển: điểm vòng tính kết quả từ ${m.cfg.pass_score} trở lên, cộng điểm ưu tiên cao nhất (nếu có), lấy từ cao xuống thấp trong chỉ tiêu; đồng điểm ở chỉ tiêu cuối thì người có điểm vòng cuối cao hơn trúng tuyển, vẫn bằng nhau thì người đứng đầu quyết định.</div></div></section>
  </div>`);
  on(body, 'click', '[data-act=council]', async () => {
    const roles = Object.entries(m.council_roles);
    const cur = c.council;
    const fields = [
      ...roles.map(([k, l]) => ({ name: `r_${k}`, label: l, type: k === 'member' ? 'users' : (k === 'chair' ? 'user' : 'users'), value: k === 'chair' ? (cur.find((x) => x.role === 'chair') || {}).user_id : cur.filter((x) => x.role === k).map((x) => x.user_id) })),
    ];
    const r = await formModal({
      title: 'Cập nhật hội đồng tuyển dụng', size: 'lg', fields,
      intro: html`<div class="small muted">Theo quy định, hội đồng gồm Chủ tịch (người đứng đầu hoặc cấp phó), Phó Chủ tịch, ủy viên kiêm thư ký (người làm công tác tổ chức cán bộ) và các ủy viên. Một người chỉ giữ một vai trò.</div>`,
      onSubmit: (v) => {
        const members = [];
        for (const [k] of roles) { const val = v[`r_${k}`]; (Array.isArray(val) ? val : (val ? [val] : [])).forEach((uid) => members.push({ user_id: uid, role: k })); }
        return api.put(`/recruit/campaigns/${c.id}/council`, { members });
      },
    });
    if (r) { toast('Đã cập nhật hội đồng', 'success'); reload(); }
  });
  const roundForm = (r) => formModal({
    title: r ? 'Sửa vòng' : 'Thêm vòng', values: r || { kind: 'interview', scoring: 'sheet', max_score: 100, pass_score: m.cfg.pass_score },
    fields: [
      { name: 'name', label: 'Tên vòng', required: true, full: true, placeholder: 'VD: Vòng 2: Phỏng vấn' },
      { name: 'kind', label: 'Nội dung', type: 'select', required: true, options: Object.entries(m.round_kinds).map(([value, label]) => ({ value, label })) },
      { name: 'scoring', label: 'Cách đánh giá', type: 'select', required: true, options: Object.entries(m.scoring).map(([value, label]) => ({ value, label })) },
      { name: 'max_score', label: 'Thang điểm', type: 'number', min: 1, step: 'any' },
      { name: 'pass_score', label: 'Điểm đạt (từ)', type: 'number', min: 0, step: 'any' },
      { name: 'is_final', label: 'Vòng tính kết quả', type: 'checkbox', checkLabel: 'Điểm vòng này dùng để xếp hạng, xác định trúng tuyển' },
      { name: 'description', label: 'Mô tả', type: 'textarea', rows: 2 },
    ],
    onChange: (v, form) => { form.show('max_score', v.scoring !== 'pass_fail'); form.show('pass_score', v.scoring !== 'pass_fail'); },
    onSubmit: (v) => (r ? api.put(`/recruit/campaigns/${c.id}/rounds/${r.id}`, v) : api.post(`/recruit/campaigns/${c.id}/rounds`, v)),
  });
  on(body, 'click', '[data-act=add-round]', async () => { if (await roundForm()) reload(); });
  on(body, 'click', '[data-eround]', async (e, t) => { if (await roundForm(c.rounds.find((r) => r.id === Number(t.dataset.eround)))) reload(); });
  on(body, 'click', '[data-dround]', async (e, t) => {
    if (!(await confirmDialog('Xóa vòng này?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/recruit/campaigns/${c.id}/rounds/${t.dataset.dround}`); reload(); } catch (err) { toastError(err); }
  });
  on(body, 'click', '[data-act=defaults]', async () => {
    if (!(await confirmDialog('Thay các vòng hiện có bằng bộ vòng mặc định theo hình thức tuyển dụng?', { okText: 'Áp dụng' }))) return;
    try { await api.post(`/recruit/campaigns/${c.id}/rounds/defaults`); reload(); } catch (err) { toastError(err); }
  });
  on(body, 'click', '[data-crit]', async (e, t) => { if (await criteriaEditor(c, c.rounds.find((r) => r.id === Number(t.dataset.crit)))) reload(); });
}
function criteriaEditor(c, r) {
  return new Promise((resolve) => {
    let rows = r.criteria.map((x) => ({ id: x.id, name: x.name, max_score: x.max_score, description: x.description || '' }));
    if (!rows.length) rows = [{ name: '', max_score: r.max_score, description: '' }];
    const md = modal({
      title: `Tiêu chí chấm: ${r.name}`, size: 'lg',
      body: html`<div data-rows></div><button class="btn sm mt" data-add>${icon('plus', 'sm')} Thêm tiêu chí</button><div class="small mt" data-sum></div>`,
      footer: html`<button class="btn" data-close>Hủy</button><button class="btn primary" data-save>Lưu</button>`,
      onClose: () => resolve(false),
    });
    const host = $('[data-rows]', md.el);
    const sync = () => { $$('[data-i]', host).forEach((row) => { const i = Number(row.dataset.i); rows[i].name = $('[data-k=name]', row).value; rows[i].max_score = Number($('[data-k=max]', row).value); rows[i].description = $('[data-k=desc]', row).value; }); };
    const render = () => {
      host.innerHTML = String(html`${rows.map((x, i) => html`<div class="rc-crit" data-i="${i}"><input data-k="name" value="${x.name}" placeholder="Tên tiêu chí"><input data-k="max" type="number" step="any" min="0.5" value="${x.max_score}" title="Điểm tối đa">
        <input data-k="desc" value="${x.description}" placeholder="Mô tả, hướng dẫn chấm"><button class="btn xs ghost" data-del="${i}" title="Xóa">${icon('trash', 'sm')}</button></div>`)}`);
      const sum = rows.reduce((s, x) => s + (Number(x.max_score) || 0), 0);
      $('[data-sum]', md.el).innerHTML = String(html`Tổng điểm tối đa: <b class="${Math.abs(sum - r.max_score) > 0.001 ? 'text-danger' : 'text-success'}">${num(sum)}</b> / thang điểm vòng ${num(r.max_score)}`);
    };
    render();
    host.addEventListener('input', () => { sync(); const sum = rows.reduce((s, x) => s + (Number(x.max_score) || 0), 0); $('[data-sum]', md.el).innerHTML = String(html`Tổng điểm tối đa: <b class="${Math.abs(sum - r.max_score) > 0.001 ? 'text-danger' : 'text-success'}">${num(sum)}</b> / thang điểm vòng ${num(r.max_score)}`); });
    on(md.el, 'click', '[data-add]', () => { sync(); rows.push({ name: '', max_score: 10, description: '' }); render(); });
    on(md.el, 'click', '[data-del]', (e, t) => { sync(); rows.splice(Number(t.dataset.del), 1); render(); });
    on(md.el, 'click', '[data-save]', async () => {
      sync();
      try { await api.put(`/recruit/campaigns/${c.id}/rounds/${r.id}/criteria`, { criteria: rows.filter((x) => x.name.trim()) }); toast('Đã lưu tiêu chí', 'success'); resolve(true); md.close(true); } catch (err) { toastError(err); }
    });
  });
}

// ---- Thẻ Ứng viên: bảng kéo thả theo vòng, danh sách
function columnOf(x) {
  if (x.status === 'rejected') return 'rejected';
  if (x.result === 'passed') return 'passed';
  if (x.result === 'not_passed' || x.result === 'tie') return 'not_passed';
  return `r${x.round_seq}`;
}
function resultText(x, rounds) {
  return rounds.map((r) => {
    const rr = x.results.find((y) => y.round_id === r.id);
    if (!rr) return null;
    return `V${r.seq}: ${r.scoring === 'pass_fail' ? (rr.passed ? 'đạt' : 'không đạt') : `${num(rr.score)}${rr.passed === 0 ? ' (không đạt)' : ''}`}`;
  }).filter(Boolean).join(', ');
}
async function tabCandidates(body, ctx, m, c, reload) {
  const a = c.access;
  const data = await api.get(`/recruit/campaigns/${c.id}/candidates`);
  const view = ctx.query.view === 'list' ? 'list' : 'board';
  const q = ctx.query.q || ''; const pos = ctx.query.pos || '';
  const canMove = a.manageCandidates && ['draft', 'open', 'in_progress'].includes(c.status);
  const items = data.items.filter((x) => (!pos || String(x.cpos_id) === pos) && (!q || unaccent(`${x.full_name} ${x.major || ''} ${x.education_level || ''}`).includes(unaccent(q))));
  const cols = [
    ...data.rounds.map((r) => ({ key: `r${r.seq}`, label: r.name, seq: r.seq })),
    { key: 'passed', label: 'Trúng tuyển' }, { key: 'not_passed', label: 'Không trúng tuyển' }, { key: 'rejected', label: 'Bị loại' },
  ];
  const card = (x) => html`<div class="kcard rc-card" ${canMove ? raw('draggable="true"') : ''} data-cid="${x.id}">
    <div class="kt">${x.full_name}</div>
    <div class="km">${x.position_name || ''}${x.birth_date ? html`<span>${x.birth_date.slice(0, 4)}</span>` : ''}${x.gender ? html`<span>${x.gender}</span>` : ''}</div>
    <div class="km">${x.education_level || ''}${x.major ? `, ${x.major}` : ''}</div>
    <div class="km">${x.priority_code ? badge(`Ưu tiên ${x.priority_code}`, 'violet') : ''}${x.file_count ? html`<span title="Tệp hồ sơ">${icon('paperclip', 'sm')} ${x.file_count}</span>` : ''}
      ${x.duplicates ? badge('Có thể trùng', 'orange') : ''}${x.result === 'tie' ? badge('Đồng điểm', 'orange') : ''}${x.anonymized_at ? badge('Đã ẩn danh', 'gray') : ''}</div>
    ${resultText(x, data.rounds) ? html`<div class="km small">${resultText(x, data.rounds)}</div>` : ''}
    ${x.status === 'rejected' && x.reject_reason ? html`<div class="km small text-danger">${x.reject_reason}</div>` : ''}
    ${x.total_score !== null && x.total_score !== undefined ? html`<div class="km small">Tổng ${num(x.total_score)}${x.rank_no ? `, hạng ${x.rank_no}` : ''}</div>` : ''}</div>`;
  const page = Number(ctx.query.page) || 1; const size = 50;
  body.innerHTML = String(html`<div class="filters">
      <div class="row"><button class="btn sm ${view === 'board' ? 'primary' : ''}" data-view="board">${icon('columns', 'sm')} Bảng theo vòng</button><button class="btn sm ${view === 'list' ? 'primary' : ''}" data-view="list">${icon('list', 'sm')} Danh sách</button></div>
      <select data-f="pos"><option value="">Mọi vị trí</option>${data.positions.map((p) => html`<option value="${p.id}" ${pos === String(p.id) ? raw('selected') : ''}>${p.position_name}</option>`)}</select>
      <input type="search" data-q placeholder="Tìm họ tên, chuyên ngành…" value="${q}">
      ${a.manageCandidates && !['announced', 'closed', 'cancelled', 'finalized'].includes(c.status) ? html`<div class="ml-auto row"><button class="btn sm" data-act="import">${icon('upload', 'sm')} Nhập từ Excel</button><button class="btn sm primary" data-act="add">${icon('plus', 'sm')} Thêm hồ sơ</button></div>` : ''}
    </div>
    ${!a.manageCandidates ? html`<div class="notice mb">Bạn xem hồ sơ với vai trò thành viên hội đồng; thông tin liên hệ của ứng viên được ẩn theo quy định bảo vệ dữ liệu cá nhân.</div>` : ''}
    ${!data.items.length ? html`<div class="card">${empty('Chưa có hồ sơ ứng viên', 'user')}</div>` : view === 'board'
    ? html`<div class="kanban rc-board">${cols.map((col) => {
      const list = items.filter((x) => columnOf(x) === col.key);
      return html`<div class="kanban-col"><div class="kanban-col-head">${col.label}<span class="count">${list.length}</span></div><div class="kanban-col-body" data-col="${col.key}">${list.map(card)}</div></div>`;
    })}</div>${canMove ? html`<div class="small muted mt">Kéo thẻ sang cột vòng khác để chuyển vòng, sang cột “Bị loại” để loại hồ sơ (chọn lý do). Cột trúng tuyển, không trúng tuyển do hệ thống xác định ở thẻ Kết quả.</div>` : ''}`
      : html`<div class="table-wrap"><table class="table"><thead><tr><th>Họ và tên</th><th>Năm sinh</th><th>Giới tính</th><th>Vị trí</th><th>Trình độ, chuyên ngành</th><th>Ưu tiên</th><th>Vòng hiện tại</th><th>Kết quả các vòng</th><th>Trạng thái</th></tr></thead><tbody>
        ${items.slice((page - 1) * size, page * size).map((x) => html`<tr class="clickable" data-href="/recruit/candidates/${x.id}"><td><b>${x.full_name}</b>${x.duplicates ? html` ${badge('Có thể trùng', 'orange')}` : ''}</td><td>${(x.birth_date || '').slice(0, 4)}</td><td>${x.gender || ''}</td>
          <td>${x.position_name || ''}</td><td class="small">${x.education_level || ''}${x.major ? `, ${x.major}` : ''}</td><td>${x.priority_code || ''}</td>
          <td class="small">${(data.rounds.find((r) => r.seq === x.round_seq) || {}).name || ''}</td><td class="small">${resultText(x, data.rounds)}</td>
          <td>${x.status === 'rejected' ? badge('Bị loại', 'red') : x.result ? statusBadge(map(m.results, RESULT_COLOR), x.result) : badge('Đang xét', 'blue')}</td></tr>`)}</tbody></table></div>
        ${items.length > size ? pager({ page, size, total: items.length }) : ''}`}`);
  on(body, 'click', '[data-view]', (e, t) => ctx.setQuery({ view: t.dataset.view, page: '' }, { replace: true }));
  on(body, 'click', '[data-page]', (e, t) => ctx.setQuery({ page: t.dataset.page }, { replace: true }));
  $('[data-f=pos]', body).addEventListener('change', (e) => ctx.setQuery({ pos: e.target.value, page: '' }, { replace: true }));
  $('[data-q]', body).addEventListener('input', debounce((e) => ctx.setQuery({ q: e.target.value, page: '' }, { replace: true }), 400));
  on(body, 'click', 'tr[data-href]', (e, t) => ctx.navigate(t.dataset.href));
  on(body, 'click', '.rc-card', (e, t) => ctx.navigate(`/recruit/candidates/${t.dataset.cid}`));
  on(body, 'click', '[data-act=add]', async () => { const r = await candidateForm(m, c, data.positions); if (r && r.id) reload(); });
  on(body, 'click', '[data-act=import]', () => importDialog(c, reload));
  // Kéo thả giữa các cột
  let dragId = null;
  on(body, 'dragstart', '.rc-card', (e, t) => { dragId = t.dataset.cid; e.dataTransfer.effectAllowed = 'move'; });
  on(body, 'dragover', '.kanban-col-body', (e, t) => { if (!dragId) return; e.preventDefault(); t.classList.add('drag-over'); });
  on(body, 'dragleave', '.kanban-col-body', (e, t) => t.classList.remove('drag-over'));
  on(body, 'drop', '.kanban-col-body', async (e, t) => {
    e.preventDefault(); t.classList.remove('drag-over');
    const id = dragId; dragId = null;
    if (!id) return;
    const x = data.items.find((y) => y.id === Number(id));
    const to = t.dataset.col; const from = columnOf(x);
    if (to === from) return;
    try {
      if (to === 'passed' || to === 'not_passed') { toast('Kết quả trúng tuyển được xác định ở thẻ Kết quả theo điểm và chỉ tiêu', 'warning'); return; }
      if (to === 'rejected') { if (await rejectDialog(m, x)) reload(); return; }
      const seq = Number(to.slice(1));
      if (x.status === 'rejected') await api.post(`/recruit/candidates/${x.id}/restore`, { round_seq: seq });
      else await api.post(`/recruit/candidates/${x.id}/move`, { round_seq: seq });
      toast('Đã chuyển vòng', 'success'); reload();
    } catch (err) { toastError(err); }
  });
}
async function rejectDialog(m, x) {
  const r = await formModal({
    title: `Loại hồ sơ: ${x.full_name}`, submitText: 'Loại hồ sơ',
    fields: [
      { name: 'reason_id', label: 'Lý do loại', type: 'select', required: true, numeric: true, options: m.reasons.map((y) => ({ value: y.id, label: y.name })) },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ],
    onSubmit: (v) => api.post(`/recruit/candidates/${x.id}/reject`, v),
  });
  if (r) toast('Đã loại hồ sơ', 'success');
  return !!r;
}
function candidateForm(m, c, positions, x = null) {
  return formModal({
    title: x ? 'Sửa hồ sơ ứng viên' : 'Thêm hồ sơ ứng viên', size: 'lg', values: x ? { ...x, consent: !!x.consent } : { cpos_id: positions.length === 1 ? positions[0].id : undefined },
    fields: [
      { name: 'full_name', label: 'Họ và tên', required: true },
      { name: 'cpos_id', label: 'Vị trí dự tuyển', type: 'select', required: true, numeric: true, options: positions.map((p) => ({ value: p.id, label: p.position_name })) },
      { name: 'birth_date', label: 'Ngày sinh', type: 'date' },
      { name: 'gender', label: 'Giới tính', type: 'select', options: [{ value: 'Nam', label: 'Nam' }, { value: 'Nữ', label: 'Nữ' }] },
      { name: 'phone', label: 'Điện thoại' }, { name: 'email', label: 'Email', type: 'email' },
      { name: 'address', label: 'Địa chỉ liên hệ', full: true },
      { name: 'education_level', label: 'Trình độ', placeholder: 'VD: Đại học, Thạc sĩ' }, { name: 'major', label: 'Chuyên ngành' },
      { name: 'school', label: 'Cơ sở đào tạo', full: true },
      { name: 'priority_code', label: 'Đối tượng ưu tiên', type: 'select', full: true, options: m.priorities.map((p) => ({ value: p.code, label: `${p.code} (+${String(p.points).replace('.', ',')} điểm): ${p.label}` })), placeholder: 'Không thuộc diện ưu tiên' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      !x ? { name: 'files', label: 'Tệp hồ sơ (Phiếu đăng ký dự tuyển, văn bằng)', type: 'files' } : null,
      { name: 'consent', label: 'Bảo vệ dữ liệu cá nhân', type: 'checkbox', checkLabel: 'Ứng viên đã đồng ý cho cơ quan xử lý dữ liệu cá nhân phục vụ tuyển dụng (Nghị định 13/2023/NĐ-CP)' },
    ].filter(Boolean),
    onSubmit: async (v) => {
      const bodyData = { ...v, file_ids: v.files || [] };
      delete bodyData.files;
      if (x) return api.put(`/recruit/candidates/${x.id}`, bodyData);
      try { return await api.post(`/recruit/campaigns/${c.id}/candidates`, bodyData); } catch (err) {
        if (err.status === 409 && (await confirmDialog(`${err.message}\n\nVẫn thêm hồ sơ này?`, { okText: 'Vẫn thêm' }))) return api.post(`/recruit/campaigns/${c.id}/candidates`, { ...bodyData, force: true });
        throw err;
      }
    },
  });
}
function importDialog(c, done) {
  let file = null; let data64 = null;
  const md = modal({
    title: 'Nhập hồ sơ ứng viên từ Excel', size: 'lg',
    body: html`<p class="small">Tệp Excel (.xlsx) hoặc CSV, dòng đầu là tiêu đề cột. <a href="/api/recruit/campaigns/${c.id}/import-template?format=xlsx">${icon('download', 'sm')} Tải tệp mẫu</a></p>
      <input type="file" accept=".xlsx,.csv" data-file>
      <label class="check mt"><input type="checkbox" data-skip checked> Bỏ qua hồ sơ trùng với hồ sơ đã có trong đợt</label>
      <div data-out class="mt"></div>`,
    footer: html`<button class="btn" data-close>Đóng</button><button class="btn" data-check disabled>${icon('check', 'sm')} Kiểm tra</button><button class="btn primary" data-import disabled>${icon('upload', 'sm')} Nhập</button>`,
  });
  const out = $('[data-out]', md.el);
  $('[data-file]', md.el).addEventListener('change', async (e) => {
    file = e.target.files[0]; data64 = null;
    if (!file) return;
    const buf = new Uint8Array(await file.arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    data64 = btoa(s);
    $('[data-check]', md.el).disabled = false; $('[data-import]', md.el).disabled = true; out.innerHTML = '';
  });
  const payload = (dry) => ({ filename: file.name, data: data64, dry_run: dry, skip_duplicates: $('[data-skip]', md.el).checked });
  $('[data-check]', md.el).addEventListener('click', async () => {
    try {
      const r = await api.post(`/recruit/campaigns/${c.id}/import`, payload(true));
      out.innerHTML = String(html`<div class="row wrap mb">${badge(`${r.total} dòng`, 'blue')}${badge(`${r.valid} hợp lệ`, 'green')}${r.errors ? badge(`${r.errors} lỗi`, 'red') : ''}${r.duplicates ? badge(`${r.duplicates} có thể trùng`, 'orange') : ''}
        ${r.unknown_headers.length ? html`<span class="small muted">Cột không dùng: ${r.unknown_headers.join(', ')}</span>` : ''}</div>
        <div class="table-wrap" style="max-height:340px"><table class="table"><thead><tr><th>Dòng</th><th>Họ và tên</th><th>Vị trí</th><th>Kiểm tra</th></tr></thead><tbody>
        ${r.rows.map((x) => html`<tr><td>${x.line}</td><td>${x.full_name}</td><td>${x.position || ''}</td><td class="small">${x.errors.length ? html`<span class="text-danger">${x.errors.join('; ')}</span>` : ''}
          ${x.duplicates.map((d) => html`<div class="text-warning">Trùng ${d.same_campaign ? 'trong đợt' : `đợt ${d.campaign_title}`}: ${d.full_name} (${d.reasons.join(', ')})</div>`)}
          ${!x.errors.length && !x.duplicates.length ? html`<span class="text-success">Hợp lệ</span>` : ''}${x.skip ? html`<div class="muted">Sẽ bỏ qua</div>` : ''}</td></tr>`)}</tbody></table></div>`);
      $('[data-import]', md.el).disabled = !r.rows.some((x) => !x.skip);
    } catch (err) { toastError(err); }
  });
  $('[data-import]', md.el).addEventListener('click', async () => {
    try {
      const r = await api.post(`/recruit/campaigns/${c.id}/import`, payload(false));
      toast(`Đã nhập ${r.imported} hồ sơ, bỏ qua ${r.skipped}`, 'success'); md.close(); done();
    } catch (err) { toastError(err); }
  });
}

// ---- Thẻ Lịch kiểm tra, phỏng vấn
async function tabSchedule(body, ctx, m, c, reload) {
  const a = c.access;
  const [list, cands] = await Promise.all([api.get(`/recruit/campaigns/${c.id}/schedules`), api.get(`/recruit/campaigns/${c.id}/candidates`)]);
  const edit = a.secretary && !['announced', 'closed', 'cancelled'].includes(c.status);
  body.innerHTML = String(html`<div class="filters">${!m.mail_configured ? html`<span class="small muted">Máy chủ thư chưa cấu hình: chưa gửi được thư mời ứng viên qua email.</span>` : ''}
    ${edit ? html`<button class="btn primary ml-auto" data-act="new">${icon('plus', 'sm')} Lập lịch</button>` : ''}</div>
    ${list.length ? list.map((s) => html`<section class="card mb"><div class="card-head">${icon('calendar')}<h3>${s.title}</h3><span class="muted small">${s.round_name || ''}</span>
      <div class="actions">${edit ? html`<button class="btn sm" data-notify="${s.id}">${icon('bell', 'sm')} Thông báo hội đồng</button>
        ${a.manageCandidates ? html`<button class="btn sm" data-invite="${s.id}" ${m.mail_configured ? '' : raw('disabled title="Chưa cấu hình máy chủ thư"')}>${icon('mail', 'sm')} Gửi thư mời</button>` : ''}
        <button class="btn sm ghost" data-edit="${s.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn sm ghost" data-del="${s.id}" title="Xóa">${icon('trash', 'sm')}</button>` : ''}</div></div>
      <div class="card-body"><div class="detail-grid"><div class="k">Thời gian</div><div>${fmtDateTime(s.start_at)}${s.end_at ? ` đến ${fmtDateTime(s.end_at)}` : ''}</div>
        <div class="k">Địa điểm</div><div>${s.location || ''}</div><div class="k">Người chấm</div><div>${s.graders.length ? s.graders.map((g) => g.full_name).join(', ') : html`<span class="muted">Chưa phân công</span>`}</div>
        ${s.note ? html`<div class="k">Ghi chú</div><div class="pre">${s.note}</div>` : ''}
        <div class="k">Đã thông báo hội đồng</div><div>${s.council_notified_at ? fmtDateTime(s.council_notified_at) : html`<span class="muted">Chưa</span>`}</div></div>
        <table class="table mt"><thead><tr><th>Ứng viên</th><th>Giờ dự kiến</th><th>Thư mời</th></tr></thead><tbody>${s.candidates.length ? s.candidates.map((x) => html`<tr><td><a href="#/recruit/candidates/${x.candidate_id}">${x.full_name}</a>${x.status === 'rejected' ? html` ${badge('Bị loại', 'red')}` : ''}</td>
          <td>${x.slot_at ? fmtDateTime(x.slot_at) : ''}</td><td class="small">${x.invite_status === 'sent' ? `Đã gửi ${fmtDateTime(x.invited_at)}` : x.invite_status === 'skipped' ? 'Không có email' : (x.has_email ? '' : 'Không có email')}</td></tr>`) : html`<tr><td colspan="3" class="muted">Chưa có ứng viên</td></tr>`}</tbody></table></div></section>`)
    : html`<div class="card">${empty('Chưa có lịch kiểm tra, phỏng vấn', 'calendar')}</div>`}`);
  const form = (s) => formModal({
    title: s ? 'Sửa lịch' : 'Lập lịch kiểm tra, phỏng vấn', size: 'lg',
    values: s ? { ...s, grader_ids: s.graders.map((g) => g.user_id), candidate_ids: s.candidates.map((x) => String(x.candidate_id)) } : { round_id: (cands.rounds[cands.rounds.length - 1] || {}).id },
    fields: [
      { name: 'round_id', label: 'Vòng', type: 'select', numeric: true, options: cands.rounds.map((r) => ({ value: r.id, label: r.name })) },
      { name: 'title', label: 'Nội dung', required: true, placeholder: 'VD: Phỏng vấn vị trí Chuyên viên quản lý dự án' },
      { name: 'start_at', label: 'Bắt đầu', type: 'datetime', required: true }, { name: 'end_at', label: 'Kết thúc', type: 'datetime' },
      { name: 'location', label: 'Địa điểm', full: true, placeholder: 'VD: Phòng họp Ban QLDA' },
      { name: 'grader_ids', label: 'Người chấm (thành viên hội đồng)', type: 'users', filter: (u) => c.council.some((x) => x.user_id === u.id) },
      s ? null : { name: 'all_in_round', label: 'Ứng viên', type: 'checkbox', checkLabel: 'Tự thêm tất cả ứng viên đang ở vòng đã chọn' },
      { name: 'candidate_ids', label: 'Chọn ứng viên', type: 'checks', options: cands.items.filter((x) => x.status === 'active').map((x) => ({ value: x.id, label: `${x.full_name} (V${x.round_seq})` })) },
      { name: 'note', label: 'Ghi chú cho hội đồng', type: 'textarea', rows: 2 },
    ].filter(Boolean),
    onChange: (v, f) => f.show('candidate_ids', !v.all_in_round),
    onSubmit: (v) => {
      const b = { ...v, candidate_ids: v.all_in_round ? undefined : (v.candidate_ids || []).map(Number) };
      return s ? api.put(`/recruit/schedules/${s.id}`, b) : api.post(`/recruit/campaigns/${c.id}/schedules`, b);
    },
  });
  const find = (id) => list.find((s) => s.id === Number(id));
  on(body, 'click', '[data-act=new]', async () => { if (await form()) reload(); });
  on(body, 'click', '[data-edit]', async (e, t) => { if (await form(find(t.dataset.edit))) reload(); });
  on(body, 'click', '[data-del]', async (e, t) => {
    if (!(await confirmDialog('Xóa lịch này?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/recruit/schedules/${t.dataset.del}`); reload(); } catch (err) { toastError(err); }
  });
  on(body, 'click', '[data-notify]', async (e, t) => {
    const s = find(t.dataset.notify);
    const r = await formModal({ title: 'Thông báo lịch cho hội đồng', submitText: 'Gửi thông báo', fields: [{ name: 'all_council', label: 'Người nhận', type: 'checkbox', checkLabel: 'Gửi cho toàn bộ hội đồng (mặc định chỉ người chấm của lịch)', value: !s.graders.length }], onSubmit: (v) => api.post(`/recruit/schedules/${s.id}/notify-council`, v) });
    if (r) { toast(`Đã thông báo ${r.sent} thành viên`, 'success'); reload(); }
  });
  on(body, 'click', '[data-invite]', async (e, t) => {
    const s = find(t.dataset.invite);
    if (!(await confirmDialog(`Gửi thư mời qua email cho ${s.candidates.length} ứng viên của lịch này theo mẫu thư “Thư mời”?`, { okText: 'Gửi thư mời' }))) return;
    try { const r = await api.post(`/recruit/schedules/${s.id}/invite`, {}); toast(`Đã xếp ${r.sent} thư vào hàng đợi gửi, ${r.skipped} hồ sơ không có email`, 'success'); reload(); } catch (err) { toastError(err); }
  });
}

// ---- Thẻ Chấm điểm
async function tabScores(body, ctx, m, c, reload) {
  const a = c.access;
  const rounds = c.rounds;
  const rid = Number(ctx.query.round) || (rounds.find((r) => r.scoring === 'sheet') || rounds[0] || {}).id;
  const rd = rounds.find((r) => r.id === rid);
  if (!rd) { body.innerHTML = String(html`<div class="card">${empty('Chưa cấu hình vòng', 'layers')}</div>`); return; }
  const stageOpen = ['open', 'in_progress'].includes(c.status);
  let data = null;
  if (a.allSheets) data = await api.get(`/recruit/campaigns/${c.id}/rounds/${rd.id}/scores`);
  const cands = a.allSheets ? null : await api.get(`/recruit/campaigns/${c.id}/candidates`);
  body.innerHTML = String(html`<div class="filters"><div class="row wrap">${rounds.map((r) => html`<button class="btn sm ${r.id === rd.id ? 'primary' : ''}" data-round="${r.id}">${r.name}</button>`)}</div>
      <div class="ml-auto row">${a.secretary && stageOpen && rd.scoring === 'sheet' ? html`<button class="btn sm" data-act="agg">${icon('refresh', 'sm')} Tổng hợp điểm</button>` : ''}
        ${a.manageCandidates && stageOpen ? html`<button class="btn sm primary" data-act="advance">${icon('check', 'sm')} Chốt vòng: chuyển người đạt, loại người không đạt</button>` : ''}</div></div>
    <div class="small muted mb">${m.scoring[rd.scoring]}${rd.scoring !== 'pass_fail' ? `, thang ${num(rd.max_score)}, đạt từ ${num(rd.pass_score)}` : ''}. ${rd.scoring === 'sheet' ? 'Mỗi thành viên chấm độc lập trên phiếu của mình; điểm vòng là trung bình cộng các phiếu đã nộp.' : 'Thư ký hội đồng nhập kết quả cho từng ứng viên.'}</div>
    ${a.allSheets ? (data.rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Ứng viên</th><th>Vị trí</th>${rd.scoring === 'sheet' ? data.graders.map((g) => html`<th class="num">${g.full_name}</th>`) : ''}<th class="num">Điểm vòng</th><th>Kết quả</th><th></th></tr></thead><tbody>
      ${data.rows.map((x) => html`<tr><td><a href="#/recruit/candidates/${x.id}">${x.full_name}</a>${x.status === 'rejected' ? html` ${badge('Bị loại', 'red')}` : ''}</td><td class="small">${x.position_name || ''}</td>
        ${rd.scoring === 'sheet' ? data.graders.map((g) => { const s = x.sheets.find((y) => y.grader_id === g.id); return html`<td class="num">${s ? html`${num(s.total)}${s.status !== 'submitted' ? html`<div class="small muted">nháp</div>` : ''}${s.status === 'submitted' && a.secretary && stageOpen ? html`<div><button class="btn xs ghost" data-reopen="${s.id}" title="Trả lại phiếu để chấm lại">${icon('undo', 'sm')}</button></div>` : ''}` : ''}</td>`; }) : ''}
        <td class="num"><b>${x.result && x.result.score !== null ? num(x.result.score) : ''}</b></td>
        <td>${x.result && x.result.passed !== null && x.result.passed !== undefined ? (x.result.passed ? badge('Đạt', 'green') : badge('Không đạt', 'red')) : html`<span class="muted small">Chưa có</span>`}</td>
        <td class="nowrap">${rd.scoring === 'sheet' && c.my_role && x.status === 'active' && stageOpen ? html`<button class="btn xs" data-sheet="${x.id}">Phiếu của tôi</button>` : ''}
          ${rd.scoring !== 'sheet' && a.secretary && x.status === 'active' && stageOpen ? html`<button class="btn xs" data-result="${x.id}">Nhập kết quả</button>` : ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Chưa có ứng viên ở vòng này', 'user')}</div>`)
    : html`${(() => {
      const list = cands.items.filter((x) => x.status === 'active' && x.round_seq >= rd.seq);
      return list.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Ứng viên</th><th>Vị trí</th><th class="num">Phiếu của tôi</th><th></th></tr></thead><tbody>
        ${list.map((x) => { const s = x.my_sheets.find((y) => y.round_id === rd.id); return html`<tr><td><a href="#/recruit/candidates/${x.id}">${x.full_name}</a></td><td class="small">${x.position_name || ''}</td>
          <td class="num">${s ? html`${num(s.total)} ${s.status === 'submitted' ? badge('Đã nộp', 'green') : badge('Nháp', 'gray')}` : html`<span class="muted small">Chưa chấm</span>`}</td>
          <td>${rd.scoring === 'sheet' && stageOpen ? html`<button class="btn xs" data-sheet="${x.id}">${s && s.status === 'submitted' ? 'Xem phiếu' : 'Chấm điểm'}</button>` : ''}</td></tr>`; })}</tbody></table></div>`
        : html`<div class="card">${empty('Chưa có ứng viên ở vòng này', 'user')}</div>`;
    })()}`}`);
  on(body, 'click', '[data-round]', (e, t) => ctx.setQuery({ round: t.dataset.round }, { replace: true }));
  on(body, 'click', '[data-sheet]', async (e, t) => { if (await scoreSheet(t.dataset.sheet, rd.id)) reload(); });
  on(body, 'click', '[data-result]', async (e, t) => { if (await resultForm(c, rd, t.dataset.result)) reload(); });
  on(body, 'click', '[data-reopen]', async (e, t) => {
    if (!(await confirmDialog('Trả lại phiếu chấm này để thành viên chấm lại?', { okText: 'Trả lại' }))) return;
    try { await api.post(`/recruit/scores/${t.dataset.reopen}/reopen`); reload(); } catch (err) { toastError(err); }
  });
  on(body, 'click', '[data-act=agg]', async () => {
    try { const r = await api.post(`/recruit/campaigns/${c.id}/rounds/${rd.id}/aggregate`); toast(`Đã tổng hợp điểm ${r.updated} ứng viên`, 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(body, 'click', '[data-act=advance]', async () => {
    if (!(await confirmDialog(`Chốt ${rd.name}: ứng viên đạt chuyển sang vòng kế tiếp, ứng viên không đạt bị loại (lý do “Kết quả vòng không đạt yêu cầu”). Ứng viên chưa có kết quả giữ nguyên.`, { okText: 'Chốt vòng' }))) return;
    try { const r = await api.post(`/recruit/campaigns/${c.id}/rounds/${rd.id}/advance`); toast(`Chuyển vòng ${r.advanced}, loại ${r.rejected}, chưa có kết quả ${r.pending}`, 'success'); reload(); } catch (err) { toastError(err); }
  });
}
function resultForm(c, rd, cid) {
  return formModal({
    title: `Nhập kết quả ${rd.name}`, size: 'sm',
    fields: rd.scoring === 'direct'
      ? [{ name: 'score', label: `Điểm (thang ${rd.max_score})`, type: 'number', required: true, min: 0, max: rd.max_score, step: 'any', help: `Đạt từ ${rd.pass_score}` }, { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }]
      : [{ name: 'passed', label: 'Kết quả', type: 'radio', required: true, options: [{ value: '1', label: 'Đạt' }, { value: '0', label: 'Không đạt' }] }, { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }],
    onSubmit: (v) => api.put(`/recruit/candidates/${cid}/rounds/${rd.id}/result`, { ...v, passed: v.passed === undefined ? undefined : v.passed === '1' }),
  });
}
/** Phiếu chấm của thành viên hội đồng theo tiêu chí. */
async function scoreSheet(cid, rid) {
  const d = await api.get(`/recruit/candidates/${cid}/rounds/${rid}/sheet`);
  const items = (d.sheet && d.sheet.items) || {};
  const ro = !d.can_score;
  return new Promise((resolve) => {
    const md = modal({
      title: `Phiếu chấm: ${d.candidate.full_name}`, size: 'lg',
      body: html`<div class="small muted mb">${d.round.name}${d.candidate.position_name ? `, vị trí ${d.candidate.position_name}` : ''}. Thang điểm ${num(d.round.max_score)}.</div>
        ${d.sheet && d.sheet.status === 'submitted' ? html`<div class="notice mb">Phiếu đã nộp lúc ${fmtDateTime(d.sheet.submitted_at)}. Cần sửa thì đề nghị thư ký hội đồng trả lại phiếu.</div>` : ''}
        <table class="table rc-sheet"><thead><tr><th>Tiêu chí</th><th class="num">Tối đa</th><th class="num">Điểm chấm</th></tr></thead><tbody>
          ${d.criteria.map((x) => html`<tr><td>${x.name}${x.description ? html`<div class="small muted">${x.description}</div>` : ''}</td><td class="num">${num(x.max_score)}</td>
            <td class="num"><input type="number" step="0.25" min="0" max="${x.max_score}" data-crit="${x.id}" value="${items[x.id] ?? ''}" ${ro ? raw('disabled') : ''}></td></tr>`)}
          <tr><td><b>Tổng điểm</b></td><td class="num">${num(d.round.max_score)}</td><td class="num"><b data-total>0</b></td></tr></tbody></table>
        <div class="field mt"><label class="lbl">Nhận xét</label><textarea rows="3" data-comment ${ro ? raw('disabled') : ''}>${(d.sheet && d.sheet.comment) || ''}</textarea></div>`,
      footer: ro ? html`<button class="btn" data-close>Đóng</button>` : html`<button class="btn" data-close>Hủy</button><button class="btn" data-save="0">Lưu nháp</button><button class="btn primary" data-save="1">Nộp phiếu</button>`,
      onClose: (v) => resolve(v === true),
    });
    const total = () => { let s = 0; $$('[data-crit]', md.el).forEach((i) => { const v = Number(i.value); const mx = Number(i.max); if (i.value !== '' && Number.isFinite(v)) s += Math.min(Math.max(v, 0), mx); }); $('[data-total]', md.el).textContent = num(s); };
    md.el.addEventListener('input', total); total();
    on(md.el, 'click', '[data-save]', async (e, t) => {
      const submit = t.dataset.save === '1';
      const vals = {}; $$('[data-crit]', md.el).forEach((i) => { if (i.value !== '') vals[i.dataset.crit] = Number(i.value); });
      if (submit && !(await confirmDialog('Nộp phiếu chấm? Sau khi nộp không tự sửa được.', { okText: 'Nộp phiếu' }))) return;
      try { await api.put(`/recruit/candidates/${cid}/rounds/${rid}/sheet`, { items: vals, comment: $('[data-comment]', md.el).value, submit }); toast(submit ? 'Đã nộp phiếu chấm' : 'Đã lưu nháp', 'success'); md.close(true); } catch (err) { toastError(err); }
    });
  });
}

// ---- Thẻ Kết quả
async function tabResult(body, ctx, m, c, reload) {
  const a = c.access;
  const r = await api.get(`/recruit/campaigns/${c.id}/result`);
  const fr = r.final_round;
  const canFinalize = a.manageCandidates && ['open', 'in_progress', 'finalized'].includes(c.status);
  const hasResult = r.positions.some((p) => p.candidates.some((x) => x.result));
  body.innerHTML = String(html`<div class="filters">
      <span class="small muted">Vòng tính kết quả: <b>${fr ? fr.name : 'chưa có'}</b>${fr && fr.scoring !== 'pass_fail' ? `, đạt từ ${num(fr.pass_score)} điểm` : ''}; ${r.use_priority ? 'có cộng điểm ưu tiên cao nhất' : 'không cộng điểm ưu tiên (hợp đồng lao động)'}.</span>
      <div class="ml-auto row wrap">${canFinalize ? html`<button class="btn sm ${c.status === 'finalized' ? '' : 'primary'}" data-act="finalize">${icon('award', 'sm')} ${c.status === 'finalized' ? 'Xác định lại kết quả' : 'Xác định người trúng tuyển'}</button>` : ''}
        ${a.manageCandidates && c.status === 'finalized' ? html`<button class="btn sm primary" data-act="announce">${icon('send', 'sm')} Thông báo kết quả</button>` : ''}
        <a class="btn sm" href="#/recruit/campaigns/${c.id}/print">${icon('printer', 'sm')} In biên bản</a></div></div>
    ${!hasResult ? html`<div class="notice mb">Chưa xác định kết quả. Sau khi chốt các vòng và tổng hợp điểm vòng cuối, bấm “Xác định người trúng tuyển”.</div>` : ''}
    ${r.positions.map((p) => html`<section class="card mb"><div class="card-head">${icon('briefcase')}<h3>${p.position_name}</h3><span class="muted small">Chỉ tiêu ${p.quota}${p.department_name ? `, ${p.department_name}` : ''}</span></div>
      ${p.candidates.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th class="num">Hạng</th><th>Họ và tên</th><th>Năm sinh</th>${r.rounds.map((rd) => html`<th class="num">V${rd.seq}</th>`)}<th class="num">Ưu tiên</th><th class="num">Tổng điểm</th><th>Kết quả</th><th></th></tr></thead><tbody>
        ${p.candidates.map((x) => html`<tr class="${x.result === 'passed' ? 'rc-passed' : ''}"><td class="num">${x.rank_no || ''}</td><td><a href="#/recruit/candidates/${x.id}">${x.full_name}</a></td><td>${(x.birth_date || '').slice(0, 4)}</td>
          ${r.rounds.map((rd) => { const rr = x.round_results.find((y) => y.round_id === rd.id) || {}; return html`<td class="num">${rd.scoring === 'pass_fail' ? (rr.passed === 1 ? 'Đạt' : rr.passed === 0 ? 'Không đạt' : '') : num(rr.score)}</td>`; })}
          <td class="num">${x.priority_points ? num(x.priority_points) : ''}</td><td class="num"><b>${num(x.total_score)}</b></td>
          <td>${x.status === 'rejected' ? html`${badge('Bị loại', 'red')}<div class="small muted">${x.reject_reason || ''}</div>` : x.result ? html`${statusBadge(map(m.results, RESULT_COLOR), x.result)}${x.result_note ? html`<div class="small muted">${x.result_note}</div>` : ''}` : ''}</td>
          <td class="nowrap">${x.result === 'tie' && a.manageCandidates && c.status === 'finalized' ? html`<button class="btn xs" data-decide="${x.id}">Quyết định</button>` : ''}
            ${x.result === 'passed' && a.manageCandidates && ['announced', 'closed'].includes(c.status) ? (x.hired_user_id ? badge('Đã chuyển thành nhân sự', 'green') : html`<button class="btn xs primary" data-transfer="${x.id}">Chuyển thành nhân sự</button>`) : ''}</td></tr>`)}</tbody></table></div>`
    : empty('Chưa có ứng viên', 'user')}</section>`)}`);
  on(body, 'click', '[data-act=finalize]', async () => {
    if (!(await confirmDialog('Xác định người trúng tuyển theo điểm vòng tính kết quả, điểm ưu tiên và chỉ tiêu từng vị trí?', { okText: 'Xác định' }))) return;
    try { const res = await api.post(`/recruit/campaigns/${c.id}/finalize`); toast(res.summary.map((s) => `${s.position}: ${s.passed}/${s.quota}${s.ties ? `, ${s.ties} đồng điểm` : ''}`).join('; ') || 'Đã xác định', 'success', 7000); reload(); } catch (err) { toastError(err); }
  });
  on(body, 'click', '[data-act=announce]', async () => {
    const res = await formModal({
      title: 'Thông báo kết quả tuyển dụng', submitText: 'Thông báo',
      fields: [
        { name: 'result_decision_no', label: 'Số quyết định công nhận kết quả', value: c.result_decision_no || '' },
        { name: 'send_email', label: 'Gửi email', type: 'checkbox', checkLabel: m.mail_configured ? 'Gửi thư thông báo kết quả cho ứng viên có email (theo mẫu thư)' : 'Máy chủ thư chưa cấu hình, không gửi được email', disabled: !m.mail_configured, value: m.mail_configured },
      ],
      intro: html`<div class="small muted">Sau khi thông báo, kết quả không sửa được. Thời hạn lưu dữ liệu ứng viên không trúng tuyển (${m.cfg.retention_months} tháng) tính từ thời điểm này.</div>`,
      onSubmit: (v) => api.post(`/recruit/campaigns/${c.id}/announce`, v),
    });
    if (res) { toast(`Đã thông báo kết quả${res.mailed ? `, xếp ${res.mailed} thư vào hàng đợi` : ''}`, 'success'); reload(); }
  });
  on(body, 'click', '[data-decide]', async (e, t) => {
    const res = await formModal({ title: 'Quyết định kết quả ứng viên đồng điểm', fields: [{ name: 'result', label: 'Kết quả', type: 'radio', required: true, options: [{ value: 'passed', label: 'Trúng tuyển' }, { value: 'not_passed', label: 'Không trúng tuyển' }] }, { name: 'note', label: 'Căn cứ quyết định của người đứng đầu', type: 'textarea', rows: 2, required: true }], onSubmit: (v) => api.post(`/recruit/candidates/${t.dataset.decide}/decide`, v) });
    if (res) reload();
  });
  on(body, 'click', '[data-transfer]', async (e, t) => { if (await transferDialog(m, t.dataset.transfer)) reload(); });
}
async function transferDialog(m, cid) {
  const info = await api.get(`/recruit/candidates/${cid}/transfer`);
  const fields = [
    info.existing.length ? { name: 'existing_user_id', label: 'Liên kết tài khoản đã có', type: 'select', numeric: true, options: info.existing.map((u) => ({ value: u.id, label: `${u.full_name} (${u.username})` })), placeholder: 'Không, tạo tài khoản mới' } : null,
    { name: 'username', label: 'Tên đăng nhập mới', value: info.suggested_username, help: info.can_create_account ? 'Mật khẩu tạm do hệ thống cấp, người dùng phải đổi khi đăng nhập lần đầu' : 'Bạn chưa có quyền tạo tài khoản; đề nghị quản trị hệ thống hoặc chỉ liên kết tài khoản đã có' },
    { name: 'department_id', label: 'Phòng', type: 'department', value: info.department_id },
    { name: 'title', label: 'Chức vụ, vị trí', value: info.title },
    { name: 'joined_at', label: 'Ngày vào làm', type: 'date', required: true, value: todayStr() },
    { name: 'staff_type', label: 'Loại nhân sự', type: 'select', value: info.staff_type, options: [{ value: 'vien_chuc', label: 'Viên chức' }, { value: 'hdld', label: 'Hợp đồng lao động' }, { value: 'hd111', label: 'Hợp đồng theo NĐ 111/2022/NĐ-CP' }] },
    { name: 'create_profile', label: 'Hồ sơ nhân sự', type: 'checkbox', checkLabel: info.has_hrm ? 'Lập hồ sơ nhân sự (trình độ, chuyên ngành, vị trí việc làm, ngày tuyển dụng)' : 'Module Hồ sơ nhân sự chưa sẵn sàng', value: info.has_hrm, disabled: !info.has_hrm },
    { name: 'onboarding_template_id', label: 'Khởi tạo quy trình hội nhập', type: 'select', numeric: true, options: info.templates.map((x) => ({ value: x.id, label: x.name })), placeholder: info.templates.length ? 'Không khởi tạo' : 'Chưa có mẫu quy trình hội nhập', value: (info.templates[0] || {}).id },
  ].filter(Boolean);
  const res = await formModal({
    title: 'Chuyển người trúng tuyển thành nhân sự', size: 'lg', fields,
    onChange: (v, f) => f.show('username', !v.existing_user_id),
    onSubmit: (v) => api.post(`/recruit/candidates/${cid}/transfer`, { ...v, create_profile: !!v.create_profile, existing_user_id: v.existing_user_id || undefined, username: v.existing_user_id ? undefined : v.username }),
  });
  if (!res) return false;
  const md = modal({
    title: 'Đã chuyển thành nhân sự', size: 'sm',
    body: html`<div class="detail-grid"><div class="k">Tài khoản</div><div>${res.username || `Liên kết tài khoản #${res.user_id}`}</div>
      ${res.password ? html`<div class="k">Mật khẩu tạm</div><div><code>${res.password}</code> <button class="btn xs" data-copy>Sao chép</button><div class="small muted">Chỉ hiện một lần. Giao trực tiếp cho người lao động, không gửi qua kênh công khai.</div></div>` : ''}
      <div class="k">Hồ sơ nhân sự</div><div>${res.profile ? 'Đã lập' : 'Không lập'}</div>
      <div class="k">Hội nhập</div><div>${res.onboarding_id ? html`<a href="#/onboarding/${res.onboarding_id}">Đã khởi tạo quy trình</a>` : (res.onboarding_note || 'Không khởi tạo')}</div></div>`,
    footer: html`<a class="btn" href="#/hrm/${res.user_id}">Mở hồ sơ nhân sự</a><button class="btn primary" data-close>Đóng</button>`,
  });
  const cp = $('[data-copy]', md.el); if (cp) cp.addEventListener('click', () => copyText(res.password));
  return true;
}

// =====================================================================================================
// BIÊN BẢN KẾT QUẢ (IN)
// =====================================================================================================
function longDate(d) { const s = String(d || todayStr()).slice(0, 10); return `ngày ${s.slice(8, 10)} tháng ${s.slice(5, 7)} năm ${s.slice(0, 4)}`; }
async function printPage(el, ctx) {
  loadCss('/css/m-recruit.css');
  const r = await api.get(`/recruit/campaigns/${ctx.params.id}/result`);
  const c = r.campaign;
  ctx.setTitle(`Biên bản kết quả ${c.title}`);
  const meta0 = store.meta || {};
  const chair = r.council.find((x) => x.role === 'chair');
  const secretary = r.council.find((x) => x.role === 'secretary');
  const ROLE = { chair: 'Chủ tịch hội đồng', vice_chair: 'Phó Chủ tịch hội đồng', secretary: 'Ủy viên kiêm thư ký', member: 'Ủy viên' };
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/recruit/campaigns/${c.id}?tab=result">${c.title}</a>`, title: 'In biên bản kết quả tuyển dụng', sub: 'Xem trước bản in khổ A4: in, ký, đóng dấu và đính kèm lại vào đợt tuyển dụng',
    actions: html`<a class="btn" href="#/recruit/campaigns/${c.id}?tab=result">${icon('arrow-left', 'sm')} Quay lại</a><button class="btn primary" data-act="print">${icon('printer', 'sm')} In</button>`,
  })}</div>
  <div class="print-sheet rc-print landscape">
    <div class="rc-org"><div>${String(meta0.parentOrg || '').toUpperCase()}<br><b>HỘI ĐỒNG TUYỂN DỤNG</b><div class="rc-rule"></div></div>
      <div><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><b>Độc lập - Tự do - Hạnh phúc</b><div class="rc-rule"></div></div></div>
    <div class="rc-place">Bình Quới, ${longDate(c.finalized_at)}</div>
    <h3>BIÊN BẢN<br>Tổng hợp kết quả tuyển dụng</h3>
    <p class="center">${c.title}${c.code ? ` (${c.code})` : ''}, hình thức: ${c.method_label.toLowerCase()}</p>
    <p>Hội đồng tuyển dụng ${meta0.orgName || ''} gồm:</p>
    ${r.council.map((x) => html`<div class="rc-person">- ${x.full_name}${x.title ? `, ${x.title}` : ''}: ${ROLE[x.role]}</div>`)}
    <p>Hội đồng đã tổ chức xét chọn theo các vòng: ${r.rounds.map((x) => x.name).join('; ')}. Người trúng tuyển là người có điểm vòng tính kết quả ${r.final_round && r.final_round.scoring !== 'pass_fail' ? `từ ${num(r.final_round.pass_score)} điểm trở lên` : 'đạt yêu cầu'}${r.use_priority ? ', cộng điểm ưu tiên (nếu có)' : ''}, lấy theo thứ tự từ cao xuống thấp trong phạm vi chỉ tiêu của từng vị trí. Kết quả như sau:</p>
    ${r.positions.map((p) => html`<p><b>Vị trí: ${p.position_name}</b>, chỉ tiêu ${p.quota}</p>
      <table><thead><tr><th>STT</th><th>Họ và tên</th><th>Ngày sinh</th><th>Giới tính</th>${r.rounds.map((rd) => html`<th>Vòng ${rd.seq}</th>`)}<th>Điểm ưu tiên</th><th>Tổng điểm</th><th>Xếp hạng</th><th>Kết quả</th></tr></thead><tbody>
      ${p.candidates.length ? p.candidates.map((x, i) => html`<tr><td class="center">${i + 1}</td><td>${x.full_name}</td><td class="center">${fmtDate(x.birth_date)}</td><td class="center">${x.gender || ''}</td>
        ${r.rounds.map((rd) => { const rr = x.round_results.find((y) => y.round_id === rd.id) || {}; return html`<td class="center">${rd.scoring === 'pass_fail' ? (rr.passed === 1 ? 'Đạt' : rr.passed === 0 ? 'Không đạt' : '') : num(rr.score)}</td>`; })}
        <td class="center">${x.priority_points ? num(x.priority_points) : ''}</td><td class="center">${num(x.total_score)}</td><td class="center">${x.rank_no || ''}</td>
        <td>${x.status === 'rejected' ? `Bị loại${x.reject_reason ? ` (${x.reject_reason})` : ''}` : (m0Result(x.result))}</td></tr>`) : html`<tr><td colspan="${8 + r.rounds.length}" class="center">Không có ứng viên</td></tr>`}</tbody></table>`)}
    <p>Biên bản được lập thành 02 bản, 01 bản lưu hồ sơ tuyển dụng, 01 bản trình người đứng đầu đơn vị công nhận kết quả.</p>
    <div class="sign-row"><div><b>THƯ KÝ HỘI ĐỒNG</b><br><i>(Ký, ghi rõ họ tên)</i><div class="rc-sign"></div><b>${secretary ? secretary.full_name : ''}</b></div>
      <div><b>CHỦ TỊCH HỘI ĐỒNG</b><br><i>(Ký, ghi rõ họ tên)</i><div class="rc-sign"></div><b>${chair ? chair.full_name : ''}</b></div></div>
  </div>`);
  on(el, 'click', '[data-act=print]', () => window.print());
}
const m0Result = (k) => ({ passed: 'Trúng tuyển', not_passed: 'Không trúng tuyển', tie: 'Đồng điểm, chờ quyết định' }[k] || '');

// =====================================================================================================
// HỒ SƠ ỨNG VIÊN
// =====================================================================================================
async function candidatePage(el, ctx) {
  const { m, counts } = await start(ctx, 'Hồ sơ ứng viên');
  const x = await api.get(`/recruit/candidates/${ctx.params.id}`);
  ctx.setTitle(x.full_name);
  const a = x.access;
  const reload = () => ctx.setQuery({}, { replace: true });
  const stageOpen = ['draft', 'open', 'in_progress'].includes(x.campaign.status);
  const scoreOpen = ['open', 'in_progress'].includes(x.campaign.status);
  const cur = x.rounds.find((r) => r.seq === x.round_seq);
  el.innerHTML = String(html`${shell(m, 'campaigns', counts)}
    <div class="row wrap mb"><a class="btn sm ghost" href="#/recruit/campaigns/${x.campaign.id}?tab=candidates">${icon('arrow-left', 'sm')} ${x.campaign.title}</a>
      <h2 style="margin:0">${x.full_name}</h2>
      ${x.status === 'rejected' ? badge('Bị loại', 'red') : x.result ? statusBadge(map(m.results, RESULT_COLOR), x.result) : badge(cur ? cur.name : 'Đang xét', 'blue')}
      ${x.anonymized_at ? badge('Đã ẩn danh', 'gray') : ''}
      <div class="ml-auto row wrap">
        ${a.manageCandidates && stageOpen && !x.anonymized_at ? html`<button class="btn sm" data-act="edit">${icon('edit', 'sm')} Sửa</button>` : ''}
        ${a.manageCandidates && stageOpen && x.status === 'active' ? html`<button class="btn sm" data-act="reject">Loại hồ sơ</button>` : ''}
        ${a.manageCandidates && stageOpen && x.status === 'rejected' ? html`<button class="btn sm" data-act="restore">${icon('undo', 'sm')} Khôi phục</button>` : ''}
        ${a.manageCandidates && stageOpen && x.campaign.status !== 'finalized' ? html`<button class="btn sm ghost" data-act="del" title="Xóa hồ sơ nhập nhầm">${icon('trash', 'sm')}</button>` : ''}
      </div></div>
    ${x.duplicates.length ? html`<div class="notice mb">${icon('alert', 'sm')} Có thể trùng hồ sơ: ${x.duplicates.map((d) => html`<a href="#/recruit/candidates/${d.id}">${d.full_name}</a> (${d.same_campaign ? 'cùng đợt' : d.campaign_title}, ${d.reasons.join(', ')}); `)}</div>` : ''}
    <div class="grid side"><div class="stack">
      <div class="card card-body"><div class="detail-grid">
        <div class="k">Vị trí dự tuyển</div><div>${x.position_name || ''}</div>
        <div class="k">Ngày sinh</div><div>${fmtDate(x.birth_date)}</div><div class="k">Giới tính</div><div>${x.gender || ''}</div>
        ${a.manageCandidates ? html`<div class="k">Điện thoại</div><div>${x.phone || ''}</div><div class="k">Email</div><div>${x.email || ''}</div><div class="k">Địa chỉ</div><div>${x.address || ''}</div>` : ''}
        <div class="k">Trình độ</div><div>${x.education_level || ''}</div><div class="k">Chuyên ngành</div><div>${x.major || ''}</div><div class="k">Cơ sở đào tạo</div><div>${x.school || ''}</div>
        <div class="k">Đối tượng ưu tiên</div><div>${x.priority_code ? `${x.priority_code}: ${x.priority_label || ''}` : 'Không'}</div>
        ${a.manageCandidates ? html`<div class="k">Đồng ý xử lý dữ liệu</div><div>${x.consent ? `Đã đồng ý${x.consent_at ? `, ${fmtDateTime(x.consent_at)}` : ''}` : html`<span class="text-warning">Chưa ghi nhận</span>`}</div>` : ''}
        ${x.note && a.manageCandidates ? html`<div class="k">Ghi chú</div><div class="pre">${x.note}</div>` : ''}
        ${x.status === 'rejected' ? html`<div class="k">Lý do loại</div><div class="text-danger">${x.reject_reason || ''}${x.reject_note ? `: ${x.reject_note}` : ''} (${fmtDateTime(x.rejected_at)})</div>` : ''}
        ${x.total_score !== null && x.total_score !== undefined ? html`<div class="k">Tổng điểm</div><div><b>${num(x.total_score)}</b> (vòng cuối ${num(x.final_score)}${x.priority_points ? `, ưu tiên ${num(x.priority_points)}` : ''})${x.rank_no ? `, xếp hạng ${x.rank_no}` : ''}</div>` : ''}
        ${x.hired_user ? html`<div class="k">Nhân sự</div><div><a href="#/hrm/${x.hired_user.id}">${x.hired_user.full_name} (${x.hired_user.username})</a></div>` : ''}
      </div></div>
      <section class="card"><div class="card-head">${icon('layers')}<h3>Các vòng</h3></div><div class="card-body">
        ${x.rounds.map((r) => html`<div class="rc-round"><div class="row wrap"><b>${r.name}</b>
          ${r.result ? (r.scoring === 'pass_fail' ? (r.result.passed ? badge('Đạt', 'green') : badge('Không đạt', 'red')) : html`<span>${num(r.result.score)} điểm</span>${r.result.passed === 1 ? badge('Đạt', 'green') : r.result.passed === 0 ? badge('Không đạt', 'red') : ''}`) : html`<span class="muted small">${x.round_seq >= r.seq ? 'Chưa có kết quả' : 'Chưa đến vòng'}</span>`}
          <span class="ml-auto nowrap">${r.scoring === 'sheet' && a.score && scoreOpen && x.status === 'active' && x.round_seq >= r.seq ? html`<button class="btn xs primary" data-sheet="${r.id}">Phiếu chấm của tôi</button>` : ''}
            ${r.scoring !== 'sheet' && a.secretary && scoreOpen && x.status === 'active' && x.round_seq >= r.seq ? html`<button class="btn xs" data-result="${r.id}">Nhập kết quả</button>` : ''}
            ${a.manageCandidates && stageOpen && x.status === 'active' && x.round_seq !== r.seq ? html`<button class="btn xs ghost" data-move="${r.seq}">Chuyển về vòng này</button>` : ''}</span></div>
          ${x.sheets.filter((s) => s.round_id === r.id).length ? html`<table class="table mt"><thead><tr><th>Người chấm</th>${r.criteria.map((cr) => html`<th class="num" title="${cr.name}">${cr.name.length > 22 ? `${cr.name.slice(0, 20)}…` : cr.name}</th>`)}<th class="num">Tổng</th><th>Trạng thái</th></tr></thead><tbody>
            ${x.sheets.filter((s) => s.round_id === r.id).map((s) => html`<tr><td>${s.grader_name}${s.comment ? html`<div class="small muted">${s.comment}</div>` : ''}</td>${r.criteria.map((cr) => html`<td class="num">${num(s.items[cr.id])}</td>`)}<td class="num"><b>${num(s.total)}</b></td><td>${s.status === 'submitted' ? badge('Đã nộp', 'green') : badge('Nháp', 'gray')}</td></tr>`)}</tbody></table>` : ''}</div>`)}
      </div></section>
      <div class="card card-body" data-files></div>
    </div><div class="stack">
      <section class="card"><div class="card-head">${icon('clock')}<h3>Lịch sử hồ sơ</h3></div><div class="card-body">${historyTimeline(x.history)}</div></section>
    </div></div>`);
  mountAttachments($('[data-files]', el), { entity: 'rc_candidate', entityId: x.id, canUpload: a.manageCandidates && !x.anonymized_at, title: 'Tệp hồ sơ dự tuyển' });
  on(el, 'click', '[data-act=edit]', async () => { const pos = (await api.get(`/recruit/campaigns/${x.campaign.id}`)).positions; if (await candidateForm(m, x.campaign, pos, x)) reload(); });
  on(el, 'click', '[data-act=reject]', async () => { if (await rejectDialog(m, x)) reload(); });
  on(el, 'click', '[data-act=restore]', async () => { try { await api.post(`/recruit/candidates/${x.id}/restore`, {}); reload(); } catch (err) { toastError(err); } });
  on(el, 'click', '[data-act=del]', async () => {
    if (!(await confirmDialog('Xóa hồ sơ này (chỉ dùng khi nhập nhầm)? Muốn loại ứng viên thì dùng “Loại hồ sơ”.', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/recruit/candidates/${x.id}`); ctx.navigate(`/recruit/campaigns/${x.campaign.id}?tab=candidates`); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-move]', async (e, t) => { try { await api.post(`/recruit/candidates/${x.id}/move`, { round_seq: Number(t.dataset.move) }); reload(); } catch (err) { toastError(err); } });
  on(el, 'click', '[data-sheet]', async (e, t) => { if (await scoreSheet(x.id, t.dataset.sheet)) reload(); });
  on(el, 'click', '[data-result]', async (e, t) => { if (await resultForm(x.campaign, x.rounds.find((r) => r.id === Number(t.dataset.result)), x.id)) reload(); });
  // Mở thẳng phiếu chấm khi đến từ "Phiếu chấm cần chấm"
  const qr = Number(ctx.query.round);
  if (qr && a.score && scoreOpen && x.status === 'active' && x.rounds.some((r) => r.id === qr && r.scoring === 'sheet' && x.round_seq >= r.seq)) {
    setTimeout(async () => { if (ctx.isCurrent && !ctx.isCurrent()) return; if (await scoreSheet(x.id, qr)) ctx.setQuery({ round: '' }, { replace: true }); }, 50);
  }
}

// =====================================================================================================
// PHIẾU CHẤM CỦA TÔI
// =====================================================================================================
async function scoringPage(el, ctx) {
  const { m, counts } = await start(ctx, 'Phiếu chấm của tôi');
  const d = await api.get('/recruit/scoring/mine');
  el.innerHTML = String(html`${shell(m, 'scoring', counts)}
    <section class="card mb"><div class="card-head">${icon('alert')}<h3>Cần chấm theo lịch được phân công</h3></div>
      ${d.pending.length ? html`<table class="table"><thead><tr><th>Ứng viên</th><th>Vòng</th><th>Đợt</th><th>Lịch</th><th></th></tr></thead><tbody>
        ${d.pending.map((x) => html`<tr><td><b>${x.full_name}</b></td><td>${x.round_name}</td><td>${x.campaign_title}</td><td>${fmtDateTime(x.start_at)}</td><td><button class="btn xs primary" data-sheet="${x.candidate_id}:${x.round_id}">Chấm điểm</button></td></tr>`)}</tbody></table>`
    : empty('Không có phiếu cần chấm', 'check-square')}</section>
    <section class="card"><div class="card-head">${icon('list')}<h3>Phiếu đã chấm</h3></div>
      ${d.sheets.length ? html`<table class="table"><thead><tr><th>Ứng viên</th><th>Vòng</th><th>Đợt</th><th class="num">Tổng điểm</th><th>Trạng thái</th><th>Cập nhật</th></tr></thead><tbody>
        ${d.sheets.map((s) => html`<tr class="clickable" data-href="/recruit/candidates/${s.candidate_id}"><td>${s.full_name}</td><td>${s.round_name}</td><td>${s.campaign_title}</td><td class="num">${num(s.total)}</td>
          <td>${s.status === 'submitted' ? badge('Đã nộp', 'green') : badge('Nháp', 'gray')}</td><td class="small">${fmtDateTime(s.updated_at)}</td></tr>`)}</tbody></table>`
    : empty('Chưa có phiếu chấm', 'list')}</section>`);
  on(el, 'click', '[data-sheet]', async (e, t) => { const [cid, rid] = t.dataset.sheet.split(':'); if (await scoreSheet(cid, rid)) ctx.setQuery({}, { replace: true }); });
  on(el, 'click', 'tr[data-href]', (e, t) => ctx.navigate(t.dataset.href));
}

// =====================================================================================================
// BÁO CÁO
// =====================================================================================================
async function reportsPage(el, ctx) {
  const { m, counts } = await start(ctx, 'Báo cáo tuyển dụng');
  const year = ctx.query.year || '';
  const d = await api.get('/recruit/reports', { year });
  const t = d.totals;
  const maxRounds = d.rows.reduce((s, x) => Math.max(s, x.rounds.length), 0);
  el.innerHTML = String(html`${shell(m, 'reports', counts)}
    <div class="filters"><label class="small muted">Năm <input type="number" data-f="year" value="${year}" placeholder="Tất cả" style="min-width:110px"></label>
      <button class="btn sm ml-auto" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button></div>
    <div class="grid c4 mb">
      <div class="card stat"><div class="val">${t.campaigns}</div><div class="lbl">Đợt tuyển dụng</div></div>
      <div class="card stat"><div class="val">${t.total}</div><div class="lbl">Hồ sơ dự tuyển (chỉ tiêu ${t.quota})</div></div>
      <div class="card stat tone-green"><div class="val">${t.hired}</div><div class="lbl">Người trúng tuyển</div></div>
      <div class="card stat"><div class="val">${t.avg_days === null ? '' : t.avg_days}</div><div class="lbl">Thời gian tuyển trung bình (ngày)</div></div>
    </div>
    ${d.rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Đợt</th><th>Hình thức</th><th>Trạng thái</th><th class="num">Chỉ tiêu</th><th class="num">Hồ sơ</th>
      ${Array.from({ length: maxRounds }, (_, i) => html`<th class="num">Vòng ${i + 1}: dự / đạt</th>`)}<th class="num">Bị loại</th><th class="num">Trúng tuyển</th><th class="num">Tỷ lệ trúng tuyển</th><th class="num">Tỷ lệ chọi</th><th class="num">Số ngày</th></tr></thead><tbody>
      ${d.rows.map((x) => html`<tr><td><a href="#/recruit/campaigns/${x.id}">${x.title}</a><div class="small muted">${x.code || ''}</div></td><td>${x.method_label}</td><td>${statusBadge(map(m.campaign_status, CAMP_COLOR), x.status)}</td>
        <td class="num">${x.quota}</td><td class="num">${x.total}</td>${Array.from({ length: maxRounds }, (_, i) => html`<td class="num">${x.rounds[i] ? `${x.rounds[i].reached} / ${x.rounds[i].passed}` : ''}</td>`)}
        <td class="num">${x.rejected}</td><td class="num"><b>${x.hired}</b></td><td class="num">${x.hire_rate === null ? '' : `${num(x.hire_rate, 1)}%`}</td><td class="num">${x.competition === null ? '' : num(x.competition, 1)}</td><td class="num">${x.days === null ? '' : x.days}</td></tr>`)}</tbody></table></div>
      <div class="small muted mt">Số ngày tính từ ngày thông báo (hoặc ngày bắt đầu nhận hồ sơ) đến ngày thông báo kết quả (hoặc ngày xác định kết quả). Báo cáo chỉ gồm số liệu tổng hợp, không có dữ liệu cá nhân của ứng viên.</div>`
    : html`<div class="card">${empty('Chưa có số liệu', 'bar-chart')}</div>`}`);
  $('[data-f=year]', el).addEventListener('change', (e) => ctx.setQuery({ year: e.target.value }, { replace: true }));
  on(el, 'click', '[data-act=xlsx]', () => download(`/api/recruit/reports${qs({ year, format: 'xlsx' })}`));
}

// =====================================================================================================
// CẤU HÌNH
// =====================================================================================================
async function settingsPage(el, ctx) {
  const { m, counts } = await start(ctx, 'Cấu hình tuyển dụng');
  const [s, reasons, ret] = await Promise.all([api.get('/recruit/settings'), api.get('/recruit/reasons'), m.perms.manage ? api.get('/recruit/retention') : Promise.resolve(null)]);
  const c = s.cfg;
  el.innerHTML = String(html`${shell(m, 'settings', counts)}
    <div class="grid c2">
      <section class="card"><div class="card-head">${icon('settings')}<h3>Ngưỡng và thời hạn</h3><div class="actions"><button class="btn sm" data-act="cfg">${icon('edit', 'sm')} Sửa</button></div></div><div class="card-body"><div class="detail-grid">
        <div class="k">Điểm tối thiểu vòng cuối</div><div>${num(c.pass_score)} / 100</div>
        <div class="k">Vòng 1 trắc nghiệm đạt từ</div><div>${num(c.round1_pass_percent)}% số câu mỗi phần</div>
        <div class="k">Cộng ưu tiên cho hợp đồng lao động</div><div>${c.priority_for_hdld ? 'Có' : 'Không'}</div>
        <div class="k">Nhận phiếu đăng ký tối thiểu</div><div>${c.apply_min_days} ngày</div>
        <div class="k">Hoàn thiện hồ sơ trúng tuyển</div><div>${c.complete_days} ngày</div>
        <div class="k">Lưu dữ liệu ứng viên không trúng tuyển</div><div>${c.retention_months} tháng kể từ ngày thông báo kết quả, sau đó ẩn danh tự động</div>
        <div class="k">Điện thoại liên hệ</div><div>${c.contact_phone}</div></div>
        <div class="small muted mt pre">${c.notes || ''}</div><div class="small muted mt">${s.legal_basis}</div></div></section>
      <section class="card"><div class="card-head">${icon('award')}<h3>Đối tượng ưu tiên (cộng vào điểm vòng cuối)</h3><div class="actions"><button class="btn sm" data-act="prio">${icon('edit', 'sm')} Sửa</button></div></div>
        <table class="table"><thead><tr><th>Mã</th><th>Đối tượng</th><th class="num">Điểm cộng</th></tr></thead><tbody>${s.priorities.map((p) => html`<tr><td>${p.code}</td><td class="small">${p.label}</td><td class="num">${num(p.points)}</td></tr>`)}</tbody></table>
        <div class="small muted card-body">Thuộc nhiều diện ưu tiên thì chỉ cộng điểm ưu tiên cao nhất.</div></section>
      <section class="card"><div class="card-head">${icon('mail')}<h3>Mẫu thư gửi ứng viên</h3><div class="actions"><button class="btn sm" data-act="tpl">${icon('edit', 'sm')} Sửa</button></div></div><div class="card-body">
        ${[['invite', 'Thư mời dự kiểm tra, phỏng vấn'], ['result_pass', 'Thông báo trúng tuyển'], ['result_fail', 'Thông báo không trúng tuyển']].map(([k, l]) => html`<div class="mb"><b>${l}</b><div class="small">${s.templates[k].subject}</div></div>`)}
        <div class="small muted">Biến dùng trong mẫu: ${Object.entries(s.vars).map(([k, v]) => `{{${k}}} ${v.toLowerCase()}`).join('; ')}. ${m.mail_configured ? 'Máy chủ thư đã cấu hình.' : 'Máy chủ thư chưa cấu hình: thư chỉ gửi được khi quản trị hệ thống cấu hình SMTP.'}</div></div></section>
      <section class="card"><div class="card-head">${icon('list')}<h3>Danh mục lý do loại hồ sơ</h3><div class="actions"><button class="btn sm" data-act="add-reason">${icon('plus', 'sm')} Thêm</button></div></div>
        <table class="table"><tbody>${reasons.map((r) => html`<tr><td>${r.name}${r.active ? '' : html` ${badge('Ngừng dùng', 'gray')}`}</td><td class="nowrap"><button class="btn xs ghost" data-erea="${r.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-drea="${r.id}" title="Xóa">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></section>
      ${ret ? html`<section class="card"><div class="card-head">${icon('shield')}<h3>Thời hạn lưu dữ liệu ứng viên</h3></div><div class="card-body">
        <div class="detail-grid"><div class="k">Thời hạn lưu</div><div>${ret.months} tháng</div><div class="k">Hồ sơ đến hạn ẩn danh</div><div>${ret.due}</div><div class="k">Đã ẩn danh</div><div>${ret.anonymized}</div></div>
        <div class="small muted mt">Tác vụ hằng ngày (02:40) tự ẩn danh hồ sơ ứng viên không trúng tuyển quá thời hạn lưu: xóa họ tên, ngày sinh (giữ năm), liên hệ, tệp hồ sơ, nhận xét; giữ số liệu thống kê.</div>
        <button class="btn sm danger mt" data-act="anon" ${ret.due ? '' : raw('disabled')}>Ẩn danh ngay ${ret.due} hồ sơ đến hạn</button></div></section>` : ''}
    </div>`);
  const save = (b) => api.put('/recruit/settings', b).then(async () => { await meta(true); toast('Đã lưu cấu hình', 'success'); ctx.setQuery({}, { replace: true }); });
  on(el, 'click', '[data-act=cfg]', () => formModal({
    title: 'Ngưỡng và thời hạn', values: { ...c, priority_for_hdld: !!c.priority_for_hdld }, size: 'lg',
    fields: [
      { name: 'pass_score', label: 'Điểm tối thiểu vòng cuối (thang 100)', type: 'number', min: 0, max: 100, step: 'any', required: true },
      { name: 'round1_pass_percent', label: 'Tỷ lệ đạt vòng 1 trắc nghiệm (%)', type: 'number', min: 0, max: 100, step: 'any', required: true },
      { name: 'apply_min_days', label: 'Thời hạn nhận phiếu đăng ký tối thiểu (ngày)', type: 'number', min: 0, required: true },
      { name: 'complete_days', label: 'Thời hạn hoàn thiện hồ sơ trúng tuyển (ngày)', type: 'number', min: 1, required: true },
      { name: 'retention_months', label: 'Thời hạn lưu dữ liệu ứng viên không trúng tuyển (tháng)', type: 'number', min: 1, max: 120, required: true },
      { name: 'contact_phone', label: 'Điện thoại liên hệ trong thư', required: true },
      { name: 'priority_for_hdld', label: 'Hợp đồng lao động', type: 'checkbox', checkLabel: 'Cộng điểm ưu tiên cho đợt ký hợp đồng lao động' },
      { name: 'notes', label: 'Ghi chú căn cứ', type: 'textarea', rows: 3 },
    ],
    onSubmit: (v) => save({ cfg: v }),
  }));
  on(el, 'click', '[data-act=prio]', () => {
    const text = s.priorities.map((p) => `${p.code} | ${p.points} | ${p.label}`).join('\n');
    return formModal({
      title: 'Đối tượng ưu tiên', size: 'lg', fields: [{ name: 'list', label: 'Mỗi dòng: Mã | Điểm cộng | Đối tượng', type: 'textarea', rows: 12, required: true, value: text, help: 'Ví dụ: UT1 | 7.5 | Anh hùng Lực lượng vũ trang nhân dân…' }],
      onSubmit: (v) => {
        const list = v.list.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [code, points, ...rest] = l.split('|').map((y) => y.trim()); return { code, points: Number(String(points).replace(',', '.')), label: rest.join(' | ') }; });
        return save({ priorities: list });
      },
    });
  });
  on(el, 'click', '[data-act=tpl]', () => formModal({
    title: 'Mẫu thư gửi ứng viên', size: 'lg',
    values: Object.fromEntries(Object.entries(s.templates).flatMap(([k, v]) => [[`${k}_subject`, v.subject], [`${k}_body`, v.body]])),
    fields: [['invite', 'Thư mời'], ['result_pass', 'Trúng tuyển'], ['result_fail', 'Không trúng tuyển']].flatMap(([k, l]) => [
      { type: 'section', label: l }, { name: `${k}_subject`, label: 'Tiêu đề', required: true, full: true }, { name: `${k}_body`, label: 'Nội dung', type: 'textarea', rows: 7, required: true },
    ]),
    intro: html`<div class="small muted">Biến: ${Object.keys(s.vars).map((k) => `{{${k}}}`).join(', ')}</div>`,
    onSubmit: (v) => save({ templates: Object.fromEntries(['invite', 'result_pass', 'result_fail'].map((k) => [k, { subject: v[`${k}_subject`], body: v[`${k}_body`] }])) }),
  }));
  const reasonForm = (r) => formModal({ title: r ? 'Sửa lý do loại' : 'Thêm lý do loại', values: r ? { ...r, active: !!r.active } : { active: true }, fields: [{ name: 'name', label: 'Lý do', required: true, full: true }, { name: 'active', label: 'Trạng thái', type: 'checkbox', checkLabel: 'Đang dùng' }], onSubmit: (v) => (r ? api.put(`/recruit/reasons/${r.id}`, v) : api.post('/recruit/reasons', v)) });
  on(el, 'click', '[data-act=add-reason]', async () => { if (await reasonForm()) { await meta(true); ctx.setQuery({}, { replace: true }); } });
  on(el, 'click', '[data-erea]', async (e, t) => { if (await reasonForm(reasons.find((r) => r.id === Number(t.dataset.erea)))) { await meta(true); ctx.setQuery({}, { replace: true }); } });
  on(el, 'click', '[data-drea]', async (e, t) => {
    if (!(await confirmDialog('Xóa lý do này khỏi danh mục?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/recruit/reasons/${t.dataset.drea}`); await meta(true); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=anon]', async () => {
    if (!(await confirmDialog(`Ẩn danh ${ret.due} hồ sơ ứng viên đã hết thời hạn lưu? Thông tin nhận dạng và tệp hồ sơ bị xóa vĩnh viễn, không khôi phục được.`, { danger: true, okText: 'Ẩn danh' }))) return;
    try { const r = await api.post('/recruit/retention/run'); toast(`Đã ẩn danh ${r.anonymized} hồ sơ`, 'success'); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); }
  });
}

export default {
  routes: [
    { path: '/recruit', render: homePage },
    { path: '/recruit/plans', render: plansPage },
    { path: '/recruit/plans/:id', render: planDetailPage },
    { path: '/recruit/requests', render: requestsPage },
    { path: '/recruit/campaigns', render: campaignsPage },
    { path: '/recruit/campaigns/:id', render: campaignPage },
    { path: '/recruit/campaigns/:id/print', render: printPage },
    { path: '/recruit/candidates/:id', render: candidatePage },
    { path: '/recruit/scoring', render: scoringPage },
    { path: '/recruit/reports', render: reportsPage },
    { path: '/recruit/settings', render: settingsPage },
  ],
};
