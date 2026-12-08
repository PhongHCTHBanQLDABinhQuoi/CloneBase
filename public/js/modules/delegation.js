// Giao diện module ỦY QUYỀN: tạo ủy quyền xử lý thay khi vắng mặt (đề xuất, nghỉ phép, quy trình), xem ủy quyền đã giao / được nhận,
// hủy trước hạn; quản lý ủy quyền (delegation.manage) xem toàn cơ quan và tạo hộ.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, $, $$, on, icon, badge, statusBadge, userCell, fmtDateTime, pageHead, tabs, empty, formModal, promptDialog, toast, toastError,
  download, qs, toInputDateTime, raw,
} from '../core/ui.js';

const STATE = { upcoming: ['Chưa đến hiệu lực', 'orange'], active: ['Đang hiệu lực', 'green'], expired: ['Đã hết hạn', 'gray'], cancelled: ['Đã hủy', 'gray'] };
const SCOPE_COLOR = { requests: 'violet', timeoff: 'orange', workflow: 'blue' };
// Nơi người nhận ủy quyền xử lý việc thay
const SCOPE_LINK = {
  requests: ['Đề xuất chờ duyệt', '#/requests?scope=todo'], timeoff: ['Đơn nghỉ chờ duyệt', '#/timeoff?scope=approve'], workflow: ['Phiếu quy trình chờ xử lý', '#/workflow?scope=mine'],
};

let metaCache = null;
async function getMeta() { if (!metaCache) metaCache = await api.get('/delegation/meta'); return metaCache; }

const scopeBadges = (d, meta) => html`${d.scopes.map((s) => html`${badge(meta.scopes[s] || s, SCOPE_COLOR[s] || 'gray')} `)}`;
const rangeText = (d) => `${fmtDateTime(d.start_at)} đến ${fmtDateTime(d.end_at)}`;

/** Hộp thoại tạo ủy quyền. Trả về kết quả máy chủ hoặc null. */
export async function openDelegationForm({ values = {} } = {}) {
  const meta = await getMeta();
  const now = new Date();
  const end = new Date(now); end.setDate(end.getDate() + 1); end.setHours(17, 30, 0, 0);
  const fields = [
    meta.canManage ? { name: 'principal_id', label: 'Người ủy quyền', type: 'user', required: true, full: true, help: 'Quản lý ủy quyền được tạo hộ cho người khác' } : null,
    { name: 'delegate_id', label: 'Người nhận ủy quyền', type: 'user', required: true, full: true, filter: (u) => u.status !== 'disabled' },
    { name: 'start_at', label: 'Từ', type: 'datetime', required: true },
    { name: 'end_at', label: 'Đến', type: 'datetime', required: true },
    {
      name: 'scopes', label: 'Phạm vi ủy quyền', type: 'checks', required: true,
      options: Object.entries(meta.scopes).map(([value, label]) => ({ value, label })),
    },
    { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2, placeholder: 'VD: Đi công tác Sở Xây dựng; liên hệ qua điện thoại khi cần' },
  ].filter(Boolean);
  return formModal({
    title: 'Tạo ủy quyền', size: 'lg', submitText: 'Ủy quyền', fields,
    values: { principal_id: store.me.id, start_at: toInputDateTime(now), end_at: toInputDateTime(end), scopes: Object.keys(meta.scopes), ...values },
    intro: html`<div class="small muted">Trong thời gian ủy quyền, người nhận được duyệt đề xuất, duyệt đơn nghỉ phép và xử lý phiếu quy trình thay bạn
      theo phạm vi đã chọn; bạn vẫn xử lý được bình thường. Mọi thao tác được ghi “người nhận (thay mặt bạn)” trong lịch sử.
      Ủy quyền không chuyển tiếp: người nhận không ủy quyền lại việc của bạn cho người khác.</div>`,
    onSubmit: async (v) => {
      const principal = v.principal_id || store.me.id;
      if (Number(v.delegate_id) === Number(principal)) throw new Error('Không thể ủy quyền cho chính mình');
      if (!v.start_at || !v.end_at || v.end_at <= v.start_at) throw new Error('Thời điểm kết thúc phải sau thời điểm bắt đầu');
      const r = await api.post('/delegation', {
        principal_id: principal, delegate_id: v.delegate_id, start_at: v.start_at, end_at: v.end_at, scopes: v.scopes || [], note: v.note || null,
      });
      toast(r.state === 'upcoming' ? 'Đã tạo ủy quyền, sẽ có hiệu lực từ thời điểm bắt đầu' : 'Đã ủy quyền, người nhận đã được thông báo', 'success');
      (r.warnings || []).forEach((w) => toast(w, 'warning', 7000));
      return r;
    },
  });
}

