// Giao diện module ĐẶT LỊCH TÀI NGUYÊN: lịch tuần theo tài nguyên (xe công, thiết bị, phòng họp), danh sách
// “Của tôi / Chờ tôi duyệt / Tất cả”, chi tiết lượt đặt (duyệt, từ chối, hủy, trả xe và nhật ký xe), quản lý tài nguyên,
// báo cáo sử dụng theo tháng (xuất CSV).
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, avatars, userCell, badge, statusBadge, fmtDate, fmtDateTime, fmtNum, pageHead, tabs, empty, modal,
  formModal, confirmDialog, promptDialog, toast, toastError, download, qs, todayStr, addDays, parseDate, WEEKDAYS, debounce, ymd, loadCss,
} from '../core/ui.js';
import { mountAttachments, mountComments, historyTimeline, simpleTable } from '../core/components.js';

const STATUS = {
  pending: ['Chờ duyệt', 'orange'], approved: ['Đã duyệt', 'blue'], rejected: ['Từ chối', 'red'],
  cancelled: ['Đã hủy', 'gray'], completed: ['Đã hoàn thành', 'green'], meeting: ['Cuộc họp', 'violet'],
};
const EVENT_COLOR = { pending: 'orange', approved: 'blue', completed: 'green', meeting: 'violet' };
const KIND_ICON = { vehicle: 'car', equipment: 'briefcase', room: 'calendar' };
const pad = (n) => String(n).padStart(2, '0');
const hm = (s) => String(s || '').slice(11, 16);
function range(a, b) {
  if (!a || !b) return '';
  if (a.slice(0, 10) === b.slice(0, 10)) return `${hm(a)}–${hm(b)} ${fmtDate(a)}`;
  return `${hm(a)} ${fmtDate(a)} đến ${hm(b)} ${fmtDate(b)}`;
}
const nowLocal = () => { const d = new Date(); return `${ymd(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`; };

let metaCache = null;
async function meta() {
  if (!metaCache) metaCache = await api.get('/booking/meta');
  return metaCache;
}
const kindLabel = (m, k) => (m.kinds.find((x) => x.value === k) || {}).label || k;

