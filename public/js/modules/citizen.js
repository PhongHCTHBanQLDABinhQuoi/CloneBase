// Giao diện module TIẾP CÔNG DÂN – ĐƠN THƯ: tổng quan, lịch tiếp công dân, sổ tiếp công dân, sổ đơn thư (xử lý, thời hạn,
// tống đạt, kết quả), văn bản mẫu (in mặc định, mẫu Word), báo cáo định kỳ, cấu hình.
// Thông tin công dân (họ tên, địa chỉ, CCCD) do máy chủ che theo quyền; giao diện không lưu, không ghi vào URL.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, badge, fmtDate, fmtDateTime, fmtNum, pageHead, tabs, empty, modal, formModal, confirmDialog,
  promptDialog, toast, toastError, download, qs, todayStr, parseDate, WEEKDAYS, debounce, pager, loadCss, userName,
} from '../core/ui.js';
import { historyTimeline, simpleTable } from '../core/components.js';

const CSS = '/css/m-citizen.css';
const STATUS_COLOR = {
  new: 'orange', processing: 'blue', suspended: 'violet', resolved: 'green', not_accepted: 'gray', guided: 'cyan',
  forwarded: 'cyan', returned: 'gray', filed: 'gray', withdrawn: 'gray', terminated: 'gray',
};
const KIND_COLOR = { periodic: 'blue', regular: 'cyan', adhoc: 'orange' };
const OPEN = ['new', 'processing', 'suspended'];

let metaCache = null;
async function meta(force = false) {
  if (!metaCache || force) metaCache = await api.get('/citizen/meta');
  return metaCache;
}
const L = (m, group, key) => ((m.labels[group] || {})[key]) || key || '';
const optsOf = (obj) => Object.entries(obj).map(([value, label]) => ({ value, label }));
const opt = (val, label, cur) => html`<option value="${val}" ${String(cur ?? '') === String(val) ? raw('selected') : ''}>${label}</option>`;
const catLabel = (m, p) => (p.category === 'khieu_nai' && Number(p.complaint_round) === 2 ? 'Khiếu nại lần hai' : L(m, 'category', p.category));
const statusB = (m, s) => badge(L(m, 'status', s), STATUS_COLOR[s] || 'gray');
const pad = (n) => String(n).padStart(2, '0');
const lastDay = (ym) => { const [y, mo] = ym.split('-').map(Number); return new Date(y, mo, 0).getDate(); };
const vnDate = (s) => (s ? fmtDate(s) : '');
function dueCell(due, state) {
  if (!due) return '';
  return html`<span class="ct-due nowrap">${fmtDate(due)}</span>${state === 'overdue' ? html` ${badge('Quá hạn', 'red')}` : state === 'soon' ? html` ${badge('Sắp đến hạn', 'orange')}` : ''}`;
}
const personText = (x) => (x.hidden ? html`<span class="ct-secret">${x.full_name}</span>` : x.full_name);
/** Tải tệp qua fetch để báo lỗi rõ ràng (không mở trang lỗi). */
async function fetchDownload(url, fallbackName = 'tep') {
  let res;
  try { res = await fetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'qtdh' } }); } catch (_) { toast('Không kết nối được máy chủ', 'error'); return; }
  if (!res.ok) { let msg = `Lỗi ${res.status}`; try { const j = await res.json(); if (j.error) msg = j.error; } catch (_) { /* bỏ qua */ } toast(msg, 'error', 5500); return; }
  const cd = res.headers.get('content-disposition') || '';
  const mm = /filename\*=UTF-8''([^;]+)/i.exec(cd);
  const name = mm ? decodeURIComponent(mm[1]) : fallbackName;
  const href = URL.createObjectURL(await res.blob());
  const a = document.createElement('a'); a.href = href; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30000);
}
const exportXlsx = (path, query) => download(`/api${path}${qs({ ...query, format: 'xlsx' })}`, { format: 'xlsx' });

// =====================================================================================================
// KHUNG TRANG
// =====================================================================================================
function shell(m, active, sub) {
  const p = m.perms;
  const actions = p.can_receive ? html`<button class="btn" data-act="new-reception">${icon('plus', 'sm')} Vào sổ tiếp công dân</button>
    <button class="btn primary" data-act="new-petition">${icon('plus', 'sm')} Vào sổ đơn</button>` : '';
  return html`<div class="no-print">${pageHead({ title: 'Tiếp công dân – Đơn thư', sub: sub || 'Lịch tiếp công dân, sổ tiếp công dân, sổ theo dõi đơn thư và thời hạn giải quyết', actions })}
  ${tabs([
    { key: 'overview', label: 'Tổng quan', href: '#/citizen', icon: 'home' },
    { key: 'schedule', label: 'Lịch tiếp công dân', href: '#/citizen/schedule', icon: 'calendar' },
    p.see_all || p.can_receive ? { key: 'receptions', label: 'Sổ tiếp công dân', href: '#/citizen/receptions', icon: 'book' } : null,
    { key: 'petitions', label: p.see_all ? 'Sổ đơn thư' : 'Đơn được giao', href: '#/citizen/petitions', icon: 'inbox' },
    p.report ? { key: 'reports', label: 'Báo cáo định kỳ', href: '#/citizen/reports', icon: 'bar-chart' } : null,
    p.config || p.see_all || p.can_handle ? { key: 'settings', label: 'Cấu hình, mẫu văn bản', href: '#/citizen/settings', icon: 'settings' } : null,
  ].filter(Boolean), active)}</div>`;
}
function bindShell(el, ctx, m) {
  on(el, 'click', '[data-act=new-reception]', async () => { const r = await receptionForm(m); if (r && r.id) ctx.navigate(`/citizen/receptions/${r.id}`); });
  on(el, 'click', '[data-act=new-petition]', async () => { const r = await petitionForm(m); if (r && r.id) ctx.navigate(`/citizen/petitions/${r.id}`); });
}
const reload = (ctx) => ctx.setQuery({}, { replace: true });
const noAccess = (text) => html`<div class="card">${empty(text, 'lock')}</div>`;

// =====================================================================================================
// NHẬP DANH SÁCH NGƯỜI (người đứng đơn, người đại diện)
// =====================================================================================================
function peopleEditor(host, { list = [], withRep = true, onChange } = {}) {
  let rows = list.length ? list.map((x) => ({ ...x })) : [{}];
  const render = () => {
    host.innerHTML = String(html`<div class="ct-people ${withRep ? '' : 'no-rep'}">
      <div class="ct-head"><span>Họ và tên</span><span>Số CCCD</span><span>Địa chỉ</span><span>Điện thoại</span><span class="ct-rep">Đại diện</span><span></span></div>
      ${rows.map((x, i) => html`<div class="ct-person" data-i="${i}">
        <input type="text" data-k="full_name" value="${x.full_name || ''}" placeholder="Họ và tên" maxlength="200" aria-label="Họ và tên">
        <input type="text" data-k="id_number" value="${x.id_number || ''}" placeholder="Số CCCD" maxlength="20" aria-label="Số căn cước">
        <input type="text" data-k="address" value="${x.address || ''}" placeholder="Địa chỉ" maxlength="500" aria-label="Địa chỉ">
        <input type="text" data-k="phone" value="${x.phone || ''}" placeholder="Điện thoại" maxlength="30" aria-label="Số điện thoại">
        <label class="check ct-rep"><input type="checkbox" data-k="is_representative" ${x.is_representative ? raw('checked') : ''}> Đại diện</label>
        <button type="button" class="btn xs ghost" data-rm="${i}" title="Bỏ người này" aria-label="Bỏ người này">${icon('x', 'sm')}</button></div>`)}
      <div><button type="button" class="btn sm" data-add>${icon('plus', 'sm')} Thêm người</button></div></div>`);
  };
  const sync = () => {
    $$('.ct-person', host).forEach((row) => {
      const i = Number(row.dataset.i);
      $$('[data-k]', row).forEach((inp) => { rows[i][inp.dataset.k] = inp.type === 'checkbox' ? (inp.checked ? 1 : 0) : inp.value.trim(); });
    });
  };
  host.addEventListener('input', () => { sync(); if (onChange) onChange(); });
  host.addEventListener('change', () => { sync(); if (onChange) onChange(); });
  on(host, 'click', '[data-add]', () => { sync(); rows.push({}); render(); });
  on(host, 'click', '[data-rm]', (e, t) => { sync(); rows.splice(Number(t.dataset.rm), 1); if (!rows.length) rows.push({}); render(); if (onChange) onChange(); });
  render();
  return { get: () => { sync(); return rows.filter((x) => x.full_name || x.address || x.id_number); } };
}

async function projectField(m) {
  if (!m.has_projects) return { name: 'project_name', label: 'Dự án liên quan', placeholder: 'Tên dự án (nếu có)' };
  const d = await api.get('/citizen/projects');
  return { name: 'project_ref', label: 'Dự án liên quan', type: 'select', options: d.items.map((x) => ({ value: x.ref, label: x.label })), placeholder: '— Không gắn dự án —' };
}

// =====================================================================================================
// TỔNG QUAN
// =====================================================================================================
async function overviewPage(el, ctx) {
  loadCss(CSS);
  ctx.setTitle('Tiếp công dân – Đơn thư');
  const m = await meta(true);
  const o = await api.get('/citizen/overview');
  const c = o.counts || {};
  const stat = (val, label, href, tone = '') => html`<a class="card stat ${tone}" href="${href}"><div class="val">${fmtNum(val || 0)}</div><div class="lbl">${label}</div></a>`;
  const hasStats = c.new !== undefined;
  el.innerHTML = String(html`${shell(m, 'overview')}
    ${hasStats ? html`<div class="ct-stats">
      ${stat(c.new, 'Đơn chờ xử lý ban đầu', '#/citizen/petitions?status=new', c.new ? 'tone-orange' : '')}
      ${stat(c.processing, 'Đơn đang giải quyết', '#/citizen/petitions?status=processing')}
      ${stat(c.soon, 'Đơn sắp đến hạn', '#/citizen/petitions?due=soon&sort=due', c.soon ? 'tone-orange' : '')}
      ${stat(c.overdue, 'Đơn quá hạn', '#/citizen/petitions?due=overdue&sort=due', c.overdue ? 'tone-red' : 'tone-green')}
      ${stat(c.mine_open, 'Đơn tôi đang xử lý', '#/citizen/petitions?scope=mine&status=open')}
      ${c.receptions_month !== undefined ? stat(c.receptions_month, 'Lượt tiếp công dân tháng này', '#/citizen/receptions') : ''}
      ${c.received_month !== undefined ? stat(c.received_month, 'Đơn tiếp nhận tháng này', `#/citizen/petitions?from=${todayStr().slice(0, 7)}-01`) : ''}
    </div>` : ''}
    <div class="grid side">
      <div class="card"><div class="card-head"><h3>Đơn tôi được giao xử lý</h3><a class="small" href="#/citizen/petitions?scope=mine&sort=due">Xem tất cả</a></div>
        ${o.mine.length ? simpleTable([
    { label: 'Số vào sổ', render: (p) => html`<b>${p.code}</b>` },
    { label: 'Phân loại', render: (p) => catLabel(m, p) },
    { label: 'Trạng thái', render: (p) => statusB(m, p.status) },
    { label: 'Hạn', render: (p) => dueCell(p.due, p.due_state) },
  ], o.mine, { onRowAttr: (p) => `class="clickable" data-pid="${p.id}"` }) : html`<div class="card-body muted">Bạn không có đơn đang xử lý.${!m.perms.see_all ? ' Thông tin công dân chỉ hiển thị với người được phân công theo quy định.' : ''}</div>`}
      </div>
      <div class="card"><div class="card-head"><h3>Lịch tiếp công dân sắp tới</h3><a class="small" href="#/citizen/schedule">Xem lịch</a></div>
        <div class="card-body">${o.schedules.length ? o.schedules.map((s) => html`<div class="mb"><div><b>${WEEKDAYS[parseDate(s.date).getDay()]}, ${fmtDate(s.date)}</b>, ${s.start_time}–${s.end_time}</div>
          <div class="small">${badge(L(m, 'reception_kind', s.kind).split(' (')[0], KIND_COLOR[s.kind])} ${s.title}${s.host_name ? `, chủ trì: ${s.host_name}` : ''}${s.location ? `, ${s.location}` : ''}</div></div>`) : html`<div class="muted">Chưa có lịch tiếp công dân sắp tới.</div>`}</div>
      </div>
    </div>`);
  bindShell(el, ctx, m);
  on(el, 'click', '[data-pid]', (e, t) => ctx.navigate(`/citizen/petitions/${t.dataset.pid}`));
}