async function cancelDelegation(d) {
  const reason = await promptDialog({
    title: 'Hủy ủy quyền', label: `Lý do hủy (không bắt buộc): ${d.principal_name} ủy quyền cho ${d.delegate_name}`, multiline: true, okText: 'Hủy ủy quyền',
  });
  if (reason === null) return false;
  try { await api.post(`/delegation/${d.id}/cancel`, { reason }); toast('Đã hủy ủy quyền', 'success'); return true; } catch (e) { toastError(e); return false; }
}

function currentBox(cur, meta) {
  const act = (list) => list.filter((d) => d.state === 'active');
  const recv = act(cur.received); const given = act(cur.given);
  const soon = cur.given.filter((d) => d.state === 'upcoming').concat(cur.received.filter((d) => d.state === 'upcoming'));
  if (!recv.length && !given.length && !soon.length) return '';
  return html`<div class="stack mb">
    ${recv.map((d) => html`<div class="card card-body" style="border-left:4px solid var(--accent)">
      <div class="row wrap">${icon('user-check', 'sm')}<span>Bạn đang xử lý thay <b>${d.principal_name}</b> đến ${fmtDateTime(d.end_at)}</span>${scopeBadges(d, meta)}</div>
      ${d.note ? html`<div class="small muted" style="margin-top:4px">${d.note}</div>` : ''}
      <div class="row wrap" style="margin-top:6px">${d.scopes.filter((s) => SCOPE_LINK[s]).map((s) => html`<a class="btn sm" href="${SCOPE_LINK[s][1]}">${SCOPE_LINK[s][0]}</a>`)}</div></div>`)}
    ${given.map((d) => html`<div class="card card-body" style="border-left:4px solid var(--success)">
      <div class="row wrap">${icon('user-check', 'sm')}<span>Bạn đang ủy quyền cho <b>${d.delegate_name}</b> đến ${fmtDateTime(d.end_at)}</span>${scopeBadges(d, meta)}
        ${d.can_cancel ? html`<button class="btn sm ml-auto" data-cancel="${d.id}">${icon('x', 'sm')} Hủy trước hạn</button>` : ''}</div></div>`)}
    ${soon.map((d) => html`<div class="card card-body small" style="border-left:4px solid var(--warning)">
      ${icon('clock', 'sm')} Sắp có hiệu lực: <b>${d.principal_name}</b> ủy quyền cho <b>${d.delegate_name}</b>, ${rangeText(d)}</div>`)}
  </div>`;
}