const ISO_WD = [[1, 'Thứ Hai'], [2, 'Thứ Ba'], [3, 'Thứ Tư'], [4, 'Thứ Năm'], [5, 'Thứ Sáu'], [6, 'Thứ Bảy'], [7, 'Chủ nhật']];
const rulesText = (r) => (r ? [r.max_per_month ? `tối đa ${r.max_per_month} lượt/tháng mỗi người` : '', r.max_hours ? `tối đa ${fmtNum(r.max_hours, 2)} giờ/lượt` : '', r.buffer_min ? `đệm ${r.buffer_min} phút giữa các lượt` : ''].filter(Boolean).join(', ') : '');
function shell(m, active, counts = {}) {
  loadCss('/css/m-booking.css');
  return html`${pageHead({
    title: 'Đặt lịch tài nguyên', sub: 'Đặt xe công, thiết bị, phòng họp dùng chung; người quản lý tài nguyên duyệt',
    actions: html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Đặt lịch</button>`,
  })}
  ${tabs([
    { key: 'week', label: 'Lịch tuần', href: '#/booking', icon: 'calendar' },
    { key: 'list', label: 'Danh sách', href: '#/booking/list', icon: 'list', count: counts.approve ? counts.approve : null },
    { key: 'resources', label: 'Tài nguyên', href: '#/booking/resources', icon: 'key' },
    m.perms.manage ? { key: 'report', label: 'Báo cáo sử dụng', href: '#/booking/report', icon: 'bar-chart' } : null,
  ].filter(Boolean), active)}`;
}
function bindNew(el, ctx, values = {}) {
  on(el, 'click', '[data-act=new]', async () => { const r = await openBookingForm({ values }); if (r && r.id) ctx.navigate(`/booking/${r.id}`); });
}

// =====================================================================================================
// BIỂU MẪU ĐẶT LỊCH
// =====================================================================================================
/** Hộp thoại đặt lịch / sửa lượt đặt. values: { resource_kind, resource_id, start_at, end_at, ... } */
export async function openBookingForm({ values = {}, booking = null } = {}) {
  const m = await meta();
  let resources = await api.get('/booking/resources');
  if (booking) {
    resources = resources.filter((r) => r.kind === booking.resource_kind);
    if (!resources.some((r) => r.id === booking.resource_id) && booking.resource) resources.unshift({ ...booking.resource, kind: booking.resource_kind, id: booking.resource_id });
  }
  if (!resources.length) { toast('Chưa có tài nguyên nào đang sử dụng', 'warning'); return null; }
  const key = (r) => `${r.kind}:${r.id}`;
  const opts = resources.map((r) => ({ value: key(r), label: `${kindLabel(m, r.kind)}: ${r.label}${r.kind === 'vehicle' && r.seats ? `, ${r.seats} chỗ` : ''}${r.kind === 'room' && r.seats ? `, ${r.seats} người` : ''}` }));
  const byKey = new Map(resources.map((r) => [key(r), r]));
  const v = booking
    ? { ...booking, resource: `${booking.resource_kind}:${booking.resource_id}`, participants: booking.participants || [] }
    : { resource: values.resource_kind && values.resource_id ? `${values.resource_kind}:${values.resource_id}` : '', interval: 1, working_days_only: true, skip_holidays: true, ...values };
  if (!v.start_at) { const d = new Date(); d.setHours(d.getHours() + 1, 0, 0, 0); v.start_at = `${ymd(d)} ${pad(d.getHours())}:00:00`; }
  if (!v.end_at) { const d = parseDate(v.start_at); d.setHours(d.getHours() + 2); v.end_at = `${ymd(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`; }
  const anyApprover = resources.some((r) => r.can_approve);
  const fields = [
    { name: 'resource', label: 'Tài nguyên', type: 'select', options: opts, required: true, full: true },
    { name: 'title', label: 'Mục đích sử dụng', required: true, full: true, placeholder: 'VD: Kiểm tra hiện trường dự án; Chụp ảnh khởi công' },
    { name: 'start_at', label: 'Bắt đầu', type: 'datetime', required: true },
    { name: 'end_at', label: 'Kết thúc', type: 'datetime', required: true },
    { name: 'avail', type: 'html', html: html`<div data-avail class="small muted">Chọn tài nguyên và thời gian để kiểm tra lịch trống</div>` },
    { name: 'destination', label: 'Điểm đến', placeholder: 'Địa điểm công tác' },
    { name: 'pickup', label: 'Điểm đón', placeholder: 'Mặc định: trụ sở Ban' },
    { name: 'passengers', label: 'Số người đi', type: 'number', min: 1, max: 100, help: 'Để trống: tính theo người đi cùng' },
    { name: 'participants', label: 'Người tham gia, đi cùng', type: 'users' },
    { name: 'participants_text', label: 'Khách, người ngoài cơ quan', full: true },
    { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    !booking && anyApprover ? { name: 'requester_id', label: 'Đăng ký thay cho', type: 'user', help: 'Chỉ người quản lý tài nguyên; để trống nếu tự đăng ký' } : null,
    ...(!booking ? [
      { type: 'section', label: 'Đặt thêm tài nguyên, đặt lặp lại' },
      { name: 'more', label: 'Đặt cùng lúc thêm tài nguyên', type: 'checks', options: opts },
      { name: 'repeat', label: 'Lặp lại', type: 'select', options: [{ value: 'daily', label: 'Hằng ngày' }, { value: 'weekly', label: 'Hằng tuần' }], placeholder: 'Không lặp lại' },
      { name: 'until', label: 'Đến ngày', type: 'date' },
      { name: 'interval', label: 'Chu kỳ (tuần)', type: 'number', min: 1, max: 8 },
      { name: 'weekdays', label: 'Vào các thứ', type: 'checks', options: ISO_WD.map(([value, label]) => ({ value, label })) },
      { name: 'working_days_only', label: 'Ngày làm việc', type: 'checkbox', checkLabel: 'Chỉ ngày làm việc (bỏ thứ Bảy, Chủ nhật, ngày lễ)' },
      { name: 'skip_holidays', label: 'Ngày lễ', type: 'checkbox', checkLabel: 'Bỏ qua ngày nghỉ lễ' },
      { name: 'skip_conflicts', label: 'Khi có lượt không đặt được', type: 'checkbox', checkLabel: 'Bỏ qua các lượt bị trùng hoặc vượt quy định, đặt các lượt còn lại' },
    ] : []),
  ].filter(Boolean);
  const batchOf = (vals) => {
    const keys = [vals.resource, ...(vals.more || [])].filter(Boolean);
    const list = [...new Set(keys)].map((k) => byKey.get(k)).filter(Boolean);
    const rep = vals.repeat ? { freq: vals.repeat, until: vals.until, interval: vals.interval || 1, weekdays: (vals.weekdays || []).map(Number), working_days_only: !!vals.working_days_only, skip_holidays: !!vals.skip_holidays } : null;
    return { list, rep, batch: !booking && (list.length > 1 || !!rep) };
  };
  let lastCheck = '';
  const check = debounce(async (vals, form) => {
    const box = $('[data-avail]', form.container);
    if (!box || !vals.resource || !vals.start_at || !vals.end_at) return;
    const [kind, rid] = vals.resource.split(':');
    const sig = `${vals.resource}|${vals.start_at}|${vals.end_at}`;
    const bt = batchOf(vals);
    if (bt.batch) {
      const sig2 = JSON.stringify([bt.list.map((x) => key(x)), bt.rep, vals.start_at, vals.end_at, vals.destination]);
      if (sig2 === lastCheck) return; lastCheck = sig2;
      if (bt.rep && !bt.rep.until) { box.innerHTML = String(html`<span class="muted">Chọn ngày kết thúc lặp lại</span>`); return; }
      try {
        const pv = await api.post('/booking/bookings/batch/preview', { resources: bt.list.map((x) => ({ kind: x.kind, id: x.id })), title: vals.title || 'Đặt lịch', start_at: vals.start_at, end_at: vals.end_at, repeat: bt.rep, destination: vals.destination || 'Chưa ghi', passengers: vals.passengers || null, participants: vals.participants || [], requester_id: vals.requester_id || null });
        box.innerHTML = String(html`<div class="${pv.problems ? 'text-warning' : 'text-success'}">${icon(pv.problems ? 'alert' : 'check', 'sm')} ${pv.ok} lượt đặt được${pv.problems ? `, ${pv.problems} lượt không đặt được` : ''}${pv.repeat_text ? ` (${pv.repeat_text})` : ''}</div>
          <div class="bx-occ">${pv.items.slice(0, 40).map((x) => html`<div class="${x.ok ? '' : 'text-danger'}">${x.resource_label}: ${range(x.start_at, x.end_at)}${x.ok ? (x.auto_approve ? ', xác nhận ngay' : ', chờ duyệt') : `, ${x.reason}`}</div>`)}${pv.items.length > 40 ? html`<div class="muted">và ${pv.items.length - 40} lượt khác</div>` : ''}</div>`);
      } catch (e) { box.textContent = e.message; }
      return;
    }
    if (sig === lastCheck) return;
    lastCheck = sig;
    if (vals.end_at <= vals.start_at) { box.innerHTML = String(html`<span class="text-danger">${icon('alert', 'sm')} Thời gian kết thúc phải sau thời gian bắt đầu</span>`); return; }
    try {
      const c = await api.get('/booking/conflicts', { kind, resource_id: rid, start_at: vals.start_at, end_at: vals.end_at, exclude: booking ? booking.id : '' });
      box.innerHTML = String(c.any
        ? html`<div class="text-danger">${icon('alert', 'sm')} Trùng lịch:</div>${c.items.map((x) => html`<div class="small">${range(x.start_at, x.end_at)}, ${x.title}${x.by ? `, ${x.by}` : ''} (${x.status})</div>`)}`
        : html`<span class="text-success">${icon('check', 'sm')} Khung giờ còn trống</span>`);
    } catch (e) { box.textContent = e.message; }
  }, 300);
  return formModal({
    title: booking ? 'Sửa lượt đặt' : 'Đặt lịch tài nguyên', size: 'lg', fields, values: v, submitText: booking ? 'Lưu' : 'Đặt lịch',
    onChange: (vals, form) => {
      const r = byKey.get(vals.resource);
      const bt = batchOf(vals);
      const isCar = bt.list.some((x) => x.kind === 'vehicle') || (r && r.kind === 'vehicle');
      ['destination', 'pickup', 'passengers'].forEach((f) => form.show(f, isCar));
      if (!booking) {
        form.show('until', !!vals.repeat); form.show('interval', vals.repeat === 'weekly'); form.show('weekdays', vals.repeat === 'weekly');
        form.show('working_days_only', vals.repeat === 'daily'); form.show('skip_holidays', vals.repeat === 'weekly'); form.show('skip_conflicts', bt.batch);
      }
      check(vals, form);
    },
    onSubmit: async (vals) => {
      const r = byKey.get(vals.resource);
      if (!r) throw new Error('Chọn tài nguyên');
      const body = {
        resource_kind: r.kind, resource_id: r.id, title: vals.title, start_at: vals.start_at, end_at: vals.end_at,
        participants: vals.participants || [], participants_text: vals.participants_text || null, note: vals.note || null,
      };
      if (r.kind === 'vehicle') Object.assign(body, { destination: vals.destination || null, pickup: vals.pickup || null, passengers: vals.passengers || null });
      if (vals.requester_id) body.requester_id = vals.requester_id;
      if (booking) { await api.put(`/booking/bookings/${booking.id}`, body); toast('Đã lưu lượt đặt', 'success'); return { id: booking.id }; }
      const bt = batchOf(vals);
      if (bt.batch) {
        if (bt.rep && !bt.rep.until) throw new Error('Chọn ngày kết thúc lặp lại');
        const res = await api.post('/booking/bookings/batch', { ...body, resources: bt.list.map((x) => ({ kind: x.kind, id: x.id })), repeat: bt.rep, skip_conflicts: !!vals.skip_conflicts,
          destination: vals.destination || null, pickup: vals.pickup || null, passengers: vals.passengers || null, requester_id: vals.requester_id || null });
        toast(`Đã đặt ${res.created} lượt${res.pending ? `, ${res.pending} lượt chờ duyệt` : ''}${res.skipped ? `, bỏ qua ${res.skipped} lượt` : ''}`, 'success', 6000);
        return { id: res.ids[0], group_id: res.group_id };
      }
      const res = await api.post('/booking/bookings', body);
      toast(res.status === 'approved' ? 'Đã đặt lịch, lịch được xác nhận ngay' : 'Đã gửi đăng ký, chờ người quản lý tài nguyên duyệt', 'success');
      return res;
    },
  });
}

// =====================================================================================================
// LỊCH TUẦN THEO TÀI NGUYÊN
// =====================================================================================================
async function weekPage(el, ctx) {
  ctx.setTitle('Đặt lịch tài nguyên');
  const m = await meta();
  const q = ctx.query;
  const kind = m.kinds.some((k) => k.value === q.kind) ? q.kind : 'vehicle';
  const [data, counts] = await Promise.all([api.get('/booking/calendar', { kind, date: q.date }), api.get('/booking/counts')]);
  const link = (patch) => `#/booking${qs({ ...q, ...patch })}`;
  const dayItems = (rid, day) => data.items.filter((x) => x.resource_id === rid && x.start_at.slice(0, 10) <= day && x.end_at.slice(0, 10) >= day
    && !(x.end_at.slice(0, 10) === day && x.end_at.slice(11, 16) === '00:00'));
  const ev = (x, day) => {
    const multi = x.start_at.slice(0, 10) !== x.end_at.slice(0, 10);
    const time = multi ? (x.start_at.slice(0, 10) === day ? `Từ ${hm(x.start_at)}` : x.end_at.slice(0, 10) === day ? `Đến ${hm(x.end_at)}` : 'Cả ngày') : `${hm(x.start_at)}–${hm(x.end_at)}`;
    return html`<div class="event ${EVENT_COLOR[x.status] || 'gray'}" ${x.link ? html`data-link="${x.link}"` : raw('style="cursor:default"')} title="${x.title}">
      <div class="bold">${time}${x.mine ? html` ${badge('Của tôi', 'cyan')}` : ''}</div><div class="ellipsis">${x.title}</div>
      ${x.requester_name ? html`<div class="small muted ellipsis">${x.requester_name}${x.destination ? `, ${x.destination}` : ''}</div>` : ''}</div>`;
  };
  el.innerHTML = String(html`${shell(m, 'week', counts)}
    <div class="filters">
      <div class="btn-group">${m.kinds.map((k) => html`<a class="btn sm ${k.value === kind ? 'active' : ''}" href="${link({ kind: k.value })}">${icon(KIND_ICON[k.value], 'sm')} ${k.label}</a>`)}</div>
      <div class="btn-group"><a class="btn sm" href="${link({ date: addDays(data.start, -7) })}">${icon('chevron-left', 'sm')} Tuần trước</a><a class="btn sm" href="${link({ date: '' })}">Tuần này</a><a class="btn sm" href="${link({ date: addDays(data.start, 7) })}">Tuần sau ${icon('chevron-right', 'sm')}</a></div>
      <b>Tuần từ ${fmtDate(data.start)} đến ${fmtDate(data.end)}</b>
      <div class="ml-auto row small muted">${Object.entries(EVENT_COLOR).filter(([k]) => k !== 'meeting' || kind === 'room').map(([k, c]) => html`<span class="event ${c}" style="cursor:default;padding:2px 8px">${STATUS[k][0]}</span>`)}</div>
    </div>
    ${data.resources.length ? html`<div class="table-wrap"><table class="table" style="table-layout:fixed;min-width:1100px">
      <thead><tr><th style="width:190px">${kindLabel(m, kind)}</th>${data.days.map((d) => {
        const dt = parseDate(d);
        return html`<th style="${d === data.today ? 'color:var(--brand)' : ''}">${WEEKDAYS[dt.getDay()]}<div class="small muted">${fmtDate(d).slice(0, 5)}</div></th>`;
      })}</tr></thead>
      <tbody>${data.resources.map((r) => html`<tr>
        <td><div class="bold">${r.name}</div><div class="small muted">${[r.plate_no, r.seats ? `${r.seats} ${kind === 'room' ? 'người' : 'chỗ'}` : '', r.category, r.location].filter(Boolean).join(', ')}</div></td>
        ${data.days.map((d) => {
          const items = dayItems(r.id, d);
          const past = d < data.today;
          return html`<td style="vertical-align:top;padding:6px;${d === data.today ? 'background:var(--brand-50)' : (past ? 'background:var(--surface-2)' : '')}">
            <div style="display:flex;flex-direction:column;gap:4px">${items.map((x) => ev(x, d))}
            ${!past ? html`<button class="btn xs ghost" data-newcell="${r.kind}:${r.id}:${d}" title="Đặt ${r.name} ngày ${fmtDate(d)}">${icon('plus', 'sm')}</button>` : ''}</div></td>`;
        })}</tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty(kind === 'room' ? 'Chưa có phòng họp. Thêm phòng tại Lịch họp, Phòng họp.' : 'Chưa có tài nguyên loại này', KIND_ICON[kind])}</div>`}
    ${kind === 'room' ? html`<div class="small muted mt">Lịch phòng gồm cả cuộc họp đã đặt phòng ở mục Lịch họp. Đặt phòng cho cuộc họp có thành phần mời họp: dùng Lịch họp.</div>` : ''}`);
  bindNew(el, ctx, { resource_kind: kind });
  on(el, 'click', '[data-link]', (e, t) => ctx.navigate(t.dataset.link));
  on(el, 'click', '[data-newcell]', async (e, t) => {
    const [k, rid, d] = t.dataset.newcell.split(':');
    const r = await openBookingForm({ values: { resource_kind: k, resource_id: Number(rid), start_at: `${d} 08:00:00`, end_at: `${d} 11:00:00` } });
    if (r && r.id) ctx.setQuery({}, { replace: true });
  });
  if (q.new === '1') { history.replaceState(null, '', link({ new: '' })); $('[data-act=new]', el).click(); }
}

// =====================================================================================================
// DANH SÁCH
// =====================================================================================================
async function listPage(el, ctx) {
  ctx.setTitle('Lượt đặt tài nguyên');
  const m = await meta();
  const q = ctx.query;
  const counts = await api.get('/booking/counts');
  const scope = ['mine', 'approve', 'all'].includes(q.scope) ? q.scope : (m.perms.approver && counts.approve ? 'approve' : 'mine');
  const rows = await api.get('/booking/bookings', { scope, status: q.status, kind: q.kind, q: q.q, from: q.from, to: q.to });
  const link = (patch) => `#/booking/list${qs({ ...q, ...patch })}`;
  const opt = (val, label, cur) => html`<option value="${val}" ${String(cur ?? '') === String(val) ? raw('selected') : ''}>${label}</option>`;
  el.innerHTML = String(html`${shell(m, 'list', counts)}
    ${tabs([
      { key: 'mine', label: 'Của tôi', href: link({ scope: 'mine' }), count: counts.mine },
      m.perms.approver ? { key: 'approve', label: 'Chờ tôi duyệt', href: link({ scope: 'approve', status: '' }), count: counts.approve } : null,
      { key: 'all', label: 'Tất cả', href: link({ scope: 'all' }) },
    ].filter(Boolean), scope)}
    <div class="filters">
      <input type="search" placeholder="Tìm mục đích, điểm đến, người đặt…" value="${q.q || ''}" data-f="q">
      <select data-f="kind">${opt('', 'Mọi loại tài nguyên', q.kind)}${m.kinds.map((k) => opt(k.value, k.label, q.kind))}</select>
      ${scope !== 'approve' ? html`<select data-f="status">${opt('', 'Mọi trạng thái', q.status)}${opt('open', 'Chờ duyệt, đã duyệt', q.status)}${Object.entries(STATUS).filter(([k]) => k !== 'meeting').map(([k, [l]]) => opt(k, l, q.status))}</select>` : ''}
      <label class="small muted">Từ ngày <input type="date" data-f="from" value="${q.from || ''}"></label>
      <label class="small muted">đến <input type="date" data-f="to" value="${q.to || ''}"></label>
      <span class="ml-auto small muted">${rows.length} lượt đặt</span>
    </div>
    ${simpleTable([
      { label: 'Thời gian', render: (b) => html`<div class="nowrap">${hm(b.start_at)}–${hm(b.end_at)}</div><div class="small muted nowrap">${WEEKDAYS[parseDate(b.start_at).getDay()]}, ${fmtDate(b.start_at)}${b.start_at.slice(0, 10) !== b.end_at.slice(0, 10) ? ` đến ${fmtDate(b.end_at)}` : ''}</div>` },
      { label: 'Tài nguyên', render: (b) => html`<div class="bold">${b.resource_label}</div><div class="small muted">${kindLabel(m, b.resource_kind)}</div>` },
      { label: 'Mục đích', render: (b) => html`<div>${b.title}</div>${b.destination ? html`<div class="small muted">${icon('map-pin', 'sm')} ${b.destination}</div>` : ''}` },
      { label: 'Người sử dụng', render: (b) => userCell(b.requester_id, b.department_name) },
      { label: 'Trạng thái', render: (b) => html`${statusBadge(STATUS, b.status)}${b.status === 'approved' && b.resource_kind !== 'room' && b.end_at < nowLocal() ? html` ${badge('Chưa trả', 'red')}` : ''}` },
      { label: '', cls: 'nowrap', render: (b) => (b.can_approve ? html`<button class="btn xs success" data-approve="${b.id}">${icon('check', 'sm')} Duyệt</button> <button class="btn xs" data-reject="${b.id}">Từ chối</button>` : '') },
    ], rows, { onRowAttr: (b) => `class="clickable" data-bid="${b.id}"`, emptyText: scope === 'approve' ? 'Không có lượt đặt chờ bạn duyệt' : 'Không có lượt đặt' })}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  bindNew(el, ctx);
  on(el, 'click', '[data-bid]', (e, t) => { if (!e.target.closest('button')) ctx.navigate(`/booking/${t.dataset.bid}`); });
  on(el, 'click', '[data-approve]', async (e, t) => {
    try { await api.post(`/booking/bookings/${t.dataset.approve}/approve`, {}); toast('Đã duyệt', 'success'); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-reject]', async (e, t) => {
    const note = await promptDialog({ title: 'Từ chối lượt đặt', label: 'Lý do từ chối', required: true, multiline: true, okText: 'Từ chối' });
    if (note === null) return;
    try { await api.post(`/booking/bookings/${t.dataset.reject}/reject`, { note }); toast('Đã từ chối', 'success'); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); }
  });
}

// =====================================================================================================
// CHI TIẾT LƯỢT ĐẶT
// =====================================================================================================
async function returnDialog(b, { edit = false } = {}) {
  const isCar = b.resource_kind === 'vehicle';
  const odo = b.resource && b.resource.odometer;
  const fields = [
    isCar ? { name: 'km_start', label: 'Số km đầu (đồng hồ khi nhận xe)', type: 'number', min: 0, required: true } : null,
    isCar ? { name: 'km_end', label: 'Số km cuối (khi trả xe)', type: 'number', min: 0, required: true, validate: (v, all) => (Number(v) < Number(all.km_start) ? 'Phải lớn hơn hoặc bằng số km đầu' : '') } : null,
    isCar ? { name: 'fuel_end_pct', label: 'Mức nhiên liệu khi trả (%)', type: 'number', min: 0, max: 100 } : null,
    isCar ? { name: 'fuel_liters', label: 'Số lít nhiên liệu đổ thêm', type: 'number', min: 0, step: 'any' } : null,
    isCar ? { name: 'fuel_cost', label: 'Chi phí nhiên liệu (đồng)', type: 'number', min: 0 } : null,
    { name: 'returned_at', label: 'Thời gian trả', type: 'datetime' },
    { name: 'note', label: isCar ? 'Ghi chú (tình trạng xe, chi phí phát sinh khác)' : 'Ghi chú (tình trạng thiết bị)', type: 'textarea', rows: 3 },
  ].filter(Boolean);
  const values = edit
    ? { km_start: b.km_start, km_end: b.km_end, returned_at: b.returned_at, note: b.return_note, fuel_end_pct: b.fuel_end_pct, fuel_liters: b.fuel_liters, fuel_cost: b.fuel_cost }
    : { km_start: b.km_start ?? odo ?? '', returned_at: nowLocal() };
  return formModal({
    title: edit ? 'Sửa nhật ký' : (isCar ? 'Trả xe, ghi nhật ký xe' : 'Xác nhận đã trả'), size: 'sm', fields, values, submitText: edit ? 'Lưu' : 'Xác nhận',
    intro: isCar && !edit && odo !== null && odo !== undefined ? html`<div class="small muted">Số km hiện tại của xe trên hệ thống: <b>${fmtNum(odo)}</b></div>` : '',
    onSubmit: async (v) => {
      await api[edit ? 'put' : 'post'](`/booking/bookings/${b.id}/${edit ? 'log' : 'return'}`, v);
      toast(edit ? 'Đã lưu nhật ký' : 'Đã ghi nhận trả', 'success');
    },
  });
}

async function detailPage(el, ctx) {
  const m = await meta();
  const b = await api.get(`/booking/bookings/${ctx.params.id}`);
  ctx.setTitle(b.title);
  const c = b.can;
  const res = b.resource || {};
  const isCar = b.resource_kind === 'vehicle';
  const reload = () => ctx.navigate(`/booking/${b.id}`);
  const notReturned = b.status === 'approved' && b.resource_kind !== 'room' && b.end_at < nowLocal();
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/booking">Đặt lịch tài nguyên</a> › <a href="#/booking/list">Danh sách</a>`,
    title: b.title, sub: html`${kindLabel(m, b.resource_kind)}: ${res.label || ''}, ${range(b.start_at, b.end_at)}`,
    actions: html`${c.approve ? html`<button class="btn success" data-act="approve">${icon('check', 'sm')} Duyệt</button><button class="btn warning" data-act="reject">Từ chối</button>` : ''}
      ${c.pickup ? html`<button class="btn primary" data-act="pickup">${icon('key', 'sm')} ${isCar ? 'Nhận xe' : b.resource_kind === 'room' ? 'Nhận phòng' : 'Nhận thiết bị'}</button>` : ''}
      ${c.return ? html`<button class="btn primary" data-act="return">${icon('check-square', 'sm')} ${isCar ? 'Trả xe, ghi nhật ký' : 'Xác nhận đã trả'}</button>` : ''}
      ${c.change_resource ? html`<button class="btn" data-act="change">${icon('refresh', 'sm')} Đổi tài nguyên</button>` : ''}
      ${b.group_id ? html`<button class="btn" data-act="group">${icon('layers', 'sm')} Cả nhóm (${b.group_count} lượt)</button>` : ''}
      ${c.edit ? html`<button class="btn" data-act="edit">${icon('edit', 'sm')} Sửa</button>` : ''}
      ${c.edit_log ? html`<button class="btn" data-act="editlog">${icon('edit', 'sm')} Sửa nhật ký</button>` : ''}
      ${c.cancel ? html`<button class="btn danger" data-act="cancel">${icon('x', 'sm')} Hủy lượt đặt</button>` : ''}`,
  })}
  ${b.conflicts ? html`<div class="card card-body mb" style="border-left:4px solid var(--danger)"><b class="text-danger">${icon('alert', 'sm')} Hiện có lịch trùng:</b> ${b.conflicts}</div>` : ''}
  ${notReturned && (c.return) ? html`<div class="card card-body mb" style="border-left:4px solid var(--warning)">${icon('alert', 'sm')} Đã qua thời gian sử dụng nhưng chưa ghi nhận trả${isCar ? ' và nhật ký xe' : ''}.</div>` : ''}
  <div class="grid side"><div class="stack">
    <div class="card card-body"><div class="row wrap mb">${statusBadge(STATUS, b.status)} ${badge(kindLabel(m, b.resource_kind), 'gray')}</div>
      <div class="detail-grid">
        <div class="k">Tài nguyên</div><div><b>${res.label || ''}</b>${res.seats ? html` <span class="small muted">(${res.seats} ${b.resource_kind === 'room' ? 'người' : 'chỗ'})</span>` : ''}${res.location ? html`<div class="small muted">${res.location}</div>` : ''}</div>
        ${isCar ? html`<div class="k">Lái xe</div><div>${res.driver_user_name || res.driver_name || html`<span class="muted">Chưa phân công</span>`}</div>` : ''}
        <div class="k">Thời gian</div><div>${range(b.start_at, b.end_at)}${b.repeat_text ? html`<div class="small muted">${icon('refresh', 'sm')} ${b.repeat_text}</div>` : ''}</div>
        ${rulesText(b.rules) ? html`<div class="k">Quy định tài nguyên</div><div class="small">${rulesText(b.rules)}</div>` : ''}
        ${b.picked_up_at ? html`<div class="k">Đã nhận</div><div>${b.picked_up_by_name || ''}, ${fmtDateTime(b.picked_up_at)}${isCar && b.km_start !== null ? html`<div class="small">Km khi nhận ${fmtNum(b.km_start)}${b.fuel_start_pct !== null ? `, nhiên liệu ${b.fuel_start_pct}%` : ''}</div>` : ''}${b.pickup_note ? html`<div class="small">${b.pickup_note}</div>` : ''}</div>` : ''}
        <div class="k">Mục đích</div><div>${b.title}</div>
        ${b.destination ? html`<div class="k">Điểm đến</div><div>${b.destination}</div>` : ''}
        ${b.pickup ? html`<div class="k">Điểm đón</div><div>${b.pickup}</div>` : ''}
        ${b.passengers ? html`<div class="k">Số người đi</div><div>${b.passengers}</div>` : ''}
        <div class="k">Người sử dụng</div><div>${userCell(b.requester_id, b.department_name)}</div>
        ${b.participants.length ? html`<div class="k">Người tham gia, đi cùng</div><div>${avatars(b.participants, 8)} <span class="small">${b.participants.map((id) => (store.user(id) || {}).full_name).filter(Boolean).join(', ')}</span></div>` : ''}
        ${b.participants_text ? html`<div class="k">Khách, người ngoài</div><div>${b.participants_text}</div>` : ''}
        ${b.note ? html`<div class="k">Ghi chú</div><div class="pre">${b.note}</div>` : ''}
        ${b.decided_at ? html`<div class="k">${b.status === 'rejected' ? 'Từ chối' : 'Duyệt'}</div><div>${b.decided_by_name || ''}, ${fmtDateTime(b.decided_at)}${b.decision_note ? html`<div class="small">${b.decision_note}</div>` : ''}</div>` : ''}
        ${b.status === 'cancelled' ? html`<div class="k">Hủy</div><div>${b.cancelled_by_name || ''}, ${fmtDateTime(b.cancelled_at)}<div class="small">${b.cancel_reason || ''}</div></div>` : ''}
        ${b.status === 'completed' ? html`<div class="k">${isCar ? 'Nhật ký xe' : 'Đã trả'}</div><div>${isCar ? html`Km ${fmtNum(b.km_start)} đến ${fmtNum(b.km_end)}, <b>${fmtNum(b.km_end - b.km_start)} km</b><br>` : ''}
          <span class="small muted">${b.returned_by_name || ''}, ${fmtDateTime(b.returned_at)}</span>${b.return_note ? html`<div class="small">${b.return_note}</div>` : ''}
          ${isCar && (b.fuel_end_pct !== null || b.fuel_liters || b.fuel_cost) ? html`<div class="small">Nhiên liệu: ${[b.fuel_start_pct !== null ? `khi nhận ${b.fuel_start_pct}%` : '', b.fuel_end_pct !== null ? `khi trả ${b.fuel_end_pct}%` : '', b.fuel_liters ? `đổ thêm ${fmtNum(b.fuel_liters, 1)} lít` : '', b.fuel_cost ? `chi phí ${fmtNum(b.fuel_cost)} đồng` : ''].filter(Boolean).join(', ')}</div>` : ''}</div>` : ''}
      </div></div>
    ${c.involved ? html`<div class="card card-body" data-comments></div>` : ''}
  </div><div class="stack">
    ${c.involved ? html`<div class="card card-body" data-files></div>` : ''}
    ${c.involved ? html`<div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử</h3></div><div class="card-body">${historyTimeline(b.history)}</div></div>` : ''}
  </div></div>`);
  if (c.involved) {
    mountComments($('[data-comments]', el), { entity: 'booking', entityId: b.id });
    mountAttachments($('[data-files]', el), { entity: 'booking', entityId: b.id });
  }
  const act = async (fn, msg) => { try { await fn(); if (msg) toast(msg, 'success'); reload(); } catch (e) { toastError(e); } };
  on(el, 'click', '[data-act=approve]', async () => {
    const note = await promptDialog({ title: 'Duyệt lượt đặt', label: 'Ý kiến (không bắt buộc)', multiline: true, okText: 'Duyệt' });
    if (note === null) return;
    act(() => api.post(`/booking/bookings/${b.id}/approve`, { note }), 'Đã duyệt');
  });
  on(el, 'click', '[data-act=reject]', async () => {
    const note = await promptDialog({ title: 'Từ chối lượt đặt', label: 'Lý do từ chối', required: true, multiline: true, okText: 'Từ chối' });
    if (note !== null) act(() => api.post(`/booking/bookings/${b.id}/reject`, { note }), 'Đã từ chối');
  });
  on(el, 'click', '[data-act=cancel]', async () => {
    const reason = await promptDialog({ title: 'Hủy lượt đặt', label: 'Lý do hủy', required: true, multiline: true, okText: 'Hủy lượt đặt' });
    if (reason !== null) act(() => api.post(`/booking/bookings/${b.id}/cancel`, { reason }), 'Đã hủy lượt đặt');
  });
  on(el, 'click', '[data-act=edit]', async () => { if (await openBookingForm({ booking: b })) reload(); });
  on(el, 'click', '[data-act=return]', async () => { if (await returnDialog(b)) reload(); });
  on(el, 'click', '[data-act=editlog]', async () => { if (await returnDialog(b, { edit: true })) reload(); });
  on(el, 'click', '[data-act=pickup]', async () => {
    const r = await formModal({ title: isCar ? 'Nhận xe' : 'Ghi nhận nhận tài nguyên', size: 'sm', values: { km_start: res.odometer ?? '', at: nowLocal() },
      intro: isCar && res.odometer !== null && res.odometer !== undefined ? html`<div class="small muted">Số km hiện tại của xe trên hệ thống: <b>${fmtNum(res.odometer)}</b></div>` : '',
      fields: [isCar ? { name: 'km_start', label: 'Số km đồng hồ khi nhận', type: 'number', min: 0, required: true } : null, isCar ? { name: 'fuel_start_pct', label: 'Mức nhiên liệu khi nhận (%)', type: 'number', min: 0, max: 100 } : null,
        { name: 'at', label: 'Thời gian nhận', type: 'datetime' }, { name: 'note', label: 'Ghi chú tình trạng khi nhận', type: 'textarea', rows: 2 }].filter(Boolean),
      submitText: 'Xác nhận đã nhận', onSubmit: (v) => api.post(`/booking/bookings/${b.id}/pickup`, v) });
    if (r) { if (r.warning) toast(r.warning, 'warning', 6000); else toast('Đã ghi nhận', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=change]', async () => {
    const list = (await api.get('/booking/resources', { kind: b.resource_kind })).filter((x) => x.id !== b.resource_id);
    if (!list.length) { toast('Không có tài nguyên cùng loại khác đang sử dụng', 'warning'); return; }
    const r = await formModal({ title: 'Đổi tài nguyên đã đặt', size: 'sm',
      intro: html`<div class="small muted">Chỉ đổi sang tài nguyên cùng loại; hệ thống kiểm tra trùng lịch và quy định. Tài nguyên mới cần duyệt thì lượt đặt chờ duyệt lại.</div>`,
      fields: [{ name: 'resource_id', label: 'Tài nguyên mới', type: 'select', numeric: true, required: true, full: true, options: list.map((x) => ({ value: x.id, label: `${x.label}${x.seats ? `, ${x.seats} ${b.resource_kind === 'room' ? 'người' : 'chỗ'}` : ''}` })) },
        { name: 'reason', label: 'Lý do đổi', type: 'textarea', rows: 2, required: true }],
      submitText: 'Đổi tài nguyên', onSubmit: (v) => api.post(`/booking/bookings/${b.id}/change-resource`, v) });
    if (r) { toast(r.status === 'pending' ? 'Đã đổi tài nguyên, chờ duyệt lại' : 'Đã đổi tài nguyên', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=group]', async () => {
    const g = await api.get(`/booking/bookings/${b.id}/group`);
    const canApprove = g.items.some((x) => x.can_approve);
    const md = modal({ title: `Nhóm lượt đặt: ${b.title}`, size: 'lg',
      body: html`${g.repeat_text ? html`<div class="small muted mb">${g.repeat_text}</div>` : ''}${simpleTable([{ label: 'Thời gian', render: (x) => range(x.start_at, x.end_at) }, { label: 'Tài nguyên', key: 'resource_label' }, { label: 'Trạng thái', render: (x) => statusBadge(STATUS, x.status) }], g.items, { onRowAttr: (x) => `class="clickable" data-gb="${x.id}"` })}`,
      footer: html`${c.group_cancel ? html`<button class="btn danger left" data-gcancel>Hủy các lượt từ lượt này</button>` : ''}${canApprove ? html`<button class="btn success" data-gappr>Duyệt các lượt chờ duyệt</button>` : ''}<button class="btn" data-close>Đóng</button>` });
    on(md.el, 'click', '[data-gb]', (e, t) => { md.close(); ctx.navigate(`/booking/${t.dataset.gb}`); });
    on(md.el, 'click', '[data-gappr]', async () => { try { const r = await api.post(`/booking/bookings/${b.id}/group/approve`, {}); md.close(); toast(`Đã duyệt ${r.approved} lượt${r.conflicts.length ? `, ${r.conflicts.length} lượt trùng lịch` : ''}`, 'success'); reload(); } catch (err) { toastError(err); } });
    on(md.el, 'click', '[data-gcancel]', async () => {
      const reason = await promptDialog({ title: 'Hủy các lượt trong nhóm', label: 'Lý do hủy (hủy lượt này và các lượt sau chưa diễn ra)', required: true, multiline: true, okText: 'Hủy các lượt' });
      if (!reason) return;
      try { const r = await api.post(`/booking/bookings/${b.id}/group/cancel`, { reason, from_this: true }); md.close(); toast(`Đã hủy ${r.cancelled} lượt`, 'success'); reload(); } catch (err) { toastError(err); }
    });
  });
}

// =====================================================================================================
// TÀI NGUYÊN
// =====================================================================================================
async function resourceForm(m, kind, r = null) {
  const isCar = kind === 'vehicle';
  const fields = [
    { name: 'name', label: isCar ? 'Tên xe' : 'Tên thiết bị', required: true, full: true, placeholder: isCar ? 'VD: Xe ô tô 7 chỗ Toyota Innova' : 'VD: Máy chiếu Epson' },
    { name: 'code', label: 'Mã nội bộ' },
    isCar ? { name: 'plate_no', label: 'Biển số' } : { name: 'category', label: 'Loại thiết bị', type: 'select', options: m.categories.map((x) => ({ value: x, label: x })) },
    isCar ? { name: 'seats', label: 'Số chỗ ngồi', type: 'number', min: 1, max: 100 } : null,
    isCar ? { name: 'driver_id', label: 'Lái xe', type: 'user' } : null,
    isCar ? { name: 'driver_name', label: 'Lái xe (ngoài danh sách tài khoản)' } : null,
    isCar ? { name: 'odometer', label: 'Số km hiện tại', type: 'number', min: 0 } : null,
    { name: 'location', label: isCar ? 'Nơi đỗ xe' : 'Nơi để, người giữ' },
    { name: 'asset_code', label: 'Mã tài sản (sổ tài sản)', help: 'Không bắt buộc' },
    { name: 'manager_id', label: 'Người quản lý, duyệt riêng', type: 'user', help: 'Để trống: người có quyền quản lý tài nguyên duyệt' },
    { name: 'require_approval', label: 'Duyệt', type: 'checkbox', checkLabel: 'Lượt đặt cần người quản lý duyệt' },
    { name: 'active', label: 'Tình trạng', type: 'checkbox', checkLabel: 'Đang sử dụng (bỏ chọn để tạm ngừng cho đặt)' },
    { name: 'description', label: 'Mô tả', type: 'textarea', rows: 2 },
  ].filter(Boolean);
  const values = r ? { ...r, require_approval: !!r.require_approval, active: !!r.active } : { require_approval: true, active: true };
  return formModal({
    title: r ? `Sửa ${r.name}` : (isCar ? 'Thêm xe công' : 'Thêm thiết bị'), size: 'lg', fields, values,
    onSubmit: async (v) => {
      const body = { ...v, kind, require_approval: v.require_approval ? 1 : 0, active: v.active ? 1 : 0 };
      if (r) await api.put(`/booking/resources/${r.id}`, body); else await api.post('/booking/resources', body);
      toast('Đã lưu tài nguyên', 'success');
    },
  });
}
async function vehicleLog(r, ctx) {
  const data = await api.get(`/booking/resources/${r.id}/log`);
  const total = data.rows.reduce((s, x) => s + ((x.km_end ?? 0) - (x.km_start ?? 0)), 0);
  const dlg = modal({
    title: `Nhật ký xe ${data.resource.label}`, size: 'xl',
    body: html`<div class="small muted mb">Số km hiện tại: <b>${fmtNum(data.resource.odometer)}</b>. ${data.rows.length} chuyến gần nhất, tổng ${fmtNum(total)} km.</div>
      ${simpleTable([
        { label: 'Thời gian', render: (x) => range(x.start_at, x.end_at) },
        { label: 'Mục đích, điểm đến', render: (x) => html`${x.title}${x.destination ? html`<div class="small muted">${x.destination}</div>` : ''}` },
        { label: 'Người sử dụng', key: 'requester_name' },
        { label: 'Km đầu', cls: 'num', render: (x) => fmtNum(x.km_start) }, { label: 'Km cuối', cls: 'num', render: (x) => fmtNum(x.km_end) },
        { label: 'Số km', cls: 'num', render: (x) => html`<b>${fmtNum((x.km_end ?? 0) - (x.km_start ?? 0))}</b>` },
        { label: 'Ghi chú', render: (x) => x.return_note || '' },
      ], data.rows, { emptyText: 'Chưa có chuyến nào được ghi nhật ký', onRowAttr: (x) => `class="clickable" data-logb="${x.id}"` })}`,
    footer: html`<button class="btn" data-close>Đóng</button>`,
  });
  on(dlg.el, 'click', '[data-logb]', (e, t) => { dlg.close(); ctx.navigate(`/booking/${t.dataset.logb}`); });
}
async function resourcesPage(el, ctx) {
  ctx.setTitle('Tài nguyên dùng chung');
  const m = await meta();
  const [list, counts] = await Promise.all([api.get('/booking/resources', { all: m.perms.manage ? '1' : '' }), api.get('/booking/counts')]);
  const group = (k) => list.filter((r) => r.kind === k);
  const section = (k) => {
    const rows = group(k);
    const isCar = k === 'vehicle'; const isRoom = k === 'room';
    return html`<section class="card mb"><div class="card-head">${icon(KIND_ICON[k], 'sm')}<h3>${kindLabel(m, k)} (${rows.length})</h3>
      <div class="actions">${m.perms.manage && !isRoom ? html`<button class="btn sm" data-add="${k}">${icon('plus', 'sm')} Thêm</button>` : ''}
        ${isRoom && store.hasModule('meetings') ? html`<a class="small" href="#/meetings">Quản lý phòng họp tại Lịch họp</a>` : ''}</div></div>
      <div class="card-body tight">${rows.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr>
        <th>Tên</th><th>${isCar ? 'Biển số, số chỗ' : isRoom ? 'Sức chứa' : 'Loại'}</th>${isCar ? html`<th>Lái xe</th><th class="num">Số km</th>` : ''}<th>Nơi để, vị trí</th><th>Duyệt</th><th>Quy định đặt</th><th></th></tr></thead>
        <tbody>${rows.map((r) => html`<tr>
          <td><div class="bold">${r.name}</div>${r.code ? html`<div class="small muted">${r.code}${r.asset_code ? `, tài sản ${r.asset_code}` : ''}</div>` : ''}${!r.active ? html` ${badge('Tạm ngừng', 'gray')}` : ''}</td>
          <td>${isCar ? [r.plate_no || 'Chưa có biển số', r.seats ? `${r.seats} chỗ` : ''].filter(Boolean).join(', ') : isRoom ? (r.seats ? `${r.seats} người` : '') : (r.category || '')}</td>
          ${isCar ? html`<td>${r.driver_user_name || r.driver_name || html`<span class="muted">Chưa phân công</span>`}</td><td class="num">${fmtNum(r.odometer)}</td>` : ''}
          <td class="small">${r.location || ''}${r.description ? html`<div class="muted">${r.description}</div>` : ''}</td>
          <td class="small">${r.require_approval ? (r.manager_name ? `Cần duyệt: ${r.manager_name}` : 'Cần duyệt') : 'Tự xác nhận'}</td>
          <td class="small">${rulesText(r.rules) || html`<span class="muted">Không giới hạn</span>`}</td>
          <td class="nowrap"><a class="btn xs" href="#/booking${qs({ kind: k })}">${icon('calendar', 'sm')} Lịch</a>
            ${isCar ? html`<button class="btn xs" data-log="${r.id}">${icon('book', 'sm')} Nhật ký</button>` : ''}
            ${m.perms.manage || r.can_approve ? html`<button class="btn xs" data-rules="${r.kind}:${r.id}" title="Quy định đặt">${icon('settings', 'sm')}</button>` : ''}
            ${m.perms.manage && !isRoom ? html`<button class="btn xs ghost" data-edit="${r.kind}:${r.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-del="${r.id}" title="Xóa">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>`
      : html`<div class="small muted" style="padding:10px 16px">${isRoom ? 'Chưa có phòng họp' : 'Chưa có tài nguyên'}</div>`}</div></section>`;
  };
  el.innerHTML = String(html`${shell(m, 'resources', counts)}
    ${m.kinds.map((k) => section(k.value))}
    ${m.perms.manage && m.kinds.some((k) => k.value === 'room') ? html`<div class="card card-body"><label class="check"><input type="checkbox" data-roomappr ${m.rooms_require_approval ? raw('checked') : ''}> Lượt đặt phòng họp tại mục này cần người quản lý tài nguyên duyệt</label>
      <div class="small muted mt">Cuộc họp đặt phòng ở Lịch họp không qua bước duyệt này; hệ thống vẫn chặn trùng giữa lượt đặt và cuộc họp.</div></div>` : ''}`);
  bindNew(el, ctx);
  const find = (id) => list.find((r) => r.id === Number(id) && r.kind !== 'room');
  on(el, 'click', '[data-add]', async (e, t) => { if (await resourceForm(m, t.dataset.add)) ctx.setQuery({}, { replace: true }); });
  on(el, 'click', '[data-edit]', async (e, t) => {
    const [k, id] = t.dataset.edit.split(':');
    const r = list.find((x) => x.kind === k && x.id === Number(id));
    if (await resourceForm(m, k, r)) ctx.setQuery({}, { replace: true });
  });
  on(el, 'click', '[data-del]', async (e, t) => {
    const r = find(t.dataset.del);
    if (!(await confirmDialog(`Xóa tài nguyên “${r.name}”? Lịch sử lượt đặt vẫn được giữ.`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/booking/resources/${r.id}`); toast('Đã xóa', 'success'); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-log]', (e, t) => vehicleLog(find(t.dataset.log), ctx).catch(toastError));
  on(el, 'click', '[data-rules]', async (e, t) => {
    const [k, id] = t.dataset.rules.split(':');
    const r0 = list.find((x) => x.kind === k && x.id === Number(id));
    const ru = r0.rules || {};
    const r = await formModal({ title: `Quy định đặt: ${r0.label || r0.name}`, size: 'sm', values: { max_per_month: ru.max_per_month, max_hours: ru.max_hours, buffer_min: ru.buffer_min || null },
      intro: html`<div class="small muted">Để trống là không giới hạn. Người quản lý tài nguyên không bị giới hạn số lượt, số giờ. Khoảng đệm áp dụng cả với cuộc họp đặt phòng ở Lịch họp.</div>`,
      fields: [{ name: 'max_per_month', label: 'Số lượt tối đa mỗi tháng của mỗi người', type: 'number', min: 1, full: true }, { name: 'max_hours', label: 'Số giờ tối đa mỗi lượt', type: 'number', min: 0.25, step: 'any', full: true },
        { name: 'buffer_min', label: 'Khoảng đệm giữa các lượt (phút)', type: 'number', min: 0, max: 1440, full: true }],
      onSubmit: (v) => api.put(`/booking/resources/${k}/${id}/rules`, v) });
    if (r) { toast('Đã lưu quy định', 'success'); ctx.setQuery({}, { replace: true }); }
  });
  const ra = $('[data-roomappr]', el);
  if (ra) ra.addEventListener('change', async () => {
    try { await api.put('/booking/settings', { rooms_require_approval: ra.checked }); metaCache = null; toast('Đã lưu cấu hình', 'success'); } catch (err) { toastError(err); ra.checked = !ra.checked; }
  });
}

// =====================================================================================================
// BÁO CÁO SỬ DỤNG THEO THÁNG
// =====================================================================================================
async function reportPage(el, ctx) {
  ctx.setTitle('Báo cáo sử dụng tài nguyên');
  const m = await meta();
  const q = ctx.query;
  const month = /^\d{4}-\d{2}$/.test(q.month || '') ? q.month : todayStr().slice(0, 7);
  const [data, counts] = await Promise.all([api.get('/booking/report', { month, kind: q.kind }), api.get('/booking/counts')]);
  const n1 = (v) => (v === null || v === undefined ? '' : fmtNum(v, 1));
  el.innerHTML = String(html`${shell(m, 'report', counts)}
    <div class="filters">
      <label class="small muted">Tháng <input type="month" data-f="month" value="${month}"></label>
      <select data-f="kind"><option value="">Mọi loại tài nguyên</option>${m.kinds.map((k) => html`<option value="${k.value}" ${q.kind === k.value ? raw('selected') : ''}>${k.label}</option>`)}</select>
      <div class="ml-auto row"><button class="btn sm" data-csv="sum">${icon('download', 'sm')} Xuất báo cáo Excel</button><button class="btn sm" data-csv="detail">${icon('download', 'sm')} Xuất nhật ký chi tiết Excel</button></div>
    </div>
    <div class="grid c4 mb">
      <div class="card stat"><div><div class="val">${fmtNum(data.totals.count)}</div><div class="lbl">Lượt sử dụng đã duyệt</div></div></div>
      <div class="card stat"><div><div class="val">${n1(data.totals.hours)}</div><div class="lbl">Giờ sử dụng</div></div></div>
      <div class="card stat"><div><div class="val">${fmtNum(data.totals.km)}</div><div class="lbl">Km xe công</div></div></div>
      <div class="card stat"><div><div class="val">${fmtNum(data.totals.meetings)}</div><div class="lbl">Cuộc họp đặt phòng</div></div></div>
    </div>
    ${data.totals.fuel_liters || data.totals.fuel_cost ? html`<div class="small mb">Nhiên liệu xe công: <b>${fmtNum(data.totals.fuel_liters, 1)}</b> lít, chi phí <b>${fmtNum(data.totals.fuel_cost)}</b> đồng</div>` : ''}
    ${simpleTable([
      { label: 'Loại', key: 'kind_label' }, { label: 'Tài nguyên', render: (r) => html`<b>${r.name}</b>${r.code ? html`<div class="small muted">${r.code}</div>` : ''}` },
      { label: 'Số lượt', cls: 'num', key: 'count' }, { label: 'Đã hoàn thành', cls: 'num', key: 'completed' },
      { label: 'Số giờ', cls: 'num', render: (r) => n1(r.hours) }, { label: 'Km', cls: 'num', render: (r) => (r.km === null ? '' : fmtNum(r.km)) },
      { label: 'Nhiên liệu (lít)', cls: 'num', render: (r) => (r.fuel_liters === null ? '' : fmtNum(r.fuel_liters, 1)) }, { label: 'Chi phí nhiên liệu', cls: 'num', render: (r) => (r.fuel_cost === null ? '' : fmtNum(r.fuel_cost)) },
      { label: 'Người sử dụng', cls: 'num', key: 'users' },
      { label: 'Chưa ghi nhận trả', cls: 'num', render: (r) => (r.not_returned ? html`<span class="text-danger bold">${r.not_returned}</span>` : (r.not_returned === null ? '' : '0')) },
      { label: 'Cuộc họp', cls: 'num', render: (r) => (r.meetings === null ? '' : r.meetings) }, { label: 'Giờ họp', cls: 'num', render: (r) => n1(r.meeting_hours) },
    ], data.rows, { emptyText: 'Không có dữ liệu sử dụng trong tháng' })}
    <div class="small muted mt">Tính các lượt đặt đã duyệt hoặc đã hoàn thành có thời gian bắt đầu trong tháng; số km lấy từ nhật ký trả xe. Phòng họp tính thêm các cuộc họp đặt phòng ở Lịch họp.</div>`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  bindNew(el, ctx);
  on(el, 'click', '[data-csv]', (e, t) => download(`/api/booking/report${qs({ month, kind: q.kind, format: 'xlsx', detail: t.dataset.csv === 'detail' ? '1' : '' })}`));
}

export default {
  routes: [
    { path: '/booking', render: weekPage },
    { path: '/booking/list', render: listPage },
    { path: '/booking/resources', render: resourcesPage },
    { path: '/booking/report', render: reportPage },
    { path: '/booking/:id', render: detailPage },
  ],
};