// =====================================================================================================
// LỊCH TIẾP CÔNG DÂN
// =====================================================================================================
async function scheduleForm(m, s = null, preset = {}) {
  const v = s ? { ...s } : { kind: 'periodic', date: todayStr(), start_time: '07:30', end_time: '11:30', location: 'Phòng Tiếp công dân của Ban', ...preset };
  return formModal({
    title: s ? 'Sửa lịch tiếp công dân' : 'Thêm lịch tiếp công dân', size: 'lg', values: v, submitText: s ? 'Lưu' : 'Thêm lịch',
    fields: [
      { name: 'kind', label: 'Loại lịch', type: 'select', options: optsOf(m.labels.reception_kind), required: true },
      { name: 'title', label: 'Nội dung', placeholder: 'VD: Giám đốc Ban tiếp công dân định kỳ' },
      { name: 'date', label: 'Ngày tiếp', type: 'date', required: true },
      { name: 'start_time', label: 'Từ giờ', type: 'time', required: true },
      { name: 'end_time', label: 'Đến giờ', type: 'time', required: true },
      { name: 'location', label: 'Địa điểm' },
      { name: 'host_id', label: 'Người chủ trì tiếp (lãnh đạo, tổ trưởng)', type: 'user' },
      { name: 'member_ids', label: 'Người tiếp, thành phần tham dự', type: 'users' },
      s ? { name: 'status', label: 'Tình trạng', type: 'select', options: optsOf(m.labels.schedule_status), required: true } : null,
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ].filter(Boolean),
    onSubmit: async (vals) => {
      if (vals.end_time <= vals.start_time) throw new Error('Giờ kết thúc phải sau giờ bắt đầu');
      const body = { ...vals, member_ids: vals.member_ids || [] };
      if (s) { await api.put(`/citizen/schedules/${s.id}`, body); toast('Đã lưu lịch', 'success'); return { id: s.id }; }
      const r = await api.post('/citizen/schedules', body); toast('Đã thêm lịch tiếp công dân', 'success'); return r;
    },
  });
}
async function generateForm(m) {
  const t = todayStr();
  return formModal({
    title: 'Tạo lịch tiếp công dân lặp lại', size: 'lg', submitText: 'Tạo lịch',
    intro: html`<div class="ct-hint">Dùng cho lịch tiếp định kỳ của lãnh đạo Ban (niêm yết công khai) và lịch trực tiếp công dân thường xuyên của Tổ Tiếp dân. Ngày nghỉ, ngày lễ được dời sang ngày làm việc kế tiếp hoặc bỏ qua.</div>`,
    values: { kind: 'periodic', rule: 'monthly_weekday', weekday: 4, nth: 2, day: 15, from: t, to: `${t.slice(0, 4)}-12-31`, start_time: '07:30', end_time: '11:30', location: 'Phòng Tiếp công dân của Ban', holiday: 'next' },
    fields: [
      { name: 'kind', label: 'Loại lịch', type: 'select', options: optsOf(m.labels.reception_kind), required: true },
      { name: 'title', label: 'Nội dung', placeholder: 'VD: Giám đốc Ban tiếp công dân định kỳ' },
      { name: 'rule', label: 'Cách lặp', type: 'select', required: true, options: [
        { value: 'monthly_weekday', label: 'Hằng tháng theo thứ (VD: thứ Năm tuần thứ hai)' }, { value: 'monthly_day', label: 'Hằng tháng theo ngày' },
        { value: 'weekly', label: 'Hằng tuần' }, { value: 'daily', label: 'Mọi ngày làm việc (trực thường xuyên)' }] },
      { name: 'weekday', label: 'Thứ', type: 'select', numeric: true, options: [1, 2, 3, 4, 5, 6].map((d) => ({ value: d, label: WEEKDAYS[d] })) },
      { name: 'nth', label: 'Tuần trong tháng', type: 'select', numeric: true, options: [{ value: 1, label: 'Tuần thứ nhất' }, { value: 2, label: 'Tuần thứ hai' }, { value: 3, label: 'Tuần thứ ba' }, { value: 4, label: 'Tuần thứ tư' }, { value: -1, label: 'Tuần cuối tháng' }] },
      { name: 'day', label: 'Ngày trong tháng', type: 'number', min: 1, max: 31 },
      { name: 'from', label: 'Từ ngày', type: 'date', required: true },
      { name: 'to', label: 'Đến ngày', type: 'date', required: true },
      { name: 'start_time', label: 'Từ giờ', type: 'time', required: true },
      { name: 'end_time', label: 'Đến giờ', type: 'time', required: true },
      { name: 'location', label: 'Địa điểm' },
      { name: 'holiday', label: 'Trùng ngày nghỉ', type: 'select', options: [{ value: 'next', label: 'Dời sang ngày làm việc kế tiếp' }, { value: 'skip', label: 'Bỏ qua' }] },
      { name: 'host_id', label: 'Người chủ trì tiếp', type: 'user' },
      { name: 'member_ids', label: 'Người tiếp, thành phần', type: 'users' },
    ],
    onChange: (v, f) => { f.show('weekday', ['weekly', 'monthly_weekday'].includes(v.rule)); f.show('nth', v.rule === 'monthly_weekday'); f.show('day', v.rule === 'monthly_day'); f.show('holiday', v.rule !== 'daily'); },
    onSubmit: async (v) => {
      const body = { ...v, weekday: v.weekday ? Number(v.weekday) : null, nth: v.nth ? Number(v.nth) : null, day: v.day || null, member_ids: v.member_ids || [] };
      const r = await api.post('/citizen/schedules/generate', body);
      toast(`Đã tạo ${r.created} buổi lịch${r.skipped ? `, bỏ qua ${r.skipped} buổi đã có` : ''}`, 'success');
      return r;
    },
  });
}
async function scheduleData(q) {
  const month = /^\d{4}-\d{2}$/.test(q.month || '') ? q.month : todayStr().slice(0, 7);
  const data = await api.get('/citizen/schedules', { from: `${month}-01`, to: `${month}-${pad(lastDay(month))}`, kind: q.kind, mine: q.mine });
  return { month, data };
}
async function schedulePage(el, ctx) {
  loadCss(CSS);
  ctx.setTitle('Lịch tiếp công dân');
  const m = await meta();
  const q = ctx.query;
  const { month, data } = await scheduleData(q);
  const [y, mo] = month.split('-').map(Number);
  const shift = (n) => { const d = new Date(y, mo - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  const byDate = new Map();
  for (const s of data.items) { if (!byDate.has(s.date)) byDate.set(s.date, []); byDate.get(s.date).push(s); }
  const link = (patch) => `#/citizen/schedule${qs({ ...q, ...patch })}`;
  el.innerHTML = String(html`${shell(m, 'schedule')}
    <div class="filters">
      <a class="btn sm" href="${link({ month: shift(-1) })}" aria-label="Tháng trước">${icon('chevron-left', 'sm')}</a>
      <b>Tháng ${pad(mo)}/${y}</b>
      <a class="btn sm" href="${link({ month: shift(1) })}" aria-label="Tháng sau">${icon('chevron-right', 'sm')}</a>
      <select data-f="kind">${opt('', 'Mọi loại lịch', q.kind)}${Object.entries(m.labels.reception_kind).map(([k, l]) => opt(k, l, q.kind))}</select>
      <label class="check"><input type="checkbox" data-f="mine" ${q.mine === '1' ? raw('checked') : ''}> Lịch tôi tham gia</label>
      <span class="ml-auto"></span>
      <a class="btn sm" href="#/citizen/schedule/print${qs({ month, kind: q.kind })}">${icon('printer', 'sm')} In lịch tháng</a>
      ${data.can_edit ? html`<button class="btn sm" data-act="gen">${icon('refresh', 'sm')} Tạo lịch lặp lại</button><button class="btn sm primary" data-act="add">${icon('plus', 'sm')} Thêm lịch</button>` : ''}
    </div>
    <div class="card"><div class="card-body">${data.items.length ? [...byDate.entries()].map(([d, items]) => html`<div class="ct-sched-day">
      <div class="d">${WEEKDAYS[parseDate(d).getDay()]}<br>${fmtDate(d)}</div>
      <div>${items.map((s) => html`<div class="ct-sched-item ${s.kind} ${s.status === 'cancelled' ? 'cancelled' : ''}">
        <span class="t">${s.start_time}–${s.end_time}</span>
        <div style="flex:1;min-width:0"><div>${badge(L(m, 'reception_kind', s.kind).split(' (')[0], KIND_COLOR[s.kind])} <b>${s.title}</b> ${s.status !== 'planned' ? badge(L(m, 'schedule_status', s.status), s.status === 'done' ? 'green' : 'gray') : ''}</div>
          <div class="small muted">${[s.host_name ? `Chủ trì: ${s.host_name}` : '', s.member_ids.length ? `Người tiếp: ${s.member_ids.map(userName).filter(Boolean).join(', ')}` : '', s.location].filter(Boolean).join('; ')}${s.reception_count ? `; đã tiếp ${s.reception_count} lượt` : ''}</div>
          ${s.note ? html`<div class="small">${s.note}</div>` : ''}</div>
        ${data.can_edit ? html`<div class="nowrap">${m.perms.can_receive && s.status !== 'cancelled' ? html`<button class="btn xs" data-rec="${s.id}" title="Vào sổ lượt tiếp theo lịch này">${icon('plus', 'sm')} Lượt tiếp</button>` : ''}
          <button class="btn xs ghost" data-edit="${s.id}" title="Sửa" aria-label="Sửa lịch">${icon('edit', 'sm')}</button>
          <button class="btn xs ghost" data-del="${s.id}" title="Xóa" aria-label="Xóa lịch">${icon('trash', 'sm')}</button></div>` : ''}
      </div>`)}</div></div>`) : empty('Chưa có lịch tiếp công dân trong tháng này', 'calendar')}</div></div>
    <p class="small muted mt">Giờ tiếp công dân theo Nội quy tiếp công dân của Ban: Thứ Hai đến Thứ Sáu, sáng 07:30 đến 11:30, chiều 13:00 đến 17:00. Giám đốc Ban tiếp công dân định kỳ theo lịch niêm yết công khai tại trụ sở.</p>`);
  bindShell(el, ctx, m);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.type === 'checkbox' ? (i.checked ? '1' : '') : i.value }, { replace: true })));
  const find = (id) => data.items.find((x) => x.id === Number(id));
  on(el, 'click', '[data-act=add]', async () => { if (await scheduleForm(m, null, { date: month === todayStr().slice(0, 7) ? todayStr() : `${month}-01` })) reload(ctx); });
  on(el, 'click', '[data-act=gen]', async () => { if (await generateForm(m)) reload(ctx); });
  on(el, 'click', '[data-edit]', async (e, t) => { if (await scheduleForm(m, find(t.dataset.edit))) reload(ctx); });
  on(el, 'click', '[data-rec]', async (e, t) => {
    const s = find(t.dataset.rec);
    const r = await receptionForm(m, null, { schedule_id: s.id, kind: s.kind, host_id: s.host_id, received_at: `${s.date} ${s.start_time}:00` });
    if (r && r.id) ctx.navigate(`/citizen/receptions/${r.id}`);
  });
  on(el, 'click', '[data-del]', async (e, t) => {
    const s = find(t.dataset.del);
    if (s.series_id) {
      const md = modal({
        title: 'Xóa lịch tiếp công dân', size: 'sm', body: html`<p>Lịch này thuộc một chuỗi lịch lặp lại.</p>`,
        footer: html`<button class="btn" data-close>Hủy</button><button class="btn danger" data-one>Chỉ buổi này</button><button class="btn danger" data-all>Buổi này và các buổi sau</button>`,
      });
      const go = async (series) => { md.close(); try { await api.del(`/citizen/schedules/${s.id}${series ? '?series=1' : ''}`); toast('Đã xóa lịch', 'success'); reload(ctx); } catch (err) { toastError(err); } };
      on(md.el, 'click', '[data-one]', () => go(false));
      on(md.el, 'click', '[data-all]', () => go(true));
      return;
    }
    if (!(await confirmDialog(`Xóa lịch tiếp ngày ${fmtDate(s.date)} (${s.start_time})?`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/citizen/schedules/${s.id}`); toast('Đã xóa lịch', 'success'); reload(ctx); } catch (err) { toastError(err); }
  });
}
async function schedulePrintPage(el, ctx) {
  loadCss(CSS);
  const m = await meta();
  const { month, data } = await scheduleData(ctx.query);
  ctx.setTitle(`Lịch tiếp công dân tháng ${month}`);
  const items = data.items.filter((s) => s.status !== 'cancelled');
  el.innerHTML = String(html`<div class="no-print">${pageHead({ crumbs: html`<a href="#/citizen/schedule?month=${month}">Lịch tiếp công dân</a>`, title: 'In lịch tiếp công dân', actions: html`<button class="btn primary" data-act="print">${icon('printer', 'sm')} In</button>` })}</div>
    <div class="print-sheet landscape ct-print">
      ${sheetHead()}
      <div class="ct-sheet-title">LỊCH TIẾP CÔNG DÂN THÁNG ${month.slice(5)}/${month.slice(0, 4)}</div>
      <p class="center" style="margin:0 0 10px"><i>Địa điểm: Phòng Tiếp công dân, ${store.meta.orgName || ''}</i></p>
      <table class="ct-ledger"><thead><tr><th>STT</th><th>Thứ, ngày</th><th>Thời gian</th><th>Hình thức</th><th>Người chủ trì tiếp</th><th>Người tiếp, thành phần</th><th>Địa điểm</th><th>Ghi chú</th></tr></thead>
      <tbody>${items.length ? items.map((s, i) => html`<tr><td class="center">${i + 1}</td><td>${WEEKDAYS[parseDate(s.date).getDay()]}, ${fmtDate(s.date)}</td><td class="center">${s.start_time}–${s.end_time}</td>
        <td>${L(m, 'reception_kind', s.kind)}</td><td>${s.host_name}</td><td>${s.member_ids.map(userName).filter(Boolean).join(', ')}</td><td>${s.location || ''}</td><td>${s.note || ''}</td></tr>`) : html`<tr><td colspan="8" class="center">Không có lịch</td></tr>`}</tbody></table>
      <p style="margin-top:8px">Ngoài lịch trên, Tổ Tiếp dân tiếp công dân thường xuyên trong giờ hành chính: Thứ Hai đến Thứ Sáu, sáng 07:30 đến 11:30, chiều 13:00 đến 17:00.</p>
      <div class="ct-doc-foot"><div></div><div class="sign"><i>${(store.meta.orgShort || '').includes('Bình Quới') ? 'Bình Quới' : ''}, ngày ${pad(new Date().getDate())} tháng ${pad(new Date().getMonth() + 1)} năm ${new Date().getFullYear()}</i><br><b>GIÁM ĐỐC</b><div class="space"></div></div></div>
    </div>`);
  on(el, 'click', '[data-act=print]', () => window.print());
}
function sheetHead() {
  return html`<div class="ct-doc-head"><div class="l">${(store.meta.parentOrg || '').toLocaleUpperCase('vi-VN')}<b>${(store.meta.orgName || '').toLocaleUpperCase('vi-VN')}</b><div class="rule"></div></div>
    <div class="r"><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><b>Độc lập - Tự do - Hạnh phúc</b><div class="rule long"></div></div></div>`;
}

// =====================================================================================================
// SỔ TIẾP CÔNG DÂN
// =====================================================================================================
async function receptionForm(m, x = null, preset = {}) {
  const now = new Date();
  const v = x ? { ...x, received_at: x.received_at } : {
    kind: 'regular', received_at: `${todayStr()} ${pad(now.getHours())}:${pad(now.getMinutes())}:00`, receiver_id: store.me.id, category: 'kien_nghi', result: 'guided', ...preset,
  };
  const proj = await projectField(m);
  const sched = await api.get('/citizen/schedules', { from: String(v.received_at).slice(0, 10), to: String(v.received_at).slice(0, 10) }).catch(() => ({ items: [] }));
  let reps = null;
  const hidden = x && x.identity_hidden;
  const fields = [
    { name: 'received_at', label: 'Thời gian tiếp', type: 'datetime', required: true },
    { name: 'kind', label: 'Hình thức tiếp', type: 'select', options: optsOf(m.labels.reception_kind), required: true },
    { name: 'schedule_id', label: 'Theo lịch tiếp', type: 'select', numeric: true, options: sched.items.map((s) => ({ value: s.id, label: `${s.start_time} ${s.title}` })), placeholder: '— Không theo lịch —' },
    { name: 'receiver_id', label: 'Người tiếp', type: 'user', required: true },
    { name: 'host_id', label: 'Lãnh đạo chủ trì (tiếp định kỳ, đột xuất)', type: 'user' },
    { name: 'co_receivers', label: 'Người cùng tiếp', type: 'users' },
    { name: 's1', type: 'section', label: 'Công dân' },
    ...(hidden ? [{ name: 'hid', type: 'html', html: html`<div class="ct-hint warn">Danh tính người tố cáo được giữ bí mật; bạn không xem, không sửa được thông tin này.</div>` }] : [
      { name: 'full_name', label: 'Họ và tên', placeholder: 'Họ tên công dân (hoặc trưởng đoàn)' },
      { name: 'id_number', label: 'Số CCCD, giấy tờ tùy thân', help: x && x.id_number && x.id_number.includes('*') ? 'Đang che số: để nguyên nếu không đổi' : '' },
      { name: 'address', label: 'Địa chỉ', full: true },
      { name: 'phone', label: 'Số điện thoại' },
    ]),
    { name: 'is_group', label: 'Đoàn đông người', type: 'checkbox', checkLabel: 'Nhiều người cùng đến về một nội dung' },
    { name: 'group_size', label: 'Số người trong đoàn', type: 'number', min: 2 },
    ...(hidden ? [] : [{ name: 'reps', type: 'html', html: html`<div><label class="lbl">Người đại diện (5 đến 10 người cử 1 đến 2 người; trên 10 người không quá 5 người)</label><div data-reps></div></div>` }]),
    { name: 's2', type: 'section', label: 'Nội dung, hướng xử lý' },
    { name: 'category', label: 'Phân loại nội dung', type: 'select', options: optsOf(m.labels.reception_category), required: true },
    { name: 'field', label: 'Lĩnh vực', type: 'select', options: m.fields.map((f) => ({ value: f, label: f })) },
    proj,
    { name: 'confidential', label: 'Giữ bí mật danh tính', type: 'checkbox', checkLabel: 'Công dân yêu cầu giữ bí mật (tự động với tố cáo)' },
    { name: 'content', label: 'Nội dung công dân trình bày', type: 'textarea', rows: 4, required: true, full: true },
    { name: 'result', label: 'Hướng xử lý', type: 'select', options: optsOf(m.labels.reception_result), required: true },
    { name: 'refuse_reason', label: 'Lý do từ chối tiếp', type: 'select', options: optsOf(m.labels.refuse_reason) },
    { name: 'to_org', label: 'Cơ quan có thẩm quyền (hướng dẫn đến)' },
    { name: 'result_note', label: 'Nội dung hướng dẫn, trả lời, ý kiến chỉ đạo', type: 'textarea', rows: 3, full: true },
  ];
  return formModal({
    title: x ? `Sửa lượt tiếp ${x.code}` : 'Vào sổ tiếp công dân', size: 'lg', values: v, fields, submitText: x ? 'Lưu' : 'Vào sổ',
    onChange: (vals, f) => {
      const host = $('[data-reps]', f.container);
      if (host && !reps) reps = peopleEditor(host, { list: (x && x.representatives) || [], withRep: false });
      f.show('group_size', !!vals.is_group); f.show('reps', !!vals.is_group);
      f.show('refuse_reason', vals.result === 'refused'); f.show('to_org', ['forwarded', 'guided'].includes(vals.result));
      f.show('host_id', vals.kind !== 'regular');
      f.show('confidential', vals.category !== 'to_cao');
    },
    onSubmit: async (vals) => {
      const body = { ...vals, co_receivers: vals.co_receivers || [], is_group: !!vals.is_group, confidential: !!vals.confidential };
      delete body.reps; delete body.hid;
      if (reps && vals.is_group) body.representatives = reps.get();
      else if (!hidden) body.representatives = [];
      if (!vals.is_group) body.group_size = null;
      const r = x ? await api.put(`/citizen/receptions/${x.id}`, body) : await api.post('/citizen/receptions', body);
      (r.warnings || []).forEach((w) => toast(w, 'warning', 7000));
      toast(x ? 'Đã lưu lượt tiếp' : `Đã vào sổ tiếp công dân ${r.code}`, 'success');
      return { id: x ? x.id : r.id };
    },
  });
}
function receptionFilters(q, m, link, extra = '') {
  return html`<div class="filters">
    <input type="search" placeholder="Tìm số vào sổ, họ tên, CCCD, nội dung…" value="${q.q || ''}" data-f="q">
    <select data-f="category">${opt('', 'Mọi nội dung', q.category)}${Object.entries(m.labels.reception_category).map(([k, l]) => opt(k, l, q.category))}</select>
    <select data-f="kind">${opt('', 'Mọi hình thức tiếp', q.kind)}${Object.entries(m.labels.reception_kind).map(([k, l]) => opt(k, l, q.kind))}</select>
    <select data-f="result">${opt('', 'Mọi hướng xử lý', q.result)}${Object.entries(m.labels.reception_result).map(([k, l]) => opt(k, l, q.result))}</select>
    <label class="small muted">Từ ngày <input type="date" data-f="from" value="${q.from || ''}"></label>
    <label class="small muted">đến <input type="date" data-f="to" value="${q.to || ''}"></label>
    <label class="check"><input type="checkbox" data-f="group" ${q.group === '1' ? raw('checked') : ''}> Đoàn đông người</label>${extra}</div>`;
}
function bindFilters(el, ctx) {
  $$('[data-f]', el).forEach((i) => {
    const ev = i.type === 'search' ? 'input' : 'change';
    const fire = () => ctx.setQuery({ [i.dataset.f]: i.type === 'checkbox' ? (i.checked ? '1' : '') : i.value, page: '' }, { replace: true });
    i.addEventListener(ev, i.type === 'search' ? debounce(fire, 450) : fire);
  });
  const s = $('input[type=search]', el);
  if (s && s.value) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
}
const recFilterKeys = ['q', 'category', 'kind', 'result', 'from', 'to', 'group'];
const pick = (q, keys) => Object.fromEntries(keys.filter((k) => q[k]).map((k) => [k, q[k]]));

async function receptionsPage(el, ctx) {
  loadCss(CSS);
  ctx.setTitle('Sổ tiếp công dân');
  const m = await meta();
  if (!m.perms.see_all && !m.perms.can_receive) { el.innerHTML = String(html`${shell(m, 'receptions')}${noAccess('Bạn không có quyền xem sổ tiếp công dân')}`); return; }
  const q = ctx.query;
  const page = Number(q.page) || 1;
  const d = await api.get('/citizen/receptions', { ...pick(q, recFilterKeys), page, size: 30 });
  const link = (patch) => `#/citizen/receptions${qs({ ...q, ...patch })}`;
  el.innerHTML = String(html`${shell(m, 'receptions')}
    ${receptionFilters(q, m, link, html`<span class="ml-auto"></span>
      <a class="btn sm" href="#/citizen/receptions/print${qs(pick(q, recFilterKeys))}">${icon('printer', 'sm')} In sổ</a>
      ${m.perms.see_all ? html`<button class="btn sm" data-act="export">${icon('download', 'sm')} Xuất Excel</button>` : ''}`)}
    ${simpleTable([
    { label: 'Số vào sổ', render: (x) => html`<b class="nowrap">${x.code}</b>` },
    { label: 'Thời gian', render: (x) => html`<span class="nowrap">${fmtDateTime(x.received_at)}</span><div class="small muted">${L(m, 'reception_kind', x.kind).split(' (')[0]}</div>` },
    { label: 'Công dân', render: (x) => html`${x.identity_hidden ? html`<span class="ct-secret">${x.full_name}</span>` : html`<b>${x.full_name || (x.representatives[0] || {}).full_name || ''}</b><div class="small muted">${x.address || ''}</div>`}${x.is_group ? html`<div>${badge(`Đoàn ${x.group_size || ''} người`, 'violet')}</div>` : ''}` },
    { label: 'Nội dung', render: (x) => html`<div class="small">${x.content}</div>` },
    { label: 'Phân loại', render: (x) => L(m, 'reception_category', x.category) },
    { label: 'Hướng xử lý', render: (x) => html`${L(m, 'reception_result', x.result)}${x.petition_code ? html`<div class="small">Đơn ${x.petition_code}</div>` : ''}` },
    { label: 'Người tiếp', render: (x) => html`<span class="small">${[x.host_name, x.receiver_name].filter(Boolean).join(', ')}</span>` },
  ], d.items, { onRowAttr: (x) => `class="clickable" data-rid="${x.id}"`, emptyText: 'Chưa có lượt tiếp công dân phù hợp' })}
    ${d.total > d.size ? pager({ page: d.page, size: d.size, total: d.total }) : ''}`);
  bindShell(el, ctx, m);
  bindFilters(el, ctx);
  on(el, 'click', '[data-rid]', (e, t) => ctx.navigate(`/citizen/receptions/${t.dataset.rid}`));
  on(el, 'click', '[data-page]', (e, t) => ctx.setQuery({ page: t.dataset.page }));
  on(el, 'click', '[data-act=export]', () => exportXlsx('/citizen/receptions/export', pick(q, recFilterKeys)));
}

async function receptionsPrintPage(el, ctx) {
  loadCss(CSS);
  ctx.setTitle('In sổ tiếp công dân');
  const m = await meta();
  const q = ctx.query;
  const d = await api.get('/citizen/receptions', { ...pick(q, recFilterKeys), page: 1, size: 1000 });
  const rows = d.items.slice().reverse();
  el.innerHTML = String(html`<div class="no-print">${pageHead({ crumbs: html`<a href="#/citizen/receptions">Sổ tiếp công dân</a>`, title: 'In sổ tiếp công dân', sub: `${rows.length} lượt tiếp${d.total > rows.length ? ` (hiển thị 1.000/${d.total} lượt, lọc theo thời gian để in theo đợt)` : ''}`, actions: html`<button class="btn primary" data-act="print">${icon('printer', 'sm')} In</button>` })}</div>
    <div class="print-sheet landscape ct-print">${sheetHead()}
      <div class="ct-sheet-title">SỔ TIẾP CÔNG DÂN</div>
      <p class="center" style="margin:0 0 10px"><i>${q.from || q.to ? `Từ ngày ${vnDate(q.from) || '…'} đến ngày ${vnDate(q.to) || '…'}` : ''}</i></p>
      <table class="ct-ledger"><thead><tr><th>STT</th><th>Ngày tiếp</th><th>Họ tên, địa chỉ, số CCCD</th><th>Nội dung</th><th>Phân loại</th><th>Hướng xử lý</th><th>Người tiếp</th><th>Ghi chú</th></tr></thead>
      <tbody>${rows.length ? rows.map((x, i) => html`<tr><td class="center">${i + 1}</td><td>${fmtDateTime(x.received_at)}</td>
        <td>${x.full_name}${x.address ? html`<br>${x.address}` : ''}${x.id_number ? html`<br>CCCD: ${x.id_number}` : ''}${x.is_group ? html`<br>Đoàn ${x.group_size} người${x.representatives.length ? `, đại diện: ${x.representatives.map((p) => p.full_name).join(', ')}` : ''}` : ''}</td>
        <td>${x.content}</td><td>${L(m, 'reception_category', x.category)}</td><td>${L(m, 'reception_result', x.result)}${x.petition_code ? `; đơn ${x.petition_code}` : ''}</td>
        <td>${[x.host_name, x.receiver_name].filter(Boolean).join(', ')}</td><td>${x.code}</td></tr>`) : html`<tr><td colspan="8" class="center">Không có dữ liệu</td></tr>`}</tbody></table>
    </div>`);
  on(el, 'click', '[data-act=print]', () => window.print());
}

/** Danh sách tệp + tải lên qua API riêng của module (không ghi tên tệp vào nhật ký hệ thống). */
function mountFiles(host, { kind, id, files, hidden = 0, canUpload, onChange }) {
  // hidden > 0: bản ghi được giữ bí mật và người xem không được xem danh tính — máy chủ chỉ cho biết SỐ tệp.
  const nHidden = Number(hidden) || 0;
  host.innerHTML = String(html`<div class="row between mb"><div class="bold">${icon('paperclip', 'sm')} Tệp đính kèm (${files.length + nHidden})</div>
    ${canUpload ? html`<label class="btn sm">${icon('upload', 'sm')} Tải lên<input type="file" multiple hidden data-up></label>` : ''}</div>
    ${nHidden ? html`<div class="ct-secret small mb">Có ${nHidden} tệp — chỉ người được xem danh tính mới mở được.</div>` : ''}
    <div class="files-list">${files.length || nHidden ? files.map((f) => html`<div class="file-row">${icon('paperclip', 'sm')}<a class="name" href="/api/files/${f.id}">${f.original_name}</a>
      <span class="muted small nowrap">${fmtDateTime(f.created_at)}${f.uploaded_by_name ? `, ${f.uploaded_by_name}` : ''}</span>
      ${f.can_delete ? html`<button class="btn xs ghost" data-delf="${f.id}" title="Xóa tệp" aria-label="Xóa tệp">${icon('trash', 'sm')}</button>` : ''}</div>`) : html`<div class="muted small">Chưa có tệp (đơn bản quét, biên bản làm việc, văn bản đã phát hành…)</div>`}</div>`);
  const up = $('[data-up]', host);
  if (up) up.addEventListener('change', async () => {
    const fd = new FormData();
    for (const f of up.files) fd.append('files', f);
    try { await api(`/citizen/${kind}/${id}/files`, { method: 'POST', form: fd }); toast('Đã tải tệp lên', 'success'); onChange(); } catch (e) { toastError(e); }
  });
  on(host, 'click', '[data-delf]', async (e, t) => {
    if (!(await confirmDialog('Xóa tệp đính kèm này?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/citizen/files/${t.dataset.delf}`); toast('Đã xóa tệp', 'success'); onChange(); } catch (err) { toastError(err); }
  });
}

async function receptionDetailPage(el, ctx) {
  loadCss(CSS);
  const m = await meta();
  const x = await api.get(`/citizen/receptions/${ctx.params.id}`);
  ctx.setTitle(`Lượt tiếp ${x.code}`);
  const row = (k, v) => (v || v === 0 ? html`<div class="k">${k}</div><div>${v}</div>` : '');
  el.innerHTML = String(html`${shell(m, 'receptions')}
    ${pageHead({
    crumbs: html`<a href="#/citizen/receptions">Sổ tiếp công dân</a>`, title: `Lượt tiếp ${x.code}`, sub: `${fmtDateTime(x.received_at)}, ${L(m, 'reception_kind', x.kind)}`,
    actions: html`${x.can_petition && x.result !== 'refused' ? html`<button class="btn primary" data-act="petition">${icon('inbox', 'sm')} Vào sổ đơn thư</button>` : ''}
      ${x.can_edit ? html`<button class="btn" data-act="edit">${icon('edit', 'sm')} Sửa</button>` : ''}
      ${x.can_delete ? html`<button class="btn danger" data-act="delete">${icon('trash', 'sm')} Xóa</button>` : ''}`,
  })}
    ${x.warnings && x.warnings.length ? html`<div class="ct-hint warn mb">${x.warnings.map((w) => html`<div>${w}</div>`)}</div>` : ''}
    <div class="grid side"><div>
      <div class="card"><div class="card-body"><div class="detail-grid">
        ${row('Công dân', x.identity_hidden ? html`<span class="ct-secret">${x.full_name}</span>` : html`<b>${x.full_name || ''}</b>`)}
        ${row('Địa chỉ', x.address)}${row('Số CCCD', x.id_number)}${row('Điện thoại', x.phone)}
        ${x.visits ? row('Số lần đã đến', html`${badge(`${x.visits + 1} lần (kể cả lần này)`, 'orange')}`) : ''}
        ${x.is_group ? row('Đoàn đông người', `${x.group_size || ''} người`) : ''}
        ${x.representatives.length ? row('Người đại diện', html`${x.representatives.map((p) => html`<div>${personText(p)}${p.id_number ? `, CCCD ${p.id_number}` : ''}${p.address ? `, ${p.address}` : ''}${p.phone ? `, ĐT ${p.phone}` : ''}</div>`)}`) : ''}
        ${row('Phân loại', L(m, 'reception_category', x.category))}${row('Lĩnh vực', x.field)}${row('Dự án liên quan', x.project_name)}
        ${row('Nội dung trình bày', html`<div class="pre">${x.content}</div>`)}
        ${row('Hướng xử lý', html`<b>${L(m, 'reception_result', x.result)}</b>${x.refuse_reason ? html`<div>${L(m, 'refuse_reason', x.refuse_reason)}</div>` : ''}${x.to_org ? html`<div>Cơ quan có thẩm quyền: ${x.to_org}</div>` : ''}`)}
        ${row('Nội dung hướng dẫn, trả lời', x.result_note ? html`<div class="pre">${x.result_note}</div>` : '')}
        ${row('Đơn đã vào sổ', x.petition_id ? html`<a href="#/citizen/petitions/${x.petition_id}">${x.petition_code}</a>` : '')}
      </div></div></div>
      <div class="card mt"><div class="card-body" data-files></div></div>
    </div><div>
      <div class="card"><div class="card-body"><div class="detail-grid">
        ${row('Người tiếp', x.receiver_name)}${row('Lãnh đạo chủ trì', x.host_name)}
        ${row('Người cùng tiếp', x.co_receivers.map(userName).filter(Boolean).join(', '))}
        ${row('Theo lịch', x.schedule ? `${fmtDate(x.schedule.date)} ${x.schedule.start_time}, ${x.schedule.title}` : '')}
        ${row('Người vào sổ', `${x.created_by_name}, ${fmtDateTime(x.created_at)}`)}
      </div></div></div>
      <div class="card mt"><div class="card-head"><h3>Lịch sử</h3></div><div class="card-body">${historyTimeline(x.history)}</div></div>
    </div></div>`);
  bindShell(el, ctx, m);
  mountFiles($('[data-files]', el), { kind: 'receptions', id: x.id, files: x.files, hidden: x.files_hidden, canUpload: x.can_edit, onChange: () => reload(ctx) });
  on(el, 'click', '[data-act=edit]', async () => { if (await receptionForm(m, x)) reload(ctx); });
  on(el, 'click', '[data-act=delete]', async () => {
    const reason = await promptDialog({ title: `Xóa lượt tiếp ${x.code}`, label: 'Lý do xóa', required: true, multiline: true, okText: 'Xóa' });
    if (reason === null) return;
    try { await api.del(`/citizen/receptions/${x.id}`, { reason }); toast('Đã xóa lượt tiếp', 'success'); ctx.navigate('/citizen/receptions'); } catch (e) { toastError(e); }
  });
  on(el, 'click', '[data-act=petition]', async () => {
    const r = await petitionForm(m, null, { fromReception: x });
    if (r && r.id) ctx.navigate(`/citizen/petitions/${r.id}`);
  });
}

// =====================================================================================================
// SỔ ĐƠN THƯ: BIỂU MẪU VÀO SỔ / SỬA
// =====================================================================================================
async function petitionForm(m, p = null, { fromReception = null } = {}) {
  const proj = await projectField(m);
  const hidden = p && p.identity_hidden;
  let people = null;
  let dupOf = p ? p.duplicate_of : null;
  const condFields = m.conditions.map((c) => ({ value: c.key, label: c.label, only: c.only }));
  const base = p ? {
    ...p, conditions: Object.entries(p.conditions || {}).filter(([, v]) => v).map(([k]) => k), categories: p.categories || [],
  } : {
    received_date: todayStr(), source: fromReception ? 'direct' : 'direct', petitioner_kind: 'individual', category: 'kien_nghi', complaint_round: 1,
    conditions: m.conditions.map((c) => c.key), create_task: m.create_task_default,
  };
  if (fromReception) {
    Object.assign(base, {
      received_date: fromReception.received_at.slice(0, 10), petitioner_kind: fromReception.is_group ? 'group' : 'individual', group_size: fromReception.group_size,
      category: m.labels.category[fromReception.category] ? fromReception.category : 'kien_nghi', field: fromReception.field, project_ref: fromReception.project_ref,
      project_name: fromReception.project_name, summary: fromReception.content, confidential: fromReception.confidential,
    });
  }
  const initialPeople = p ? p.petitioners : fromReception ? (fromReception.is_group && fromReception.representatives.length
    ? fromReception.representatives.map((x) => ({ ...x, is_representative: 1 }))
    : [{ full_name: fromReception.full_name, address: fromReception.address, id_number: fromReception.id_number, phone: fromReception.phone }]) : [];
  const fields = [
    { name: 's0', type: 'section', label: 'Tiếp nhận' },
    { name: 'received_date', label: 'Ngày nhận đơn', type: 'date', required: true, disabled: !!(p && p.status !== 'new') },
    { name: 'source', label: 'Nguồn tiếp nhận', type: 'select', options: optsOf(m.labels.source), required: true },
    { name: 'source_org', label: 'Cơ quan, tổ chức chuyển đến' },
    { name: 'source_doc_no', label: 'Số văn bản chuyển đơn' },
    { name: 'source_doc_date', label: 'Ngày văn bản chuyển đơn', type: 'date' },
    { name: 's1', type: 'section', label: 'Người đứng đơn' },
    { name: 'petitioner_kind', label: 'Người đứng đơn', type: 'select', options: optsOf(m.labels.petitioner_kind), required: true },
    { name: 'group_size', label: 'Số người đứng đơn', type: 'number', min: 1 },
    ...(hidden ? [{ name: 'hid', type: 'html', html: html`<div class="ct-hint warn">Danh tính người tố cáo được giữ bí mật; bạn không xem, không sửa được thông tin người đứng đơn.</div>` }] : [
      { name: 'people', type: 'html', html: html`<div data-people></div>` },
      { name: 'anonymous', label: 'Đơn không rõ họ tên', type: 'checkbox', checkLabel: 'Đơn nặc danh, không ghi họ tên người viết' },
    ]),
    { name: 's2', type: 'section', label: 'Nội dung, phân loại' },
    { name: 'category', label: 'Phân loại đơn', type: 'select', options: optsOf(m.labels.category), required: true, disabled: !!(p && p.status !== 'new') },
    { name: 'complaint_round', label: 'Lần khiếu nại', type: 'select', numeric: true, options: [{ value: 1, label: 'Khiếu nại lần đầu' }, { value: 2, label: 'Khiếu nại lần hai' }], disabled: !!(p && p.status !== 'new') },
    { name: 'decision_known_date', label: 'Ngày nhận, biết quyết định hoặc hành vi bị khiếu nại', type: 'date', help: 'Để tính thời hiệu khiếu nại' },
    { name: 'is_multi', label: 'Đơn nhiều nội dung', type: 'checkbox', checkLabel: 'Đơn có nhiều nội dung khác nhau (hướng dẫn tách theo Mẫu số 05 Thông tư 05/2021/TT-TTCP)' },
    { name: 'categories', label: 'Các nội dung của đơn', type: 'checks', options: optsOf(m.labels.category) },
    { name: 'confidential', label: 'Giữ bí mật danh tính', type: 'checkbox', checkLabel: 'Người gửi đơn yêu cầu giữ bí mật (đơn tố cáo luôn được giữ bí mật)' },
    { name: 'field', label: 'Lĩnh vực', type: 'select', options: m.fields.map((f) => ({ value: f, label: f })) },
    proj,
    { name: 'summary', label: 'Tóm tắt nội dung đơn', type: 'textarea', rows: 4, required: true, full: true },
    { name: 'dups', type: 'html', html: html`<div data-dups></div>` },
    { name: 's3', type: 'section', label: 'Điều kiện xử lý, thẩm quyền' },
    { name: 'conditions', label: 'Điều kiện xử lý đơn (Thông tư 05/2021/TT-TTCP)', type: 'checks', options: condFields },
    { name: 'authority', label: 'Thẩm quyền giải quyết', type: 'select', options: m.authorities, help: 'Mô hình chính quyền 2 cấp: không còn cấp huyện; khiếu nại quyết định của Chủ tịch UBND phường do Chủ tịch UBND phường giải quyết lần đầu, Chủ tịch UBND Thành phố giải quyết lần hai.' },
    { name: 'authority_org', label: 'Cơ quan, người có thẩm quyền' },
    { name: 'deadline', type: 'html', html: html`<div data-deadline></div>` },
    { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ...(p ? [] : [
      { name: 's4', type: 'section', label: 'Giao xử lý (có thể giao sau)' },
      { name: 'handler_id', label: 'Người xử lý', type: 'user' },
      { name: 'handler_dept_id', label: 'Phòng xử lý', type: 'department' },
      m.has_tasks ? { name: 'create_task', label: 'Tạo công việc', type: 'checkbox', checkLabel: 'Tạo công việc cho người xử lý (không ghi thông tin công dân vào công việc)' } : null,
    ].filter(Boolean)),
  ];
  let lastDupSig = ''; let lastDlSig = '';
  const checkDups = debounce(async (vals, f) => {
    const box = $('[data-dups]', f.container);
    if (!box || hidden) return;
    const list = people ? people.get() : [];
    const sig = JSON.stringify([list.map((x) => [x.full_name, x.id_number, x.address]), vals.summary, vals.category]);
    if (sig === lastDupSig) return;
    lastDupSig = sig;
    if (!list.length && !(vals.summary || '').trim()) { box.innerHTML = ''; return; }
    try {
      const dups = await api.post('/citizen/petitions/check-duplicates', { petitioners: list, summary: vals.summary, category: vals.category, exclude_id: p ? p.id : null });
      box.innerHTML = String(dups.length ? html`<div class="ct-hint warn"><b>Có thể trùng với đơn đã vào sổ</b> (gửi nhiều lần, trùng nội dung):
        ${dups.map((d) => html`<div class="ct-dup"><label class="check"><input type="radio" name="dup_pick" value="${d.id}" ${dupOf === d.id ? raw('checked') : ''}> <b>${d.code}</b></label>
          <span class="small">${fmtDate(d.received_date)}, ${L(m, 'category', d.category)}, ${L(m, 'status', d.status)}; ${d.reasons.join(', ').toLowerCase()}${d.similarity ? `; nội dung giống ${d.similarity}%` : ''}</span></div>`)}
        <label class="check small"><input type="radio" name="dup_pick" value="" ${!dupOf ? raw('checked') : ''}> Không trùng</label></div>` : '');
    } catch (e) { box.textContent = e.message; }
  }, 500);
  const preview = debounce(async (vals, f) => {
    const box = $('[data-deadline]', f.container);
    if (!box) return;
    const sig = `${vals.category}|${vals.complaint_round}|${vals.received_date}`;
    if (sig === lastDlSig) return;
    lastDlSig = sig;
    try {
      const d = await api.get('/citizen/deadline-preview', { category: vals.category, round: vals.complaint_round || 1, from: vals.received_date });
      box.innerHTML = String(html`<div class="ct-hint">${icon('clock', 'sm')} ${p ? 'Thời hạn' : 'Hạn xử lý ban đầu dự kiến'}: ${p ? '' : html`<b>${fmtDate(d.initial_due)}</b> `}(${d.initial_days} ${d.initial_unit === 'work' ? 'ngày làm việc' : 'ngày'} kể từ ngày nhận đơn); giải quyết ${d.resolve_days} ${d.resolve_unit === 'work' ? 'ngày làm việc' : 'ngày'} kể từ ngày thụ lý.<div class="small muted">${d.basis}</div></div>`);
    } catch (e) { box.textContent = e.message; }
  }, 300);
  return formModal({
    title: p ? `Sửa đơn ${p.code}` : fromReception ? `Vào sổ đơn từ lượt tiếp ${fromReception.code}` : 'Vào sổ đơn thư', size: 'lg', values: base, fields,
    submitText: p ? 'Lưu' : 'Vào sổ',
    onChange: (vals, f) => {
      const host = $('[data-people]', f.container);
      if (host && !people) people = peopleEditor(host, { list: initialPeople, withRep: true, onChange: () => checkDups(f.getValues(), f) });
      f.show('source_org', vals.source === 'transfer'); f.show('source_doc_no', vals.source === 'transfer'); f.show('source_doc_date', vals.source === 'transfer');
      f.show('group_size', vals.petitioner_kind !== 'individual');
      f.show('complaint_round', vals.category === 'khieu_nai'); f.show('decision_known_date', vals.category === 'khieu_nai');
      f.show('categories', !!vals.is_multi); f.show('confidential', vals.category !== 'to_cao');
      f.show('authority_org', !!vals.authority && vals.authority !== 'ban');
      // điều kiện "còn thời hiệu" chỉ áp dụng cho khiếu nại
      $$('input[name=conditions]', f.container).forEach((i) => { const c = condFields.find((x) => x.value === i.value); if (c && c.only) i.closest('label').style.display = c.only === vals.category ? '' : 'none'; });
      const pickDup = $('input[name=dup_pick]:checked', f.container);
      if (pickDup) dupOf = pickDup.value ? Number(pickDup.value) : null;
      checkDups(vals, f); preview(vals, f);
    },
    onSubmit: async (vals) => {
      const body = { ...vals, conditions: Object.fromEntries((vals.conditions || []).map((k) => [k, true])), is_multi: !!vals.is_multi, confidential: !!vals.confidential, anonymous: !!vals.anonymous };
      ['s0', 's1', 's2', 's3', 's4', 'people', 'dups', 'deadline', 'hid'].forEach((k) => delete body[k]);
      if (!hidden) body.petitioners = people ? people.get() : [];
      if (vals.category !== 'khieu_nai') { body.complaint_round = 1; body.decision_known_date = null; }
      body.duplicate_of = dupOf || null;
      if (vals.category === 'khieu_nai' && vals.decision_known_date) {
        const lim = new Date(parseDate(vals.decision_known_date)); lim.setDate(lim.getDate() + 90);
        if (parseDate(vals.received_date) > lim && (vals.conditions || []).includes('in_time')) toast('Lưu ý: ngày nhận đơn đã quá 90 ngày kể từ ngày biết quyết định, hành vi bị khiếu nại (Điều 9 Luật Khiếu nại).', 'warning', 8000);
      }
      if (p) {
        if (p.status !== 'new') { delete body.received_date; delete body.category; delete body.complaint_round; }
        await api.put(`/citizen/petitions/${p.id}`, body); toast('Đã lưu đơn', 'success'); return { id: p.id };
      }
      const r = fromReception ? await api.post(`/citizen/receptions/${fromReception.id}/petition`, body) : await api.post('/citizen/petitions', body);
      toast(`Đã vào sổ đơn ${r.code}${r.times_sent > 1 ? ` (gửi lần thứ ${r.times_sent})` : ''}`, 'success');
      return r;
    },
  });
}

// =====================================================================================================
// SỔ ĐƠN THƯ: DANH SÁCH, IN SỔ
// =====================================================================================================
const petFilterKeys = ['q', 'status', 'category', 'source', 'from', 'to', 'due', 'scope', 'dup', 'sort'];
async function petitionsPage(el, ctx) {
  loadCss(CSS);
  const m = await meta();
  const q = ctx.query;
  ctx.setTitle(m.perms.see_all ? 'Sổ đơn thư' : 'Đơn được giao xử lý');
  const page = Number(q.page) || 1;
  const d = await api.get('/citizen/petitions', { ...pick(q, petFilterKeys), page, size: 30 });
  const quick = [
    { key: 'open', label: 'Đang xử lý', patch: { status: 'open', due: '', scope: '' } },
    { key: 'soon', label: 'Sắp đến hạn', patch: { due: 'soon', status: '', scope: '', sort: 'due' } },
    { key: 'overdue', label: 'Quá hạn', patch: { due: 'overdue', status: '', scope: '', sort: 'due' } },
    { key: 'mine', label: 'Tôi xử lý', patch: { scope: 'mine', status: 'open', due: '' } },
    { key: 'closed', label: 'Đã kết thúc', patch: { status: 'closed', due: '', scope: '' } },
    { key: 'all', label: 'Tất cả', patch: { status: '', due: '', scope: '' } },
  ];
  const activeQuick = q.due || (q.scope === 'mine' ? 'mine' : (q.status === 'open' || q.status === 'closed' ? q.status : (!q.status ? 'all' : '')));
  const link = (patch) => `#/citizen/petitions${qs({ ...q, page: '', ...patch })}`;
  el.innerHTML = String(html`${shell(m, 'petitions')}
    ${tabs(quick.map((x) => ({ key: x.key, label: x.label, href: link(x.patch) })), activeQuick)}
    <div class="filters">
      <input type="search" placeholder="Tìm số vào sổ, mã tra cứu, họ tên, CCCD, nội dung…" value="${q.q || ''}" data-f="q">
      <select data-f="status">${opt('', 'Mọi trạng thái', q.status)}${opt('open', 'Đang xử lý (chưa kết thúc)', q.status)}${opt('closed', 'Đã kết thúc', q.status)}${Object.entries(m.labels.status).map(([k, l]) => opt(k, l, q.status))}</select>
      <select data-f="category">${opt('', 'Mọi loại đơn', q.category)}${Object.entries(m.labels.category).map(([k, l]) => opt(k, l, q.category))}</select>
      <select data-f="source">${opt('', 'Mọi nguồn', q.source)}${Object.entries(m.labels.source).map(([k, l]) => opt(k, l.split(' (')[0], q.source))}</select>
      <label class="small muted">Nhận từ <input type="date" data-f="from" value="${q.from || ''}"></label>
      <label class="small muted">đến <input type="date" data-f="to" value="${q.to || ''}"></label>
      <label class="check"><input type="checkbox" data-f="dup" ${q.dup === '1' ? raw('checked') : ''}> Đơn trùng, gửi nhiều lần</label>
      <span class="ml-auto"></span>
      <a class="btn sm" href="#/citizen/petitions/print${qs(pick(q, petFilterKeys))}">${icon('printer', 'sm')} In sổ</a>
      ${d.see_all ? html`<button class="btn sm" data-act="export">${icon('download', 'sm')} Xuất Excel</button>` : ''}
    </div>
    ${simpleTable([
    { label: 'Số vào sổ', render: (p) => html`<b class="nowrap">${p.code}</b>${p.times_sent > 1 ? html`<div>${badge(`Gửi lần ${p.times_sent}`, 'orange')}</div>` : ''}` },
    { label: 'Ngày nhận', render: (p) => html`<span class="nowrap">${fmtDate(p.received_date)}</span><div class="small muted">${L(m, 'source', p.source).split(' (')[0]}</div>` },
    { label: 'Người đứng đơn', render: (p) => (p.confidential && p.petitioner.startsWith('Người tố cáo') ? html`<span class="ct-secret">${p.petitioner}</span>` : html`<b>${p.petitioner}</b>`) },
    { label: 'Phân loại', render: (p) => html`${catLabel(m, p)}${p.is_multi ? html`<div class="small muted">Nhiều nội dung</div>` : ''}` },
    { label: 'Tóm tắt nội dung', render: (p) => html`<div class="small">${p.summary}</div>` },
    { label: 'Trạng thái', render: (p) => html`${statusB(m, p.status)}${p.closed_at && p.on_time === false ? html` ${badge('Quá hạn', 'red')}` : ''}` },
    { label: 'Hạn', render: (p) => dueCell(p.due, p.due_state) },
    { label: 'Người xử lý', render: (p) => html`<span class="small">${p.handler_name || ''}</span>` },
  ], d.items, { onRowAttr: (p) => `class="clickable" data-pid="${p.id}"`, emptyText: 'Không có đơn phù hợp' })}
    ${d.total > d.size ? pager({ page: d.page, size: d.size, total: d.total }) : html`<div class="small muted mt">${fmtNum(d.total)} đơn</div>`}`);
  bindShell(el, ctx, m);
  bindFilters(el, ctx);
  on(el, 'click', '[data-pid]', (e, t) => ctx.navigate(`/citizen/petitions/${t.dataset.pid}`));
  on(el, 'click', '[data-page]', (e, t) => ctx.setQuery({ page: t.dataset.page }));
  on(el, 'click', '[data-act=export]', () => exportXlsx('/citizen/petitions/export', pick(q, petFilterKeys)));
}

async function petitionsPrintPage(el, ctx) {
  loadCss(CSS);
  ctx.setTitle('In sổ theo dõi đơn thư');
  const m = await meta();
  const q = ctx.query;
  const d = await api.get('/citizen/petitions', { ...pick(q, petFilterKeys), page: 1, size: 1000 });
  const rows = d.items.slice().reverse();
  el.innerHTML = String(html`<div class="no-print">${pageHead({ crumbs: html`<a href="#/citizen/petitions">Sổ đơn thư</a>`, title: 'In sổ theo dõi đơn thư', sub: `${rows.length} đơn`, actions: html`<button class="btn primary" data-act="print">${icon('printer', 'sm')} In</button>` })}</div>
    <div class="print-sheet landscape ct-print">${sheetHead()}
      <div class="ct-sheet-title">SỔ THEO DÕI TIẾP NHẬN, XỬ LÝ ĐƠN THƯ</div>
      <p class="center" style="margin:0 0 10px"><i>${q.from || q.to ? `Đơn nhận từ ngày ${vnDate(q.from) || '…'} đến ngày ${vnDate(q.to) || '…'}` : ''}</i></p>
      <table class="ct-ledger"><thead><tr><th>STT</th><th>Số vào sổ</th><th>Ngày nhận</th><th>Người đứng đơn</th><th>Tóm tắt nội dung</th><th>Phân loại</th><th>Nguồn</th><th>Trạng thái, kết quả</th><th>Hạn</th><th>Người xử lý</th></tr></thead>
      <tbody>${rows.length ? rows.map((p, i) => html`<tr><td class="center">${i + 1}</td><td>${p.code}</td><td>${fmtDate(p.received_date)}</td><td>${p.petitioner}</td>
        <td>${p.summary}</td><td>${catLabel(m, p)}</td><td>${L(m, 'source', p.source).split(' (')[0]}</td>
        <td>${L(m, 'status', p.status)}${p.result_kind ? `: ${L(m, 'result', p.result_kind)}` : ''}${p.closed_at ? `, ${fmtDate(p.closed_at)}` : ''}</td><td>${vnDate(p.due)}</td><td>${p.handler_name || ''}</td></tr>`) : html`<tr><td colspan="10" class="center">Không có dữ liệu</td></tr>`}</tbody></table>
    </div>`);
  on(el, 'click', '[data-act=print]', () => window.print());
}

// =====================================================================================================
// CHI TIẾT ĐƠN, THAO TÁC XỬ LÝ
// =====================================================================================================
function actionDefs(m, p) {
  const doc = [{ name: 'doc_no', label: 'Số văn bản' }, { name: 'doc_date', label: 'Ngày văn bản', type: 'date', value: todayStr() }];
  const t = p.type_cfg || {};
  return {
    accept: { label: 'Thụ lý', icon: 'check', primary: true, title: 'Thụ lý giải quyết đơn', intro: `Hạn giải quyết: ${t.resolve_days} ${t.resolve_unit === 'work' ? 'ngày làm việc' : 'ngày'} kể từ ngày thụ lý${t.complex_days ? `; vụ việc phức tạp không quá ${t.complex_days} ngày` : ''}.`,
      fields: [{ name: 'accepted_date', label: 'Ngày thụ lý', type: 'date', value: todayStr(), required: true }, ...doc.map((f) => ({ ...f, label: `${f.label} thông báo thụ lý` })), { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }], doc: 'accept' },
    reject: { label: 'Không thụ lý', icon: 'x', title: 'Không thụ lý giải quyết',
      fields: [{ name: 'pick', label: 'Lý do thường gặp', type: 'select', options: m.not_accept_reasons.map((r) => ({ value: r, label: r })), placeholder: '— Chọn để điền nhanh —' },
        { name: 'reason', label: 'Lý do không thụ lý', type: 'textarea', rows: 3, required: true }, ...doc], doc: 'reject',
      onChange: (v, f) => { if (v.pick && v.pick !== f._lastPick) { f._lastPick = v.pick; f.setValue('reason', v.pick); } } },
    guide: { label: 'Hướng dẫn', icon: 'help', title: 'Hướng dẫn người gửi đơn (đơn không thuộc thẩm quyền)', intro: 'Việc hướng dẫn chỉ thực hiện một lần đối với đơn cùng nội dung (Thông tư 05/2021/TT-TTCP).',
      fields: [{ name: 'to_org', label: 'Cơ quan, người có thẩm quyền', required: true, value: p.authority_org || '' }, ...doc.map((f) => ({ ...f, label: `${f.label} phiếu hướng dẫn` })), { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }], doc: 'guide' },
    forward: { label: 'Chuyển đơn', icon: 'send', title: 'Chuyển đơn đến cơ quan có thẩm quyền', intro: p.category === 'to_cao' ? 'Tố cáo không thuộc thẩm quyền: chuyển trong 05 ngày làm việc kể từ ngày nhận và thông báo cho người tố cáo (Điều 24 Luật Tố cáo); giữ bí mật danh tính người tố cáo.' : '',
      fields: [{ name: 'to_org', label: 'Cơ quan nhận đơn chuyển', required: true, value: p.authority_org || '' }, ...doc.map((f) => ({ ...f, label: `${f.label} phiếu chuyển` })), { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }], doc: 'forward' },
    file: { label: 'Lưu đơn', icon: 'archive', title: 'Lưu đơn (không xử lý)', fields: [{ name: 'reason_code', label: 'Lý do', type: 'select', options: optsOf(m.labels.file_reason), required: true }, { name: 'reason', label: 'Ghi rõ', type: 'textarea', rows: 2 }] },
    return: { label: 'Trả đơn', icon: 'undo', title: 'Trả lại đơn, tài liệu cho người gửi', fields: [{ name: 'reason', label: 'Lý do trả đơn', type: 'textarea', rows: 3, required: true }, ...doc] },
    withdraw: { label: 'Rút đơn', icon: 'log-out', title: 'Ghi nhận rút đơn', intro: 'Việc rút đơn phải bằng đơn rút hoặc biên bản ghi nhận ý kiến có chữ ký hoặc điểm chỉ của người gửi đơn (Điều 10 Luật Khiếu nại, Điều 33 Luật Tố cáo, sđbs 2025).',
      fields: [{ name: 'partial', label: 'Phạm vi', type: 'checkbox', checkLabel: 'Chỉ rút một phần nội dung (phần còn lại tiếp tục giải quyết)' }, { name: 'date', label: 'Ngày rút', type: 'date', value: todayStr() }, { name: 'note', label: 'Nội dung rút, căn cứ (đơn rút, biên bản)', type: 'textarea', rows: 3, required: true }] },
    suspend: { label: 'Tạm đình chỉ', icon: 'clock', title: 'Tạm đình chỉ giải quyết', intro: 'Thời gian tạm đình chỉ không tính vào thời hạn giải quyết (Điều 11a Luật Khiếu nại, Điều 34 Luật Tố cáo).',
      fields: [{ name: 'date', label: 'Từ ngày', type: 'date', value: todayStr() }, { name: 'reason', label: 'Lý do tạm đình chỉ', type: 'textarea', rows: 3, required: true }, ...doc.map((f) => ({ ...f, label: `${f.label} quyết định` }))] },
    resume: { label: 'Tiếp tục giải quyết', icon: 'refresh', primary: true, title: 'Tiếp tục giải quyết', fields: [{ name: 'date', label: 'Ngày tiếp tục', type: 'date', value: todayStr() }, { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }] },
    terminate: { label: 'Đình chỉ', icon: 'x', danger: true, title: 'Đình chỉ giải quyết', fields: [{ name: 'reason', label: 'Lý do đình chỉ', type: 'textarea', rows: 3, required: true }, ...doc.map((f) => ({ ...f, label: `${f.label} quyết định` }))] },
    extend: { label: 'Gia hạn', icon: 'clock', title: 'Gia hạn giải quyết',
      intro: Number(t.complex_days) > Number(t.resolve_days) && !p.is_complex ? `Vụ việc phức tạp: thời hạn giải quyết không quá ${t.complex_days} ngày kể từ ngày thụ lý.` : (Number(t.ext_max) > (p.ext_count || 0) ? `Gia hạn lần ${(p.ext_count || 0) + 1}/${t.ext_max}, mỗi lần không quá ${t.ext_days} ngày.` : 'Đã hết số lần gia hạn theo cấu hình.'),
      fields: [{ name: 'reason', label: 'Lý do gia hạn', type: 'textarea', rows: 3, required: true }, ...doc.map((f) => ({ ...f, label: `${f.label} gia hạn` }))] },
    extend_initial: { label: 'Kéo dài hạn xử lý ban đầu', icon: 'clock', title: 'Kéo dài thời hạn xử lý ban đầu', intro: `Áp dụng khi phải kiểm tra, xác minh tại nhiều địa điểm (tối đa ${t.initial_max_days} ${t.initial_unit === 'work' ? 'ngày làm việc' : 'ngày'}).`,
      fields: [{ name: 'reason', label: 'Lý do', type: 'textarea', rows: 2, required: true }] },
    resolve: { label: 'Ghi kết quả giải quyết', icon: 'check-square', primary: true, title: 'Kết quả giải quyết',
      fields: [{ name: 'result_kind', label: 'Kết quả', type: 'select', required: true, options: (m.labels.result_for[p.category] || []).map((k) => ({ value: k, label: m.labels.result[k] })) },
        { name: 'doc_no', label: p.category === 'khieu_nai' ? 'Số quyết định giải quyết khiếu nại' : p.category === 'to_cao' ? 'Số kết luận nội dung tố cáo' : 'Số văn bản trả lời', required: ['khieu_nai', 'to_cao'].includes(p.category) },
        { name: 'doc_date', label: 'Ngày ban hành', type: 'date', value: todayStr() }, { name: 'date', label: 'Ngày hoàn thành', type: 'date', value: todayStr() },
        { name: 'summary', label: 'Tóm tắt kết quả', type: 'textarea', rows: 3 }] },
    set_due: { label: 'Điều chỉnh hạn', icon: 'edit', title: 'Điều chỉnh hạn (quản lý)', fields: [{ name: 'due', label: 'Hạn mới', type: 'date', required: true, value: p.due }, { name: 'reason', label: 'Lý do điều chỉnh', type: 'textarea', rows: 2, required: true }] },
    reopen: { label: 'Mở lại', icon: 'undo', title: 'Mở lại đơn đã kết thúc', fields: [{ name: 'reason', label: 'Lý do mở lại', type: 'textarea', rows: 2, required: true }] },
    note: { label: 'Ghi chú tiến độ', icon: 'message', title: 'Ghi chú tiến độ xử lý', fields: [{ name: 'text', label: 'Nội dung', type: 'textarea', rows: 3, required: true }] },
  };
}
function availableActions(p) {
  const c = p.can;
  const list = [];
  if (c.decide) {
    if (p.status === 'new') {
      list.push('accept', 'reject', 'guide', 'forward', 'file', 'return');
      const t = p.type_cfg || {};
      if (!p.initial_extended && Number(t.initial_max_days) > Number(t.initial_days)) list.push('extend_initial');
      list.push('withdraw', 'terminate');
    } else if (p.status === 'processing') list.push('extend', 'suspend', 'withdraw', 'return', 'terminate');
    else if (p.status === 'suspended') list.push('resume', 'withdraw', 'terminate');
  }
  if (c.work && p.status === 'processing') list.unshift('resolve');
  if (c.work && OPEN.includes(p.status)) list.push('note');
  if (c.manage && ['new', 'processing'].includes(p.status)) list.push('set_due');
  if (c.manage && !OPEN.includes(p.status)) list.push('reopen');
  return list;
}
async function runAction(m, p, act, ctx) {
  const def = actionDefs(m, p)[act];
  const res = await formModal({
    title: `${def.title}: đơn ${p.code}`, size: '', fields: def.fields, submitText: def.label,
    intro: def.intro ? html`<div class="ct-hint">${def.intro}</div>` : '', onChange: def.onChange,
    onSubmit: async (vals) => {
      const body = { ...vals }; delete body.pick;
      const r = await api.post(`/citizen/petitions/${p.id}/action/${act}`, body);
      toast(`Đã ${(m.labels.action[act] || def.label).toLowerCase()}`, 'success');
      return { ...r, body };
    },
  });
  if (!res) return;
  if (def.doc && m.perms) {
    const go = await confirmDialog(`Lập ${m.labels.template_kind[def.doc].split(' (')[0].toLowerCase()} cho đơn ${p.code} ngay?`, { okText: 'Lập văn bản', cancelText: 'Để sau' });
    if (go) { const fresh = await api.get(`/citizen/petitions/${p.id}`); await docDialog(m, fresh, ctx, def.doc, { doc_no: res.body.doc_no, doc_date: res.body.doc_date, to_org: res.body.to_org, reason: res.body.reason }); return; }
  }
  reload(ctx);
}
async function assignDialog(m, p) {
  return formModal({
    title: `Giao xử lý đơn ${p.code}`, values: { handler_id: p.handler_id, handler_dept_id: p.handler_dept_id, create_task: m.create_task_default && m.has_tasks, due_date: p.due },
    intro: html`<div class="ct-hint">Người được giao xem được nội dung đơn để xử lý${p.category === 'to_cao' ? ' (danh tính người tố cáo vẫn được giữ bí mật nếu người được giao không có quyền đặc biệt)' : ''}. Công việc tạo ra không chứa thông tin công dân.</div>`,
    fields: [
      { name: 'handler_id', label: 'Người xử lý', type: 'user', required: true },
      { name: 'handler_dept_id', label: 'Phòng xử lý', type: 'department' },
      m.has_tasks ? { name: 'create_task', label: 'Công việc', type: 'checkbox', checkLabel: 'Tạo công việc cho người xử lý' } : null,
      m.has_tasks ? { name: 'due_date', label: 'Hạn công việc', type: 'date' } : null,
      { name: 'note', label: 'Ý kiến giao việc', type: 'textarea', rows: 2 },
    ].filter(Boolean),
    submitText: 'Giao xử lý',
    onSubmit: async (v) => { const r = await api.post(`/citizen/petitions/${p.id}/assign`, { ...v, create_task: !!v.create_task }); toast('Đã giao xử lý', 'success'); return r; },
  });
}
async function deliveryDialog(m, p, d = null) {
  const first = (p.petitioners || [])[0];
  return formModal({
    title: d ? 'Sửa thông tin tống đạt' : `Tống đạt văn bản: đơn ${p.code}`, size: 'lg',
    values: d || { doc_kind: p.status === 'resolved' ? 'decision' : 'accept', method: 'direct', status: 'done', delivered_date: todayStr(), recipient: first && !first.hidden ? first.full_name : '' },
    intro: html`<div class="ct-hint">Trình tự tống đạt: trực tiếp (biên bản giao nhận), qua bưu điện (phiếu báo phát), niêm yết (biên bản niêm yết). Đính kèm biên bản, phiếu báo phát ở mục Tệp đính kèm.</div>`,
    fields: [
      { name: 'doc_kind', label: 'Văn bản tống đạt', type: 'select', options: optsOf(m.labels.doc_kind), required: true },
      { name: 'doc_no', label: 'Số văn bản' }, { name: 'doc_date', label: 'Ngày văn bản', type: 'date' },
      { name: 'method', label: 'Hình thức', type: 'select', options: optsOf(m.labels.delivery_method), required: true },
      { name: 'status', label: 'Tình trạng', type: 'select', options: optsOf(m.labels.delivery_status), required: true },
      { name: 'delivered_date', label: 'Ngày tống đạt', type: 'date' },
      p.identity_hidden ? null : { name: 'recipient', label: 'Người nhận' },
      { name: 'tracking_no', label: 'Mã bưu gửi' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ].filter(Boolean),
    onChange: (v, f) => f.show('tracking_no', v.method === 'post'),
    onSubmit: async (v) => {
      if (d) await api.put(`/citizen/deliveries/${d.id}`, v); else await api.post(`/citizen/petitions/${p.id}/deliveries`, v);
      toast('Đã ghi nhận tống đạt', 'success'); return true;
    },
  });
}
async function followupDialog(m, p) {
  return formModal({
    title: `Theo dõi sau giải quyết: đơn ${p.code}`, values: { kind: p.category === 'to_cao' ? 'denounce_again' : 'complaint2', date: todayStr() },
    fields: [
      { name: 'kind', label: 'Loại', type: 'select', options: optsOf(m.labels.followup_kind), required: true },
      { name: 'date', label: 'Ngày', type: 'date', required: true },
      { name: 'org', label: 'Cơ quan giải quyết tiếp, Tòa án thụ lý' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      m.perms.can_receive && !p.next ? { name: 'create_new', label: 'Vào sổ đơn mới', type: 'checkbox', checkLabel: 'Vào sổ đơn khiếu nại lần hai, tố cáo tiếp gửi đến Ban (sao chép người đứng đơn)' } : null,
    ].filter(Boolean),
    onChange: (v, f) => f.show('create_new', ['complaint2', 'denounce_again'].includes(v.kind)),
    onSubmit: async (v) => { const r = await api.post(`/citizen/petitions/${p.id}/followups`, { ...v, create_new: !!v.create_new }); toast(r.next ? `Đã vào sổ đơn ${r.next.code}` : 'Đã ghi nhận', 'success'); return r; },
  });
}
async function docDialog(m, p, ctx, kind = null, preset = {}) {
  const tpl = await api.get('/citizen/templates');
  const has = new Set(tpl.items.map((t) => t.code));
  const k0 = kind || (p.status === 'new' ? 'accept' : p.status === 'guided' ? 'guide' : p.status === 'forwarded' ? 'forward' : p.status === 'not_accepted' ? 'reject' : 'accept');
  const r = await formModal({
    title: `Lập văn bản: đơn ${p.code}`, submitText: 'Tiếp tục',
    values: { kind: k0, doc_date: todayStr(), to_org: p.close_to_org || p.authority_org || '', reason: p.close_reason || '', use_docx: has.has(k0), ...Object.fromEntries(Object.entries(preset).filter(([, v]) => v)) },
    intro: html`<div class="ct-hint">Mẫu in mặc định theo thể thức Nghị định 30/2020/NĐ-CP. Nếu quản trị đã tải mẫu Word cho loại văn bản, có thể tải tệp .docx đã điền sẵn để chỉnh sửa, trình ký.</div>`,
    fields: [
      { name: 'kind', label: 'Loại văn bản', type: 'select', options: optsOf(m.labels.template_kind), required: true },
      { name: 'doc_no', label: 'Số, ký hiệu', placeholder: 'VD: 15/TB-BQLDA' },
      { name: 'doc_date', label: 'Ngày ban hành', type: 'date' },
      { name: 'to_org', label: 'Cơ quan có thẩm quyền (hướng dẫn, chuyển đơn)' },
      { name: 'reason', label: 'Lý do không thụ lý', type: 'textarea', rows: 2 },
      { name: 'signer_name', label: 'Người ký (để trống: theo cấu hình)' },
      { name: 'use_docx', label: 'Định dạng', type: 'checkbox', checkLabel: 'Tải tệp Word (.docx) theo mẫu đã tải lên' },
    ],
    onChange: (v, f) => {
      f.show('to_org', ['guide', 'forward'].includes(v.kind)); f.show('reason', v.kind === 'reject'); f.show('use_docx', has.has(v.kind));
    },
  });
  if (!r) { reload(ctx); return; }
  const query = { doc_no: r.doc_no, doc_date: r.doc_date, to_org: ['guide', 'forward'].includes(r.kind) ? r.to_org : '', reason: r.kind === 'reject' ? r.reason : '', signer_name: r.signer_name };
  if (r.use_docx && has.has(r.kind)) { await fetchDownload(`/api/citizen/petitions/${p.id}/docx/${r.kind}${qs(query)}`, `${r.kind}-${p.code}.docx`); reload(ctx); return; }
  ctx.navigate(`/citizen/petitions/${p.id}/print/${r.kind}${qs(query)}`);
}

async function petitionDetailPage(el, ctx) {
  loadCss(CSS);
  const m = await meta();
  const p = await api.get(`/citizen/petitions/${ctx.params.id}`);
  ctx.setTitle(`Đơn ${p.code}`);
  const c = p.can;
  const defs = actionDefs(m, p);
  const acts = availableActions(p);
  const row = (k, v) => (v || v === 0 ? html`<div class="k">${k}</div><div>${v}</div>` : '');
  const t = p.type_cfg || {};
  const conds = m.conditions.filter((x) => !x.only || x.only === p.category);
  el.innerHTML = String(html`${shell(m, 'petitions')}
    ${pageHead({
    crumbs: html`<a href="#/citizen/petitions">${m.perms.see_all ? 'Sổ đơn thư' : 'Đơn được giao'}</a>`,
    title: html`Đơn ${p.code} ${statusB(m, p.status)}`, sub: `${catLabel(m, p)}, nhận ngày ${fmtDate(p.received_date)}${p.times_sent > 1 ? `, gửi lần thứ ${p.times_sent}` : ''}`,
    actions: html`${c.documents ? html`<button class="btn" data-act="doc">${icon('printer', 'sm')} Lập văn bản</button>` : ''}
      ${c.edit ? html`<button class="btn" data-act="edit">${icon('edit', 'sm')} Sửa</button>` : ''}
      ${c.manage ? html`<button class="btn danger" data-act="delete">${icon('trash', 'sm')} Xóa</button>` : ''}`,
  })}
    <div class="grid side"><div>
      <div class="card"><div class="card-head"><h3>Thông tin đơn</h3></div><div class="card-body"><div class="detail-grid">
        ${row('Nguồn tiếp nhận', html`${L(m, 'source', p.source)}${p.source_org ? html`<div>${p.source_org}${p.source_doc_no ? `, văn bản số ${p.source_doc_no}` : ''}${p.source_doc_date ? ` ngày ${fmtDate(p.source_doc_date)}` : ''}</div>` : ''}${p.reception ? html`<div>Từ lượt tiếp <a href="#/citizen/receptions/${p.reception.id}">${p.reception.code}</a></div>` : ''}`)}
        ${row('Người đứng đơn', html`${L(m, 'petitioner_kind', p.petitioner_kind)}${p.group_size ? `, ${p.group_size} người` : ''}${p.anonymous ? ', không rõ họ tên' : ''}
          ${p.identity_hidden ? html`<div class="ct-secret">${p.petitioner}</div>` : html`${p.petitioners.map((x) => html`<div><b>${x.full_name}</b>${x.is_representative ? html` ${badge('Đại diện', 'blue')}` : ''}${x.id_number ? `, CCCD ${x.id_number}` : ''}${x.address ? `, ${x.address}` : ''}${x.phone ? `, ĐT ${x.phone}` : ''}</div>`)}`}`)}
        ${p.confidential ? row('Bảo mật', html`${badge('Giữ bí mật danh tính người gửi đơn', 'violet')}`) : ''}
        ${row('Phân loại', html`${catLabel(m, p)}${p.is_multi ? html`<div>Đơn nhiều nội dung: ${p.categories.map((k) => L(m, 'category', k)).join(', ')}</div>` : ''}`)}
        ${row('Lĩnh vực', p.field)}${row('Dự án liên quan', p.project_name)}
        ${row('Tóm tắt nội dung', html`<div class="pre">${p.summary}</div>`)}
        ${p.category === 'khieu_nai' && p.decision_known_date ? row('Ngày biết quyết định, hành vi bị khiếu nại', fmtDate(p.decision_known_date)) : ''}
        ${row('Điều kiện xử lý', html`${p.eligible ? badge('Đủ điều kiện xử lý', 'green') : badge('Không đủ điều kiện xử lý', 'red')}
          ${conds.map((x) => html`<div class="ct-cond ${p.conditions[x.key] ? '' : 'no'}">${icon(p.conditions[x.key] ? 'check' : 'x', 'sm')} ${x.label}</div>`)}`)}
        ${row('Thẩm quyền', html`${p.authority_label}${p.authority_org ? html`<div>${p.authority_org}</div>` : ''}`)}
        ${p.duplicate ? row('Trùng với đơn', p.duplicate.can_view ? html`<a href="#/citizen/petitions/${p.duplicate.id}">${p.duplicate.code}</a> (${L(m, 'status', p.duplicate.status)})` : p.duplicate.code) : ''}
        ${p.duplicated_by.length ? row('Đơn gửi lại', html`${p.duplicated_by.map((x) => html`<a href="#/citizen/petitions/${x.id}">${x.code}</a> `)}`) : ''}
        ${p.prev ? row('Đơn trước', p.prev.can_view ? html`<a href="#/citizen/petitions/${p.prev.id}">${p.prev.code}</a>` : p.prev.code) : ''}
        ${p.next ? row('Đơn tiếp theo', p.next.can_view ? html`<a href="#/citizen/petitions/${p.next.id}">${p.next.code}</a>` : p.next.code) : ''}
        ${row('Ghi chú', p.note)}
        ${row('Người vào sổ', `${p.created_by_name}, ${fmtDateTime(p.created_at)}`)}
      </div></div></div>

      ${p.status === 'resolved' || p.close_reason || p.close_to_org ? html`<div class="card mt"><div class="card-head"><h3>Kết quả xử lý</h3></div><div class="card-body"><div class="detail-grid">
        ${row('Kết thúc', p.closed_at ? `${L(m, 'status', p.status)} ngày ${fmtDate(p.closed_at)}` : '')}
        ${p.closed_at && p.on_time !== null ? row('Thời hạn', p.on_time ? badge('Đúng hạn', 'green') : badge(`Quá hạn (hạn ${fmtDate(p.closed_due)})`, 'red')) : ''}
        ${row('Kết quả giải quyết', p.result_kind ? html`<b>${L(m, 'result', p.result_kind)}</b>` : '')}
        ${row('Quyết định, văn bản', [p.result_doc_no || p.close_doc_no, (p.result_doc_date || p.close_doc_date) ? `ngày ${fmtDate(p.result_doc_date || p.close_doc_date)}` : ''].filter(Boolean).join(' '))}
        ${row('Cơ quan có thẩm quyền', p.close_to_org)}${row('Lý do', p.close_reason)}${row('Tóm tắt kết quả', p.result_summary)}
      </div></div></div>` : ''}

      <div class="card mt"><div class="card-head"><h3>Tống đạt văn bản</h3>${c.work ? html`<button class="btn sm" data-act="delivery">${icon('plus', 'sm')} Ghi nhận tống đạt</button>` : ''}</div>
        ${simpleTable([
    { label: 'Văn bản', render: (d) => html`${L(m, 'doc_kind', d.doc_kind)}${d.doc_no ? html`<div class="small">Số ${d.doc_no}${d.doc_date ? `, ${fmtDate(d.doc_date)}` : ''}</div>` : ''}` },
    { label: 'Hình thức', render: (d) => html`${L(m, 'delivery_method', d.method).split(' (')[0]}${d.tracking_no ? html`<div class="small">Mã bưu gửi ${d.tracking_no}</div>` : ''}` },
    { label: 'Tình trạng', render: (d) => badge(L(m, 'delivery_status', d.status), d.status === 'done' ? 'green' : d.status === 'returned' ? 'red' : 'orange') },
    { label: 'Ngày', render: (d) => vnDate(d.delivered_date) },
    { label: 'Người nhận', render: (d) => d.recipient || '' },
    { label: '', cls: 'nowrap', render: (d) => (c.work ? html`<button class="btn xs ghost" data-dedit="${d.id}" title="Sửa" aria-label="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-ddel="${d.id}" title="Xóa" aria-label="Xóa">${icon('trash', 'sm')}</button>` : '') },
  ], p.deliveries, { emptyText: 'Chưa có văn bản được tống đạt' })}
      </div>

      ${p.followups.length || (!OPEN.includes(p.status) && c.work) ? html`<div class="card mt"><div class="card-head"><h3>Khiếu nại tiếp, tố cáo tiếp, khởi kiện</h3>${c.work ? html`<button class="btn sm" data-act="followup">${icon('plus', 'sm')} Ghi nhận</button>` : ''}</div>
        ${simpleTable([
    { label: 'Loại', render: (f) => L(m, 'followup_kind', f.kind) }, { label: 'Ngày', render: (f) => fmtDate(f.date) },
    { label: 'Cơ quan', render: (f) => f.org || '' }, { label: 'Ghi chú', render: (f) => f.note || '' },
  ], p.followups, { emptyText: 'Chưa ghi nhận' })}</div>` : ''}

      <div class="card mt"><div class="card-body" data-files></div></div>
      <div class="card mt"><div class="card-head"><h3>Lịch sử xử lý</h3></div><div class="card-body">${historyTimeline(p.history)}</div></div>
    </div>

    <div>
      <div class="card"><div class="card-body"><div class="detail-grid">
        ${row('Trạng thái', statusB(m, p.status))}
        ${p.due ? row(p.status === 'new' ? 'Hạn xử lý ban đầu' : 'Hạn giải quyết', dueCell(p.due, p.due_state)) : ''}
        ${p.status === 'suspended' ? row('Tạm đình chỉ từ', fmtDate(p.suspended_at)) : ''}
        ${row('Ngày thụ lý', vnDate(p.accepted_date))}
        ${p.accept_doc_no ? row('Thông báo thụ lý', `${p.accept_doc_no}${p.accept_doc_date ? `, ${fmtDate(p.accept_doc_date)}` : ''}`) : ''}
        ${p.is_complex ? row('Vụ việc', 'Phức tạp (đã kéo dài thời hạn)') : ''}${p.ext_count ? row('Số lần gia hạn', p.ext_count) : ''}
        ${p.suspended_days ? row('Thời gian tạm đình chỉ', `${p.suspended_days} ngày`) : ''}
        ${row('Người xử lý', p.handler_name ? html`${p.handler_name}${p.handler_dept_name ? html`<div class="small muted">${p.handler_dept_name}</div>` : ''}` : html`<span class="muted">Chưa giao</span>`)}
        ${p.task ? row('Công việc', html`<a href="#/tasks/${p.task.id}">Công việc #${p.task.id}</a>`) : ''}
        ${p.workflow_job ? row('Phiếu quy trình', html`<a href="#/workflow/jobs/${p.workflow_job.id}">${p.workflow_job.code}</a>`) : ''}
        ${p.lookup_code ? row('Mã tra cứu', html`<span class="ct-lookup">${p.lookup_code}</span>${m.public_lookup ? '' : html`<div class="small muted">Chức năng tra cứu công khai đang tắt</div>`}`) : ''}
      </div>
      <div class="small muted mt">${t.label}: ${t.basis}</div></div></div>

      ${acts.length || c.assign || c.workflow ? html`<div class="card mt"><div class="card-head"><h3>Xử lý</h3></div><div class="card-body"><div class="ct-actions">
        ${acts.map((a) => html`<button class="btn sm ${defs[a].primary ? 'primary' : ''} ${defs[a].danger ? 'danger' : ''}" data-run="${a}">${icon(defs[a].icon, 'sm')} ${defs[a].label}</button>`)}
        ${c.assign && OPEN.includes(p.status) ? html`<button class="btn sm" data-act="assign">${icon('user-check', 'sm')} Giao xử lý</button>` : ''}
        ${c.workflow && m.has_workflow && OPEN.includes(p.status) ? html`<button class="btn sm" data-act="workflow">${icon('workflow', 'sm')} Tạo phiếu quy trình 3A/3B</button>` : ''}
        ${!OPEN.includes(p.status) && c.work ? html`<button class="btn sm" data-act="followup">${icon('flag', 'sm')} Khiếu nại tiếp, khởi kiện</button>` : ''}
      </div></div></div>` : ''}
    </div></div>`);
  bindShell(el, ctx, m);
  mountFiles($('[data-files]', el), { kind: 'petitions', id: p.id, files: p.files, hidden: p.files_hidden, canUpload: c.work || c.receive, onChange: () => reload(ctx) });
  on(el, 'click', '[data-run]', (e, t2) => runAction(m, p, t2.dataset.run, ctx));
  on(el, 'click', '[data-act=edit]', async () => { if (await petitionForm(m, p)) reload(ctx); });
  on(el, 'click', '[data-act=assign]', async () => { if (await assignDialog(m, p)) reload(ctx); });
  on(el, 'click', '[data-act=delivery]', async () => { if (await deliveryDialog(m, p)) reload(ctx); });
  on(el, 'click', '[data-dedit]', async (e, t2) => { if (await deliveryDialog(m, p, p.deliveries.find((d) => d.id === Number(t2.dataset.dedit)))) reload(ctx); });
  on(el, 'click', '[data-ddel]', async (e, t2) => {
    if (!(await confirmDialog('Xóa bản ghi tống đạt này?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/citizen/deliveries/${t2.dataset.ddel}`); toast('Đã xóa', 'success'); reload(ctx); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=followup]', async () => { const r = await followupDialog(m, p); if (r && r.next) ctx.navigate(`/citizen/petitions/${r.next.id}`); else if (r) reload(ctx); });
  on(el, 'click', '[data-act=doc]', () => docDialog(m, p, ctx));
  on(el, 'click', '[data-act=workflow]', async () => {
    const r = await formModal({
      title: 'Tạo phiếu quy trình', submitText: 'Tạo phiếu', values: { template: '3B' },
      intro: html`<div class="ct-hint">Phiếu quy trình chỉ ghi số vào sổ, ngày nhận, phân loại; không chép họ tên, địa chỉ, nội dung đơn sang phân hệ Quy trình.</div>`,
      fields: [{ name: 'template', label: 'Quy trình', type: 'radio', required: true, options: [{ value: '3A', label: '3A. Tiếp nhận, phân loại và giải quyết đơn kiến nghị, phản ánh' }, { value: '3B', label: '3B. Tiếp nhận, phân loại, giải quyết và trả lời đơn (có tống đạt văn bản trả lời)' }] }],
      onSubmit: async (v) => api.post(`/citizen/petitions/${p.id}/workflow`, v),
    });
    if (r) { toast(`Đã tạo phiếu ${r.code}`, 'success'); reload(ctx); }
  });
  on(el, 'click', '[data-act=delete]', async () => {
    const reason = await promptDialog({ title: `Xóa đơn ${p.code} khỏi sổ`, label: 'Lý do xóa (vào sổ nhầm, trùng bản ghi…)', required: true, multiline: true, okText: 'Xóa' });
    if (reason === null) return;
    try { await api.del(`/citizen/petitions/${p.id}`, { reason }); toast('Đã xóa đơn khỏi sổ', 'success'); ctx.navigate('/citizen/petitions'); } catch (e) { toastError(e); }
  });
}

// =====================================================================================================
// IN VĂN BẢN MẪU (mặc định, thể thức Nghị định 30/2020/NĐ-CP)
// =====================================================================================================
function docBody(v) {
  const kind = v._kind;
  const P = (s) => html`<p>${s}</p>`;
  const multi = v._multi ? P(`Đơn của ông (bà) có nhiều nội dung khác nhau${v._categories.length ? ` (${v._categories.join(', ').toLowerCase()})` : ''}; đề nghị ông (bà) tách riêng từng nội dung và gửi đến cơ quan, tổ chức, đơn vị, cá nhân có thẩm quyền giải quyết theo quy định của pháp luật.`) : '';
  const recvDon = `Ngày ${v.ngay_nhan_don}, ${v.ten_co_quan_thuong} nhận được đơn ${v.loai_don_thuong} của ông (bà) ${v.nguoi_dung_don}${v.dia_chi_nguoi_dung_don ? `, địa chỉ: ${v.dia_chi_nguoi_dung_don}` : ''} (số vào sổ ${v.ma_don})${v.co_quan_chuyen_den ? `, do ${v.co_quan_chuyen_den} chuyển đến${v.so_van_ban_chuyen_den ? ` theo văn bản số ${v.so_van_ban_chuyen_den}` : ''}` : ''}.`;
  switch (kind) {
    case 'guide': return {
      title: 'PHIẾU HƯỚNG DẪN', sub: '', to: `Ông (bà) ${v.nguoi_dung_don}`,
      body: html`${P(recvDon)}${P(`Nội dung đơn: ${v.noi_dung}`)}
        ${v._multi ? multi : P(`Sau khi xem xét nội dung đơn, căn cứ quy định của pháp luật, nội dung đơn không thuộc thẩm quyền giải quyết của ${v.ten_co_quan_thuong}. Đề nghị ông (bà) gửi đơn đến ${v.co_quan_tham_quyen || '…………………………'} để được xem xét, giải quyết theo quy định của pháp luật.`)}`,
      recv: ['Như trên;', 'Lưu: VT, HCTH.'],
    };
    case 'forward': return {
      title: 'PHIẾU CHUYỂN ĐƠN', sub: '', to: v.co_quan_tham_quyen || '…………………………',
      body: html`${P(recvDon)}${P(`Nội dung đơn: ${v.noi_dung}`)}
        ${P(`Căn cứ quy định của pháp luật, ${v.ten_co_quan_thuong} chuyển đơn đến ${v.co_quan_tham_quyen || '…………………………'} để xem xét, giải quyết theo thẩm quyền và thông báo kết quả cho người gửi đơn theo quy định.`)}
        ${v._category === 'to_cao' ? P('Đề nghị cơ quan tiếp nhận giữ bí mật họ tên, địa chỉ, bút tích và các thông tin cá nhân khác của người tố cáo theo quy định của Luật Tố cáo.') : ''}
        ${P('Kèm theo: đơn và tài liệu có liên quan (nếu có).')}`,
      recv: ['Như trên;', v._category === 'to_cao' ? 'Người tố cáo (để biết);' : 'Người gửi đơn (để biết);', 'Lưu: VT, HCTH.'],
    };
    case 'accept': return {
      title: 'THÔNG BÁO', sub: `Về việc thụ lý giải quyết ${v._category === 'khieu_nai' ? (v._round === 2 ? 'khiếu nại lần hai' : 'khiếu nại') : v._category === 'to_cao' ? 'tố cáo' : `đơn ${v.loai_don_thuong}`}`, to: `Ông (bà) ${v.nguoi_dung_don}`,
      body: html`${P(recvDon)}${P(`Nội dung đơn: ${v.noi_dung}`)}
        ${P(`Xét thấy đơn đủ điều kiện thụ lý và thuộc thẩm quyền giải quyết, ${v.ten_co_quan_thuong} thông báo đã thụ lý giải quyết đơn của ông (bà) kể từ ngày ${v.ngay_thu_ly}. Thời hạn giải quyết: ${v.thoi_han_giai_quyet} (dự kiến đến ngày ${v.han_giai_quyet}).`)}
        ${v.ma_tra_cuu ? P(`Ông (bà) có thể tra cứu tình trạng giải quyết đơn bằng mã tra cứu: ${v.ma_tra_cuu}.`) : ''}
        ${P(`${v.ten_co_quan_thuong} thông báo để ông (bà) biết./.`)}`,
      recv: ['Như trên;', 'Cơ quan, đơn vị chuyển đơn (nếu có);', 'Lưu: VT, HCTH.'],
    };
    case 'reject': return {
      title: 'THÔNG BÁO', sub: `Về việc không thụ lý giải quyết ${v._category === 'khieu_nai' ? 'khiếu nại' : v._category === 'to_cao' ? 'tố cáo' : `đơn ${v.loai_don_thuong}`}`, to: `Ông (bà) ${v.nguoi_dung_don}`,
      body: html`${P(recvDon)}${P(`Nội dung đơn: ${v.noi_dung}`)}
        ${P(`Qua xem xét, đơn của ông (bà) không đủ điều kiện thụ lý giải quyết với lý do: ${v.ly_do || '…………………………'}.`)}
        ${P(`Căn cứ quy định của pháp luật, ${v.ten_co_quan_thuong} thông báo không thụ lý giải quyết đơn của ông (bà)./.`)}`,
      recv: ['Như trên;', 'Cơ quan, đơn vị chuyển đơn (nếu có);', 'Lưu: VT, HCTH.'],
    };
    default: return null;
  }
}
async function docPrintPage(el, ctx) {
  loadCss(CSS);
  const m = await meta();
  const kind = ctx.params.kind;
  const d = await api.get(`/citizen/petitions/${ctx.params.id}/docdata/${kind}`, ctx.query);
  const v = d.vars;
  const b = docBody(v);
  ctx.setTitle(`${m.labels.template_kind[kind] || 'Văn bản'} – đơn ${v.ma_don}`);
  if (!b) { el.innerHTML = String(empty('Loại văn bản không hợp lệ', 'alert')); return; }
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/citizen/petitions/${ctx.params.id}">Đơn ${v.ma_don}</a>`, title: `In ${(m.labels.template_kind[kind] || '').split(' (')[0].toLowerCase()}`,
    sub: v._secret ? 'Danh tính người tố cáo được giữ bí mật: bản in thể hiện "(Được giữ bí mật)". Người có quyền đặc biệt lập văn bản gửi người tố cáo.' : 'Kiểm tra nội dung trước khi in, trình ký',
    actions: html`${d.has_docx ? html`<button class="btn" data-act="docx">${icon('download', 'sm')} Tải tệp Word</button>` : ''}<button class="btn primary" data-act="print">${icon('printer', 'sm')} In</button>`,
  })}</div>
  <div class="print-sheet ct-print">
    <div class="ct-doc-head"><div class="l">${v.co_quan_chu_quan}<b>${v.ten_co_quan}</b><div class="rule"></div>Số: ${v.so_van_ban}</div>
      <div class="r"><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><b>Độc lập - Tự do - Hạnh phúc</b><div class="rule long"></div><i>${v.dia_danh_ngay}</i></div></div>
    <div class="ct-doc-title">${b.title}${b.sub ? html`<br>${b.sub}` : ''}</div><div class="rule" style="width:25%;margin:4px auto 12px;border-top:1px solid currentColor"></div>
    <p class="center">Kính gửi: ${b.to}</p>
    <div class="ct-doc-body">${b.body}</div>
    <div class="ct-doc-foot"><div class="recv"><b><i>Nơi nhận:</i></b>${b.recv.map((r) => html`<br>- ${r}`)}</div>
      <div class="sign"><b>${v.chuc_vu_nguoi_ky}</b><div class="small"><i>(Ký, ghi rõ họ tên, đóng dấu)</i></div><div class="space"></div><b>${v.nguoi_ky}</b></div></div>
  </div>`);
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-act=docx]', () => fetchDownload(`/api/citizen/petitions/${ctx.params.id}/docx/${kind}${qs(ctx.query)}`, `${kind}-${v.ma_don}.docx`));
}

// =====================================================================================================
// BÁO CÁO ĐỊNH KỲ
// =====================================================================================================
function reportQuery(q) {
  const now = new Date();
  return { period: q.period || 'month', year: q.year || now.getFullYear(), n: q.n || (q.period === 'quarter' ? Math.floor(now.getMonth() / 3) + 1 : q.period === 'half' ? (now.getMonth() < 6 ? 1 : 2) : now.getMonth() + 1), from: q.from, to: q.to };
}
function reportTables(rp) {
  return html`<table class="table ct-ledger"><thead><tr><th>Chỉ tiêu</th><th class="right">Số liệu</th><th>Đơn vị</th></tr></thead><tbody>
    ${rp.rows.map((r) => (r.group ? html`<tr><td colspan="3"><b>${r.label}</b></td></tr>` : html`<tr><td style="padding-left:18px">${r.label}</td><td class="right"><b>${typeof r.value === 'number' ? fmtNum(r.value) : r.value}</b></td><td>${r.note}</td></tr>`))}</tbody></table>
    <h3 class="mt">Theo loại đơn</h3>
    <table class="table ct-ledger"><thead><tr><th>Loại đơn</th><th class="right">Tổng số</th><th class="right">Kỳ trước chuyển sang</th><th class="right">Tiếp nhận trong kỳ</th><th class="right">Đã giải quyết</th><th class="right">Kết thúc khác</th><th class="right">Đang giải quyết</th><th class="right">Đúng hạn</th><th class="right">Quá hạn</th></tr></thead>
    <tbody>${rp.byType.map((x) => html`<tr><td>${x.label}</td>${['total', 'prior', 'incoming', 'resolved', 'closed_other', 'open', 'on_time', 'late'].map((k) => html`<td class="right">${fmtNum(x[k])}</td>`)}</tr>`)}</tbody></table>`;
}
function reportControls(q) {
  const rq = reportQuery(q);
  const y = new Date().getFullYear();
  const nOpts = rq.period === 'quarter' ? [1, 2, 3, 4].map((n) => [n, `Quý ${['I', 'II', 'III', 'IV'][n - 1]}`]) : rq.period === 'half' ? [[1, '6 tháng đầu năm'], [2, '6 tháng cuối năm']] : rq.period === 'month' ? Array.from({ length: 12 }, (_, i) => [i + 1, `Tháng ${i + 1}`]) : [];
  return html`<div class="filters no-print">
    <select data-f="period">${[['month', 'Tháng'], ['quarter', 'Quý'], ['half', '6 tháng'], ['year', 'Năm'], ['custom', 'Tùy chọn']].map(([v, l]) => opt(v, `Báo cáo ${l.toLowerCase()}`, rq.period))}</select>
    ${nOpts.length ? html`<select data-f="n">${nOpts.map(([v, l]) => opt(v, l, rq.n))}</select>` : ''}
    ${rq.period !== 'custom' ? html`<select data-f="year">${Array.from({ length: 6 }, (_, i) => y - i).map((v) => opt(v, `Năm ${v}`, rq.year))}</select>` : html`<label class="small muted">Từ ngày <input type="date" data-f="from" value="${q.from || ''}"></label><label class="small muted">đến <input type="date" data-f="to" value="${q.to || ''}"></label>`}
    <span class="ml-auto"></span>
    <a class="btn sm" href="#/citizen/reports/print${qs(rq)}">${icon('printer', 'sm')} In báo cáo</a>
    <button class="btn sm" data-act="export">${icon('download', 'sm')} Xuất Excel</button></div>`;
}
async function reportsPage(el, ctx) {
  loadCss(CSS);
  ctx.setTitle('Báo cáo tiếp công dân, xử lý đơn thư');
  const m = await meta();
  if (!m.perms.report) { el.innerHTML = String(html`${shell(m, 'reports')}${noAccess('Bạn không có quyền xem báo cáo tiếp công dân, xử lý đơn thư')}`); return; }
  const q = ctx.query;
  const rp = await api.get('/citizen/reports', reportQuery(q));
  el.innerHTML = String(html`${shell(m, 'reports')}${reportControls(q)}
    <div class="card"><div class="card-head"><h3>Báo cáo công tác tiếp công dân, xử lý đơn thư: ${rp.range.label}</h3></div>
      <div class="card-body"><div class="ct-stats">
        <div class="card stat"><div class="val">${fmtNum(rp.totals.receptions)}</div><div class="lbl">Lượt tiếp công dân</div></div>
        <div class="card stat"><div class="val">${fmtNum(rp.totals.petitions)}</div><div class="lbl">Đơn phải xử lý</div></div>
        <div class="card stat tone-green"><div class="val">${fmtNum(rp.totals.resolved)}</div><div class="lbl">Đã giải quyết</div></div>
        <div class="card stat"><div class="val">${fmtNum(rp.totals.open)}</div><div class="lbl">Đang giải quyết cuối kỳ</div></div>
        <div class="card stat ${rp.totals.overdue ? 'tone-red' : ''}"><div class="val">${fmtNum(rp.totals.overdue)}</div><div class="lbl">Đang quá hạn</div></div>
      </div>${reportTables(rp)}</div></div>`);
  bindShell(el, ctx, m);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value, ...(i.dataset.f === 'period' ? { n: '' } : {}) }, { replace: true })));
  on(el, 'click', '[data-act=export]', () => download(`/api/citizen/reports/export${qs(reportQuery(q))}`, { choose: false }));
}
async function reportsPrintPage(el, ctx) {
  loadCss(CSS);
  ctx.setTitle('In báo cáo tiếp công dân');
  const rp = await api.get('/citizen/reports', reportQuery(ctx.query));
  const now = new Date();
  el.innerHTML = String(html`<div class="no-print">${pageHead({ crumbs: html`<a href="#/citizen/reports${qs(ctx.query)}">Báo cáo định kỳ</a>`, title: 'In báo cáo', actions: html`<button class="btn primary" data-act="print">${icon('printer', 'sm')} In</button>` })}</div>
    <div class="print-sheet ct-print">
      <div class="ct-doc-head"><div class="l">${(store.meta.parentOrg || '').toLocaleUpperCase('vi-VN')}<b>${(store.meta.orgName || '').toLocaleUpperCase('vi-VN')}</b><div class="rule"></div>Số:      /BC-BQLDA</div>
        <div class="r"><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><b>Độc lập - Tự do - Hạnh phúc</b><div class="rule long"></div><i>Bình Quới, ngày ${pad(now.getDate())} tháng ${pad(now.getMonth() + 1)} năm ${now.getFullYear()}</i></div></div>
      <div class="ct-doc-title">BÁO CÁO<br>Kết quả công tác tiếp công dân, xử lý đơn thư<br>${rp.range.label}</div>
      <div class="mt">${reportTables(rp)}</div>
      <div class="ct-doc-foot"><div class="recv"><b><i>Nơi nhận:</i></b><br>- UBND phường Bình Quới;<br>- Giám đốc Ban;<br>- Lưu: VT, HCTH.</div>
        <div class="sign"><b>GIÁM ĐỐC</b><div class="space"></div></div></div>
    </div>`);
  on(el, 'click', '[data-act=print]', () => window.print());
}

// =====================================================================================================
// CẤU HÌNH, MẪU VĂN BẢN
// =====================================================================================================
async function settingsPage(el, ctx) {
  loadCss(CSS);
  ctx.setTitle('Cấu hình tiếp công dân, đơn thư');
  const m = await meta();
  const p = m.perms;
  if (!p.config && !p.see_all && !p.can_handle) { el.innerHTML = String(html`${shell(m, 'settings')}${noAccess('Bạn không có quyền xem cấu hình')}`); return; }
  const tab = ['deadlines', 'general', 'lists', 'templates'].includes(ctx.query.tab) ? ctx.query.tab : 'deadlines';
  const { config: cfg, can_edit: canEdit } = await api.get('/citizen/config');
  const sub = tabs([
    { key: 'deadlines', label: 'Thời hạn theo loại đơn', href: '#/citizen/settings?tab=deadlines' },
    { key: 'general', label: 'Nhắc hạn, tra cứu, ký văn bản', href: '#/citizen/settings?tab=general' },
    { key: 'lists', label: 'Thẩm quyền, lĩnh vực', href: '#/citizen/settings?tab=lists' },
    { key: 'templates', label: 'Mẫu văn bản', href: '#/citizen/settings?tab=templates' },
  ], tab);
  const dis = canEdit ? '' : raw('disabled');
  const save = async (body) => { try { await api.put('/citizen/config', body); toast('Đã lưu cấu hình', 'success'); metaCache = null; reload(ctx); } catch (e) { toastError(e); } };
  let body = '';
  if (tab === 'deadlines') {
    const unitSel = (k, f, v) => html`<select data-t="${k}" data-k="${f}" ${dis}>${opt('work', 'ngày làm việc', v)}${opt('cal', 'ngày lịch', v)}</select>`;
    const num = (k, f, v, max = 365) => html`<input type="number" min="0" max="${max}" style="width:80px" data-t="${k}" data-k="${f}" value="${v}" ${dis}>`;
    body = html`<div class="ct-hint mb">Thời hạn tính theo ngày làm việc dùng lịch làm việc của hệ thống (trừ Thứ Bảy, Chủ nhật, ngày lễ do quản trị khai báo). Pháp luật có thể thay đổi: Phòng HCTH rà soát, cập nhật căn cứ. Luật số 136/2025/QH15 (hiệu lực 01/7/2026) đổi thời hạn thụ lý khiếu nại thành 07 ngày làm việc.</div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Loại đơn</th><th>Xử lý ban đầu (thụ lý)</th><th>Tối đa khi kéo dài</th><th>Giải quyết</th><th>Vụ việc phức tạp</th><th>Gia hạn mỗi lần</th><th>Số lần gia hạn</th></tr></thead>
      <tbody>${Object.entries(cfg.types).map(([k, t]) => html`<tr><td><b>${t.label}</b></td>
        <td class="nowrap">${num(k, 'initial_days', t.initial_days, 90)} ${unitSel(k, 'initial_unit', t.initial_unit)}</td>
        <td>${num(k, 'initial_max_days', t.initial_max_days, 120)}</td>
        <td class="nowrap">${num(k, 'resolve_days', t.resolve_days)} ${unitSel(k, 'resolve_unit', t.resolve_unit)}</td>
        <td>${num(k, 'complex_days', t.complex_days)}</td><td>${num(k, 'ext_days', t.ext_days)}</td><td>${num(k, 'ext_max', t.ext_max, 5)}</td></tr>
        <tr><td></td><td colspan="6"><textarea rows="2" data-t="${k}" data-k="basis" ${dis} aria-label="Căn cứ pháp lý">${t.basis}</textarea></td></tr>`)}</tbody></table></div>
      ${canEdit ? html`<div class="mt"><button class="btn primary" data-act="save-types">Lưu thời hạn</button></div>` : ''}`;
  } else if (tab === 'general') {
    body = html`<div class="card"><div class="card-body" data-form></div></div>${canEdit ? html`<div class="mt"><button class="btn primary" data-act="save-general">Lưu</button></div>` : ''}
      <div class="ct-hint mt">Trang tra cứu công khai cho công dân: <a href="${m.lookup_url}" target="_blank" rel="noopener">${location.origin}${m.lookup_url}</a> (chỉ hiển thị tình trạng và các mốc ngày; giới hạn số lượt tra cứu theo địa chỉ IP).</div>`;
  } else if (tab === 'lists') {
    body = html`<div class="grid c2"><div class="card"><div class="card-head"><h3>Thẩm quyền giải quyết</h3></div><div class="card-body">
        <p class="small muted">Mỗi dòng: mã | nội dung. Bắt buộc có mã "ban" (thuộc thẩm quyền của Ban).</p>
        <textarea rows="8" data-list="authorities" ${dis}>${cfg.authorities.map((a) => `${a.value} | ${a.label}`).join('\n')}</textarea></div></div>
      <div class="card"><div class="card-head"><h3>Lĩnh vực</h3></div><div class="card-body"><p class="small muted">Mỗi dòng một lĩnh vực.</p>
        <textarea rows="8" data-list="fields" ${dis}>${cfg.fields.join('\n')}</textarea></div></div></div>
      ${canEdit ? html`<div class="mt"><button class="btn primary" data-act="save-lists">Lưu danh mục</button></div>` : ''}`;
  } else {
    const [tpl, vars] = await Promise.all([api.get('/citizen/templates'), api.get('/citizen/templates/vars')]);
    body = html`<div class="ct-hint mb">Mỗi loại văn bản có mẫu in mặc định (HTML, thể thức Nghị định 30/2020/NĐ-CP). Quản trị có thể tải mẫu Word (.docx) riêng: tải mẫu gốc, chỉnh sửa trong Word, giữ nguyên các biến dạng {{ten_bien}}, rồi tải lên. Bảng lặp: đặt {{#ds_nguoi_dung_don}}…{{/ds_nguoi_dung_don}} trong một dòng bảng.</div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Loại văn bản</th><th>Mẫu Word đang dùng</th><th>Biến chưa hỗ trợ</th><th></th></tr></thead><tbody>
      ${Object.entries(tpl.kinds).map(([k, l]) => { const t = tpl.items.find((x) => x.code === k); return html`<tr><td><b>${l}</b></td>
        <td>${t ? html`${t.original_name || 'mau.docx'}<div class="small muted">${fmtDateTime(t.created_at)}${t.updated_by_name ? `, ${t.updated_by_name}` : ''}</div>` : html`<span class="muted">Dùng mẫu in mặc định</span>`}</td>
        <td>${t && t.unknown.length ? html`<span class="text-danger small">${t.unknown.join(', ')}</span>` : ''}</td>
        <td class="nowrap"><button class="btn xs" data-default="${k}">${icon('download', 'sm')} Mẫu gốc</button>
          ${t ? html`<button class="btn xs" data-dl="${t.id}" data-code="${k}">${icon('download', 'sm')} Mẫu đang dùng</button>` : ''}
          ${tpl.can_manage ? html`<label class="btn xs primary">${icon('upload', 'sm')} Tải mẫu lên<input type="file" accept=".docx" hidden data-upload="${k}"></label>` : ''}
          ${t && tpl.can_manage ? html`<button class="btn xs ghost" data-tdel="${t.id}" title="Xóa mẫu" aria-label="Xóa mẫu">${icon('trash', 'sm')}</button>` : ''}</td></tr>`; })}
      </tbody></table></div>
      <div class="card mt"><div class="card-head"><h3>Danh sách biến dùng trong mẫu Word</h3></div>
        ${simpleTable([{ label: 'Biến', render: (x) => html`<code>{{${x.key}}}</code>` }, { label: 'Ý nghĩa', render: (x) => x.label }], vars)}</div>`;
  }
  el.innerHTML = String(html`${shell(m, 'settings')}${sub}${!canEdit ? html`<div class="ct-hint warn mb">Bạn chỉ xem cấu hình; người có quyền quản lý công tác tiếp công dân mới sửa được.</div>` : ''}${body}`);
  bindShell(el, ctx, m);
  if (tab === 'general') {
    const form = (await import('../core/ui.js')).renderFields($('[data-form]', el), [
      { name: 'remind_days', label: 'Nhắc trước hạn (ngày làm việc)', type: 'number', min: 0, max: 30, disabled: !canEdit },
      { name: 'shift_holiday', label: 'Hạn rơi vào ngày nghỉ', type: 'checkbox', checkLabel: 'Hạn tính theo ngày lịch rơi vào ngày nghỉ thì dời sang ngày làm việc kế tiếp (Điều 148 Bộ luật Dân sự 2015)', disabled: !canEdit },
      { name: 'create_task_default', label: 'Giao xử lý', type: 'checkbox', checkLabel: 'Mặc định tạo công việc khi giao xử lý đơn', disabled: !canEdit },
      { name: 'report_period', label: 'Kỳ số liệu báo cáo', type: 'select', options: [{ value: 'calendar', label: 'Theo tháng dương lịch' }, { value: 'cutoff15', label: 'Từ ngày 15 tháng trước đến ngày 14 tháng cuối kỳ' }], disabled: !canEdit },
      { name: 's', type: 'section', label: 'Tra cứu tình trạng đơn cho công dân' },
      { name: 'public_lookup', label: 'Tra cứu công khai', type: 'checkbox', checkLabel: 'Bật trang tra cứu bằng mã tra cứu (mặc định tắt)', disabled: !canEdit },
      { name: 'lookup_limit', label: 'Số lượt tra cứu tối đa mỗi địa chỉ IP', type: 'number', min: 1, max: 100, disabled: !canEdit },
      { name: 'lookup_window_min', label: 'Trong khoảng (phút)', type: 'number', min: 1, max: 1440, disabled: !canEdit },
      { name: 's2', type: 'section', label: 'Ký văn bản mẫu' },
      { name: 'place', label: 'Địa danh', disabled: !canEdit },
      { name: 'doc_symbol', label: 'Ký hiệu cơ quan trong số văn bản', disabled: !canEdit },
      { name: 'signer_title', label: 'Chức vụ người ký', disabled: !canEdit },
      { name: 'signer_name', label: 'Họ tên người ký (để trống: Giám đốc Ban)', disabled: !canEdit },
    ], cfg);
    on(el, 'click', '[data-act=save-general]', () => {
      const v = form.getValues();
      save({ ...v, remind_days: Number(v.remind_days), lookup_limit: Number(v.lookup_limit), lookup_window_min: Number(v.lookup_window_min) });
    });
  }
  on(el, 'click', '[data-act=save-types]', () => {
    const types = {};
    $$('[data-t]', el).forEach((i) => { types[i.dataset.t] = types[i.dataset.t] || {}; types[i.dataset.t][i.dataset.k] = i.type === 'number' ? Number(i.value) : i.value; });
    save({ types });
  });
  on(el, 'click', '[data-act=save-lists]', () => {
    const authorities = $('[data-list=authorities]', el).value.split('\n').map((l) => l.split('|')).filter((a) => a.length >= 2).map(([value, ...rest]) => ({ value: value.trim(), label: rest.join('|').trim() }));
    const fields = $('[data-list=fields]', el).value.split('\n').map((x) => x.trim()).filter(Boolean);
    save({ authorities, fields });
  });
  on(el, 'click', '[data-default]', (e, t) => fetchDownload(`/api/citizen/templates/default/${t.dataset.default}`, `mau-goc-${t.dataset.default}.docx`));
  on(el, 'click', '[data-dl]', (e, t) => fetchDownload(`/api/citizen/templates/${t.dataset.dl}/download`, `mau-${t.dataset.code}.docx`));
  on(el, 'click', '[data-tdel]', async (e, t) => {
    if (!(await confirmDialog('Xóa mẫu Word này? Văn bản sẽ dùng mẫu in mặc định.', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/citizen/templates/${t.dataset.tdel}`); toast('Đã xóa mẫu', 'success'); reload(ctx); } catch (err) { toastError(err); }
  });
  $$('[data-upload]', el).forEach((inp) => inp.addEventListener('change', async () => {
    if (!inp.files.length) return;
    const fd = new FormData();
    fd.append('code', inp.dataset.upload);
    fd.append('file', inp.files[0]);
    try { const r = await api('/citizen/templates', { method: 'POST', form: fd }); toast(`Đã tải mẫu lên (${r.vars.length} biến)`, 'success'); reload(ctx); } catch (err) { toastError(err); }
  }));
}

export default {
  routes: [
    { path: '/citizen', render: overviewPage },
    { path: '/citizen/schedule', render: schedulePage },
    { path: '/citizen/schedule/print', render: schedulePrintPage },
    { path: '/citizen/receptions', render: receptionsPage },
    { path: '/citizen/receptions/print', render: receptionsPrintPage },
    { path: '/citizen/receptions/:id', render: receptionDetailPage },
    { path: '/citizen/petitions', render: petitionsPage },
    { path: '/citizen/petitions/print', render: petitionsPrintPage },
    { path: '/citizen/petitions/:id', render: petitionDetailPage },
    { path: '/citizen/petitions/:id/print/:kind', render: docPrintPage },
    { path: '/citizen/reports', render: reportsPage },
    { path: '/citizen/reports/print', render: reportsPrintPage },
    { path: '/citizen/settings', render: settingsPage },
  ],
};