async function listPage(el, ctx) {
  ctx.setTitle('Ủy quyền');
  const meta = await getMeta();
  const q = ctx.query;
  const scope = q.scope || 'mine';
  const filter = { scope, status: q.status, q: q.q };
  const [cur, rows] = await Promise.all([api.get('/delegation/current'), api.get('/delegation', filter)]);
  const scopes = [
    { key: 'mine', label: 'Tôi ủy quyền' }, { key: 'received', label: 'Tôi được ủy quyền' },
    meta.canManage ? { key: 'all', label: 'Toàn cơ quan' } : null,
  ].filter(Boolean);
  el.innerHTML = String(html`${pageHead({
    title: 'Ủy quyền', sub: 'Ủy quyền người khác duyệt đề xuất, duyệt đơn nghỉ phép, xử lý phiếu quy trình thay bạn khi vắng mặt',
    actions: html`<button class="btn" data-act="csv">${icon('download', 'sm')} CSV</button>
      <button class="btn primary" data-act="new">${icon('plus', 'sm')} Tạo ủy quyền</button>`,
  })}
  ${currentBox(cur, meta)}
  ${tabs(scopes.map((s) => ({ ...s, href: `#/delegation${qs({ scope: s.key })}` })), scope)}
  <div class="filters">
    <input type="search" placeholder="Tìm theo tên, ghi chú…" value="${q.q || ''}" data-f="q">
    <select data-f="status"><option value="">Mọi trạng thái</option><option value="open" ${q.status === 'open' ? raw('selected') : ''}>Đang và sắp hiệu lực</option>
      ${Object.entries(STATE).map(([k, [l]]) => html`<option value="${k}" ${q.status === k ? raw('selected') : ''}>${l}</option>`)}</select>
    <div class="ml-auto small muted">${rows.length} ủy quyền</div></div>
  ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Người ủy quyền</th><th>Người nhận ủy quyền</th><th>Thời gian</th><th>Phạm vi</th><th>Trạng thái</th><th></th></tr></thead>
    <tbody>${rows.map((d) => html`<tr>
      <td>${userCell(d.principal_id, d.principal_department_name || '')}</td>
      <td>${userCell(d.delegate_id, d.delegate_department_name || '')}</td>
      <td class="small nowrap">${fmtDateTime(d.start_at)}<div class="muted">đến ${fmtDateTime(d.end_at)}</div></td>
      <td>${scopeBadges(d, meta)}${d.note ? html`<div class="small muted pre" style="margin-top:3px">${d.note}</div>` : ''}
        ${d.created_by && d.created_by !== d.principal_id ? html`<div class="small muted">Tạo hộ bởi ${d.created_by_name}</div>` : ''}</td>
      <td>${statusBadge(STATE, d.state)}${d.state === 'cancelled' ? html`<div class="small muted">${d.cancelled_by_name || ''}, ${fmtDateTime(d.cancelled_at)}${d.cancel_reason ? html`<div class="pre">${d.cancel_reason}</div>` : ''}</div>` : ''}</td>
      <td class="nowrap">${d.can_cancel ? html`<button class="btn xs" data-cancel="${d.id}">${icon('x', 'sm')} Hủy</button>` : ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty(scope === 'received' ? 'Chưa có ai ủy quyền cho bạn' : 'Chưa có ủy quyền nào', 'user-check')}</div>`}
  <p class="small muted mt">Không ủy quyền cho chính mình; không ủy quyền vòng tròn (A cho B và B cho A trong cùng thời gian, cùng phạm vi).
    Người nhận không được duyệt thay đề xuất, đơn nghỉ do chính mình lập.</p>`);

  const reload = () => ctx.setQuery({}, { replace: true });
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-act=new]', async () => { if (await openDelegationForm()) reload(); });
  on(el, 'click', '[data-act=csv]', () => download(`/api/delegation${qs({ ...filter, format: 'csv' })}`));
  on(el, 'click', '[data-cancel]', async (e, b) => {
    const id = Number(b.dataset.cancel);
    const d = rows.find((x) => x.id === id) || [...cur.given, ...cur.received].find((x) => x.id === id);
    if (d && await cancelDelegation(d)) reload();
  });
  if (q.new === '1') {
    history.replaceState(null, '', `#/delegation${qs({ ...q, new: '' })}`);
    openDelegationForm().then((r) => { if (r) reload(); });
  }
  const box = $('[data-f=q]', el);
  if (box && q.q) box.focus();
}

export default {
  routes: [{ path: '/delegation', render: listPage }],
};
