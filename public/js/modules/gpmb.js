// Giao diện module BỒI THƯỜNG – GPMB: hồ sơ hộ, tổ chức bị ảnh hưởng theo dự án (nhiều chủ sử dụng, địa chỉ giải tỏa,
// tờ, thửa, diện tích thu hồi, pháp lý, tài sản), tiến trình theo bước, liên kết phiếu quy trình bồi thường, phương án,
// chi trả, tái định cư, bàn giao mặt bằng, cưỡng chế, tệp hồ sơ; nhập Excel (xem trước, kiểm trùng tờ/thửa);
// báo cáo tiến độ GPMB; cấu hình danh mục. CCCD, điện thoại, số tiền chỉ hiện khi máy chủ trả về theo quyền.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, badge, fmtDate, fmtNum, pageHead, tabs, empty, modal, formModal, confirmDialog, toast, toastError,
  download, qs, todayStr, progressBar, loadCss, pager, debounce, relTime,
} from '../core/ui.js';
import { fileLink } from '../core/components.js';

let metaCache = null;
async function meta(force = false) { if (!metaCache || force) metaCache = await api.get('/gpmb/meta'); return metaCache; }
const css = () => loadCss('/css/m-gpmb.css');
const ST_COLOR = { open: 'blue', blocked: 'orange', done: 'green', stopped: 'gray' };
const isNum = (v) => v !== null && v !== undefined && v !== '';
const money = (v) => (isNum(v) ? fmtNum(v) : '—');
const area = (v) => (isNum(v) ? `${fmtNum(v, 1)} m²` : '');
const opts = (list) => (list || []).map((x) => ({ value: x.code, label: x.name }));
const mapOpts = (obj) => Object.entries(obj || {}).map(([value, label]) => ({ value, label }));
const nameIn = (list, code) => { const it = (list || []).find((x) => x.code === code); return it ? it.name : (code || ''); };
const stepLabel = (s) => (s ? `${s.no ? `${s.no}. ` : ''}${s.name}` : '');
const actBtn = (act, id, label, ic) => html`<button class="btn xs ghost" data-act="${act}" data-id="${id}" title="${label}" aria-label="${label}">${icon(ic, 'sm')}</button>`;

function table(cols, rows, { rowAttr, emptyText = 'Chưa có dữ liệu' } = {}) {
  if (!rows || !rows.length) return html`<div class="card">${empty(emptyText)}</div>`;
  return html`<div class="table-wrap"><table class="table"><thead><tr>${cols.map((c) => html`<th class="${c.cls || ''}">${c.label}</th>`)}</tr></thead>
    <tbody>${rows.map((r) => html`<tr ${rowAttr ? raw(rowAttr(r)) : ''}>${cols.map((c) => html`<td class="${c.cls || ''}">${c.render ? c.render(r) : (r[c.key] ?? '')}</td>`)}</tr>`)}</tbody></table></div>`;
}
const noAccess = (el, e) => { el.innerHTML = String(html`${pageHead({ title: 'Bồi thường – GPMB' })}<div class="card">${empty(e && e.status === 403 ? 'Bạn chưa được cấp quyền xem hồ sơ bồi thường, GPMB (quyền gpmb.view, gpmb.manage hoặc gpmb.finance)' : (e && e.message) || 'Không tải được dữ liệu', 'lock')}</div>`); };

function shell(m, active, { title = 'Bồi thường – GPMB', sub, actions = '', crumbs } = {}) {
  const t = [
    { key: 'cases', label: 'Hồ sơ', href: '#/gpmb', icon: 'folder' },
    { key: 'report', label: 'Báo cáo tiến độ', href: '#/gpmb/report', icon: 'bar-chart' },
    m.perms.manage ? { key: 'import', label: 'Nhập từ Excel', href: '#/gpmb/import', icon: 'upload' } : null,
    { key: 'settings', label: 'Cấu hình', href: '#/gpmb/settings', icon: 'settings' },
  ].filter(Boolean);
  return html`<div class="no-print">${pageHead({ title, sub: sub ?? 'Hồ sơ hộ gia đình, cá nhân, tổ chức bị ảnh hưởng: kiểm đếm, phương án, chi trả, tái định cư, bàn giao mặt bằng', actions, crumbs })}${tabs(t, active)}</div>`;
}

// =====================================================================================================
// BIỂU MẪU HỒ SƠ (gồm danh sách chủ sử dụng)
// =====================================================================================================
function ownersEditor(host, m, initial) {
  let rows = (initial && initial.length ? initial : [{ full_name: '', role: 'owner' }]).map((o) => ({ ...o }));
  const roles = opts(m.catalogs.owner_roles);
  const draw = () => {
    host.innerHTML = String(html`<div class="table-wrap"><table class="table gpmb-owners"><thead><tr><th>Họ tên, tên tổ chức</th><th>Vai trò</th><th>Số CCCD, giấy tờ</th><th>Điện thoại</th><th>Địa chỉ liên hệ</th><th></th></tr></thead>
      <tbody>${rows.map((o, i) => html`<tr data-i="${i}"><td><input data-k="full_name" value="${o.full_name || ''}" maxlength="200" aria-label="Họ tên"></td>
        <td><select data-k="role" aria-label="Vai trò">${roles.map((r) => html`<option value="${r.value}" ${o.role === r.value ? raw('selected') : ''}>${r.label}</option>`)}</select></td>
        <td><input data-k="id_number" value="${o.id_number || ''}" maxlength="20" inputmode="numeric" autocomplete="off" aria-label="Số CCCD"></td>
        <td><input data-k="phone" value="${o.phone || ''}" maxlength="20" autocomplete="off" aria-label="Điện thoại"></td>
        <td><input data-k="address" value="${o.address || ''}" maxlength="300" autocomplete="off" aria-label="Địa chỉ liên hệ"></td>
        <td>${rows.length > 1 ? html`<button type="button" class="btn xs ghost" data-orm="${i}" title="Bỏ người này">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>
      <button type="button" class="btn sm mt" data-oadd>${icon('plus', 'sm')} Thêm người sử dụng đất</button>
      <div class="small muted mt">Số CCCD, điện thoại là thông tin cá nhân: chỉ cán bộ bồi thường phụ trách hồ sơ xem được, không đưa vào thông báo, nhật ký.</div>`);
  };
  const sync = () => { $$('tr[data-i]', host).forEach((tr) => { const i = Number(tr.dataset.i); $$('[data-k]', tr).forEach((inp) => { rows[i][inp.dataset.k] = inp.value.trim(); }); }); };
  host.addEventListener('click', (e) => {
    const add = e.target.closest('[data-oadd]'); const rm = e.target.closest('[data-orm]');
    if (add) { sync(); rows.push({ full_name: '', role: rows.length ? 'co_owner' : 'owner' }); draw(); }
    if (rm) { sync(); rows.splice(Number(rm.dataset.orm), 1); draw(); }
  });
  draw();
  return { get: () => { sync(); return rows.filter((o) => o.full_name).map((o) => ({ full_name: o.full_name, role: o.role, id_number: o.id_number || '', phone: o.phone || '', address: o.address || '' })); } };
}

async function caseForm(m, c = null, preset = {}) {
  if (!m.projects.length) { toast('Chưa có dự án nào trong module Dự án đầu tư', 'warning'); return null; }
  const cat = m.catalogs;
  let owners = null;
  const fields = [
    { type: 'section', label: 'Dự án, hồ sơ' },
    { name: 'project_id', label: 'Dự án', type: 'select', options: m.projects.map((p) => ({ value: p.id, label: p.label })), numeric: true, required: true, full: true },
    { name: 'code', label: 'Mã hồ sơ', placeholder: 'Để trống: tự sinh theo mã dự án', maxlength: 40 },
    { name: 'kind', label: 'Loại đối tượng', type: 'select', options: mapOpts(m.kinds), required: true },
    { type: 'section', label: 'Chủ sử dụng đất (có thể nhiều người)' },
    { name: 'owners_box', type: 'html', html: html`<div data-owners></div>` },
    { type: 'section', label: 'Địa chỉ giải tỏa' },
    { name: 'house_no', label: 'Số nhà' }, { name: 'street', label: 'Tên đường' },
    { name: 'quarter', label: 'Khu phố', type: 'select', options: opts(cat.quarters) }, { name: 'ward', label: 'Phường', type: 'select', options: opts(cat.wards) },
    { type: 'section', label: 'Thửa đất, thu hồi' },
    { name: 'map_sheet', label: 'Số tờ', maxlength: 20 }, { name: 'parcel_no', label: 'Số thửa', maxlength: 20 },
    { name: 'land_type', label: 'Loại đất', type: 'select', options: opts(cat.land_types) }, { name: 'legal_status', label: 'Tình trạng pháp lý', type: 'select', options: opts(cat.legal_statuses) },
    { name: 'parcel_area', label: 'Diện tích thửa (m²)', type: 'number', min: 0, step: 0.1 },
    { name: 'recover_area', label: 'Diện tích thu hồi (m²)', type: 'number', min: 0, step: 0.1 },
    { name: 'recover_kind', label: 'Hình thức thu hồi', type: 'select', options: mapOpts(m.recover_kinds) },
    { name: 'assets', label: 'Tài sản trên đất', type: 'checks', options: opts(cat.asset_types) },
    { name: 'assets_note', label: 'Mô tả tài sản', type: 'textarea', rows: 2 },
    { type: 'section', label: 'Phân công' },
    { name: 'team_dept_id', label: 'Tổ phụ trách', type: 'select', options: m.teams.map((t) => ({ value: t.id, label: t.name })), numeric: true },
    { name: 'officer_id', label: 'Cán bộ phụ trách', type: 'user' },
    { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
  ];
  const myTeam = m.perms.teams && m.perms.teams.length === 1 ? m.perms.teams[0] : null;
  const values = c ? { ...c } : { kind: 'household', team_dept_id: myTeam, officer_id: store.me.id, assets: [], ...preset };
  const save = async (body, allowDup = false) => {
    try {
      if (c) { await api.put(`/gpmb/cases/${c.id}`, { ...body, allow_duplicate_parcel: allowDup }); return { id: c.id }; }
      return await api.post('/gpmb/cases', { ...body, allow_duplicate_parcel: allowDup });
    } catch (e) {
      if (e.status === 409 && e.details && e.details.code === 'DUP_PARCEL' && !allowDup) {
        if (await confirmDialog(`${e.message}. Vẫn lưu hồ sơ này (ví dụ thửa đất có nhiều chủ, tách hồ sơ)?`, { okText: 'Vẫn lưu', title: 'Trùng tờ, thửa' })) return save(body, true);
        return false;
      }
      throw e;
    }
  };
  return formModal({
    title: c ? `Sửa hồ sơ ${c.code}` : 'Thêm hồ sơ bồi thường, GPMB', size: 'xl', fields, values, submitText: c ? 'Lưu' : 'Thêm hồ sơ',
    onChange: (v, form) => {
      if (!owners) owners = ownersEditor($('[data-owners]', form.container), m, c ? c.owners : []);
      const pa = Number(v.parcel_area); const ra = Number(v.recover_area);
      const box = form.container.querySelector('[data-field=recover_area] .err');
      if (box) box.textContent = pa && ra && ra > pa ? 'Diện tích thu hồi lớn hơn diện tích thửa' : '';
    },
    onSubmit: async (v) => {
      const list = owners ? owners.get() : [];
      if (!list.length) throw new Error('Cần nhập ít nhất một chủ sử dụng');
      const body = { ...v, owners: list };
      delete body.owners_box;
      for (const k of ['house_no', 'street', 'quarter', 'ward', 'map_sheet', 'parcel_no', 'land_type', 'legal_status', 'assets_note', 'note']) if (body[k] === null) body[k] = '';
      if (!body.code) delete body.code;
      const r = await save(body);
      if (r === false) return false;
      toast(c ? 'Đã lưu hồ sơ' : `Đã thêm hồ sơ ${r.code || ''}`, 'success');
      return r;
    },
  });
}

// =====================================================================================================
// DANH SÁCH HỒ SƠ
// =====================================================================================================
async function listPage(el, ctx) {
  css();
  let m; try { m = await meta(); } catch (e) { noAccess(el, e); return; }
  ctx.setTitle('Bồi thường – GPMB');
  const q = { ...ctx.query };
  if (q.team === undefined && m.perms.restricted) q.team = 'mine';
  const page = Math.max(1, Number(q.page) || 1);
  const [data, rep] = await Promise.all([
    api.get('/gpmb/cases', { ...q, page, size: 50 }),
    api.get('/gpmb/report', { project_id: q.project_id }),
  ]);
  const t = rep.total || {};
  const tile = (label, n, href, tone = '') => html`<a class="card stat ${tone}" href="${href}"><span class="val">${fmtNum(n || 0)}</span><span class="lbl">${label}</span></a>`;
  const base = { project_id: q.project_id };
  const cols = [
    { label: 'Mã hồ sơ', render: (c) => html`<b>${c.code}</b><div class="small muted">${c.project_code}</div>` },
    { label: 'Chủ sử dụng', render: (c) => html`<div class="gpmb-owner-cell">${c.owners_text || '—'}</div><div class="small muted">${c.kind_name}</div>` },
    { label: 'Địa chỉ giải tỏa', render: (c) => html`<span class="small">${c.address}</span>` },
    { label: 'Tờ, thửa', render: (c) => html`<span class="nowrap">${c.map_sheet || '?'} / ${c.parcel_no || '?'}</span>` },
    { label: 'Thu hồi', render: (c) => html`<div class="small">${area(c.recover_area)}</div><div class="small muted">${c.recover_kind === 'full' ? 'Toàn phần' : c.recover_kind === 'partial' ? 'Một phần' : ''}${c.land_type_name ? `, ${c.land_type_name}` : ''}</div>` },
    { label: 'Tổ, cán bộ', render: (c) => html`<div class="small">${c.team_name || 'Chưa phân Tổ'}</div><div class="small muted">${c.officer_name || ''}</div>` },
    { label: 'Bước đã hoàn thành', render: (c) => html`<div class="small">${c.last_step ? stepLabel(c.last_step) : 'Chưa bắt đầu'}</div><div class="gpmb-prog">${progressBar(c.pct)}</div>` },
    { label: 'Trạng thái', render: (c) => html`${badge(c.status_name, ST_COLOR[c.status])}${c.issue_type_name ? html`<div class="small muted">${c.issue_type_name}</div>` : ''}${c.overdue_payment ? html`<div>${badge('Quá hạn chi trả', 'red')}</div>` : ''}` },
  ];
  const sel = (name, label, options, value, first) => html`<select data-f="${name}" aria-label="${label}">${first ? html`<option value="">${first}</option>` : ''}${options.map((o) => html`<option value="${o.value}" ${String(value ?? '') === String(o.value) ? raw('selected') : ''}>${o.label}</option>`)}</select>`;
  const msOpts = Object.entries(m.milestones).flatMap(([k, v]) => [{ value: k, label: v }, { value: `!${k}`, label: `Chưa: ${v.replace(/^Đã (có )?/, '').toLowerCase()}` }]);
  el.innerHTML = String(html`${shell(m, 'cases', { actions: m.perms.manage ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Thêm hồ sơ</button>` : '' })}
    <div class="grid c4 mb gpmb-tiles">
      ${tile('Tổng hồ sơ', t.total, `#/gpmb${qs(base)}`)}
      ${tile('Đã kiểm đếm', t.counted, `#/gpmb${qs({ ...base, milestone: 'kiem_dem' })}`)}
      ${tile('Đã phê duyệt phương án', t.approved, `#/gpmb${qs({ ...base, milestone: 'phe_duyet' })}`)}
      ${tile(`Đã bàn giao mặt bằng (${fmtNum(t.area_pct || 0, 1)}% diện tích)`, t.handed, `#/gpmb${qs({ ...base, milestone: 'ban_giao' })}`, 'tone-green')}
    </div>
    ${t.blocked || t.overdue_payment ? html`<div class="row wrap mb">${t.blocked ? html`<a class="btn sm" href="#/gpmb${qs({ ...base, status: 'blocked' })}">${icon('alert', 'sm')} ${t.blocked} hồ sơ vướng mắc</a>` : ''}
      ${t.overdue_payment ? html`<a class="btn sm" href="#/gpmb${qs({ ...base, overdue: '1' })}">${icon('clock', 'sm')} ${t.overdue_payment} hồ sơ quá hạn chi trả</a>` : ''}</div>` : ''}
    <div class="filters gpmb-filters">
      <input type="search" placeholder="Tìm mã, chủ sử dụng, địa chỉ, tờ/thửa" value="${q.q || ''}" data-f="q" aria-label="Tìm hồ sơ">
      ${sel('project_id', 'Dự án', m.projects.map((p) => ({ value: p.id, label: p.label })), q.project_id, 'Mọi dự án')}
      ${sel('team', 'Tổ phụ trách', [...(m.perms.teams.length ? [{ value: 'mine', label: 'Tổ của tôi' }] : []), ...m.teams.map((x) => ({ value: x.id, label: x.name })), { value: 'none', label: 'Chưa phân Tổ' }], q.team, 'Tất cả các Tổ')}
      ${sel('status', 'Trạng thái', mapOpts(m.statuses), q.status, 'Mọi trạng thái')}
      ${sel('milestone', 'Mốc tiến độ', msOpts, q.milestone, 'Mọi mốc tiến độ')}
      <label class="check"><input type="checkbox" data-f="officer" ${q.officer === 'me' ? raw('checked') : ''}> Tôi phụ trách</label>
      <label class="check"><input type="checkbox" data-f="overdue" ${q.overdue === '1' ? raw('checked') : ''}> Quá hạn chi trả</label>
    </div>
    ${table(cols, data.items, { rowAttr: (c) => `class="clickable" data-go="/gpmb/cases/${Number(c.id)}"`, emptyText: 'Không có hồ sơ phù hợp bộ lọc' })}
    ${data.total > data.size ? pager({ page: data.page, size: data.size, total: data.total }) : html`<div class="small muted mt">${fmtNum(data.total)} hồ sơ</div>`}`);
  on(el, 'click', 'tr[data-go]', (e, tr) => { if (!e.target.closest('a, button')) ctx.navigate(tr.dataset.go); });
  on(el, 'input', '[data-f=q]', debounce((e) => ctx.setQuery({ q: e.target.value, page: null }), 400));
  on(el, 'change', 'select[data-f]', (e, tt) => ctx.setQuery({ [tt.dataset.f]: tt.value || (tt.dataset.f === 'team' ? 'all' : ''), page: null }));
  on(el, 'change', '[data-f=officer]', (e, tt) => ctx.setQuery({ officer: tt.checked ? 'me' : null, page: null }));
  on(el, 'change', '[data-f=overdue]', (e, tt) => ctx.setQuery({ overdue: tt.checked ? '1' : null, page: null }));
  on(el, 'click', '[data-page]', (e, tt) => ctx.setQuery({ page: tt.dataset.page }));
  on(el, 'click', '[data-act=new]', async () => { const r = await caseForm(m, null, q.project_id ? { project_id: Number(q.project_id) } : {}); if (r && r.id) ctx.navigate(`/gpmb/cases/${r.id}`); });
}

// =====================================================================================================
// CHI TIẾT HỒ SƠ
// =====================================================================================================
async function casePage(el, ctx) {
  css();
  let m; try { m = await meta(); } catch (e) { noAccess(el, e); return; }
  const id = Number(ctx.params.id);
  let c;
  try { c = await api.get(`/gpmb/cases/${id}`); } catch (e) { el.innerHTML = String(html`${shell(m, 'cases')}<div class="card">${empty(e.message, 'alert')}</div>`); return; }
  ctx.setTitle(`Hồ sơ ${c.code}`);
  const tab = ctx.query.tab || 'info';
  const pm = c.perms;
  const reload = () => ctx.navigate(`/gpmb/cases/${id}${tab !== 'info' ? `?tab=${tab}` : ''}`);
  const tabItems = [
    { key: 'info', label: 'Thông tin hồ sơ', href: `#/gpmb/cases/${id}` },
    { key: 'steps', label: 'Tiến trình', href: `#/gpmb/cases/${id}?tab=steps`, count: `${c.progress.done_count}/${c.progress.step_count}` },
    { key: 'plan', label: 'Phương án, chi trả', href: `#/gpmb/cases/${id}?tab=plan` },
    { key: 'handover', label: 'Tái định cư, bàn giao', href: `#/gpmb/cases/${id}?tab=handover` },
    pm.pii || m.perms.finance ? { key: 'files', label: 'Tệp hồ sơ', href: `#/gpmb/cases/${id}?tab=files`, count: c.file_count } : null,
  ].filter(Boolean);
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/gpmb">Bồi thường – GPMB</a>${c.project ? html` › <a href="#/gpmb?project_id=${c.project_id}">${c.project.code}</a>` : ''}`,
    title: `Hồ sơ ${c.code}`,
    sub: html`${badge(c.status_name, ST_COLOR[c.status])} ${c.overdue_payment ? badge('Quá hạn chi trả', 'red') : ''} <span class="small muted">${c.kind_name}${c.team_name ? `, ${c.team_name}` : ''}${c.officer_name ? `, phụ trách: ${c.officer_name}` : ''}</span>`,
    actions: pm.edit ? html`<button class="btn" data-act="status">${icon('flag', 'sm')} Trạng thái</button><button class="btn" data-act="edit">${icon('edit', 'sm')} Sửa</button><button class="btn danger" data-act="delete">${icon('trash', 'sm')} Xóa</button>` : '',
  })}${tabs(tabItems, tab)}<div data-tab></div>`);
  const box = $('[data-tab]', el);
  on(el, 'click', '[data-act=edit]', async () => { if (await caseForm(m, c)) reload(); });
  on(el, 'click', '[data-act=delete]', async () => {
    if (!(await confirmDialog(`Xóa hồ sơ ${c.code}? Hồ sơ đã có chi trả không xóa được.`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/gpmb/cases/${id}`); toast('Đã xóa hồ sơ', 'success'); ctx.navigate('/gpmb'); } catch (e) { toastError(e); }
  });
  on(el, 'click', '[data-act=status]', async () => {
    const r = await formModal({
      title: 'Trạng thái hồ sơ, vướng mắc',
      fields: [
        { name: 'status', label: 'Trạng thái', type: 'select', options: mapOpts(m.statuses), required: true, full: true },
        { name: 'issue_type', label: 'Loại vướng mắc', type: 'select', options: opts(m.catalogs.issue_types), full: true },
        { name: 'issue_note', label: 'Nội dung vướng mắc, hướng xử lý', type: 'textarea', rows: 3 },
      ],
      values: c,
      onChange: (v, form) => { form.show('issue_type', v.status === 'blocked'); form.show('issue_note', v.status === 'blocked' || v.status === 'stopped'); },
      onSubmit: async (v) => api.put(`/gpmb/cases/${id}`, { status: v.status, issue_type: v.status === 'blocked' ? v.issue_type : null, issue_note: v.issue_note || '' }),
    });
    if (r) { toast('Đã cập nhật trạng thái', 'success'); reload(); }
  });
  const fn = { info: infoTab, steps: stepsTab, plan: planTab, handover: handoverTab, files: filesTab }[tab] || infoTab;
  await fn(box, { m, c, ctx, reload });
}

function infoTab(box, { m, c, reload }) {
  const row = (k, v) => html`<div class="k">${k}</div><div>${v || html`<span class="muted">—</span>`}</div>`;
  const pr = c.progress;
  const ms = Object.entries(m.milestones);
  box.innerHTML = String(html`<div class="grid side"><div class="stack">
    <div class="card"><div class="card-head">${icon('users')}<h3>Chủ sử dụng đất</h3></div>
      ${table([
    { label: 'Họ tên, tên tổ chức', render: (o) => html`<b>${o.full_name}</b>` }, { label: 'Vai trò', key: 'role_name' },
    ...(c.perms.pii ? [{ label: 'Số CCCD, giấy tờ', key: 'id_number' }, { label: 'Điện thoại', key: 'phone' }, { label: 'Địa chỉ liên hệ', key: 'address' }] : []),
  ], c.owners, { emptyText: 'Chưa có' })}
      ${c.perms.pii ? '' : html`<div class="card-body small muted">${icon('lock', 'sm')} Số CCCD, điện thoại chỉ hiển thị với cán bộ bồi thường phụ trách hồ sơ (trong phạm vi Tổ).</div>`}</div>
    <div class="card"><div class="card-head">${icon('map-pin')}<h3>Địa chỉ giải tỏa, thửa đất</h3></div><div class="card-body"><div class="detail-grid">
      ${row('Dự án', c.project ? c.project.label : '')}${row('Địa chỉ giải tỏa', c.address)}
      ${row('Số tờ, số thửa', [c.map_sheet && `Tờ ${c.map_sheet}`, c.parcel_no && `thửa ${c.parcel_no}`].filter(Boolean).join(', '))}
      ${row('Loại đất', c.land_type_name)}${row('Diện tích thửa', area(c.parcel_area))}
      ${row('Diện tích thu hồi', c.recover_area ? `${area(c.recover_area)}${c.recover_kind ? ` (${m.recover_kinds[c.recover_kind].toLowerCase()})` : ''}` : '')}
      ${row('Tình trạng pháp lý', c.legal_status_name)}
      ${row('Tài sản trên đất', [c.assets.map((a) => nameIn(m.catalogs.asset_types, a)).join(', '), c.assets_note].filter(Boolean).join('. '))}
      ${row('Tổ phụ trách', c.team_name)}${row('Cán bộ phụ trách', c.officer_name)}
      ${c.status === 'blocked' || c.issue_note ? row('Vướng mắc', html`${c.issue_type_name ? html`<b>${c.issue_type_name}</b><br>` : ''}<span class="pre">${c.issue_note || ''}</span>`) : ''}
      ${row('Ghi chú', c.note ? html`<span class="pre">${c.note}</span>` : '')}${row('Người lập hồ sơ', `${c.created_by_name || ''}${c.created_at ? `, ${relTime(c.created_at)}` : ''}`)}
    </div></div></div>
  </div><div class="stack">
    <div class="card"><div class="card-head">${icon('activity')}<h3>Tiến độ hồ sơ</h3></div><div class="card-body">
      <div class="gpmb-big">${pr.done_count}/${pr.step_count} bước</div>${progressBar(pr.pct)}
      <div class="small mt"><span class="muted">Đã hoàn thành gần nhất:</span> ${pr.last_step ? html`${stepLabel(pr.last_step)} (${fmtDate(pr.last_step.date)})` : 'chưa có'}</div>
      <div class="small"><span class="muted">Bước tiếp theo:</span> ${pr.next_step ? stepLabel(pr.next_step) : 'đã qua các bước'}</div>
      <div class="gpmb-ms mt">${ms.map(([k, label]) => html`<div class="${pr.milestones[k] ? 'done' : ''}">${icon(pr.milestones[k] ? 'check' : 'clock', 'sm')} ${label}</div>`)}</div></div></div>
    <div class="card"><div class="card-head">${icon('workflow')}<h3>Phiếu quy trình bồi thường</h3></div><div class="card-body">
      ${c.workflow ? (c.workflow.missing ? html`<div class="muted small">Phiếu đã liên kết không còn tồn tại.</div>`
    : html`<div><b>${c.workflow.code || `Phiếu #${c.workflow.id}`}</b>${c.workflow.counter_no ? html` <span class="small muted">(${c.workflow.counter_no})</span>` : ''}</div>
          ${c.workflow.title ? html`<div class="small">${c.workflow.title}</div>` : ''}
          <div class="small mt"><span class="muted">Bước hiện tại trên quy trình:</span> ${c.workflow.step_name || (c.workflow.status === 'done' ? 'Đã hoàn thành' : c.workflow.status)}</div>
          ${c.workflow.can_view ? html`<a class="btn sm mt" href="#/workflow/jobs/${c.workflow.id}">${icon('external-link', 'sm')} Mở phiếu</a>` : html`<div class="small muted mt">Bạn không có quyền xem phiếu này.</div>`}`)
    : html`<div class="muted small">Chưa liên kết phiếu quy trình.</div>`}
      ${c.perms.edit && m.has_workflow ? html`<div class="row mt"><button class="btn sm" data-act="wf-link">${icon('link', 'sm')} ${c.workflow ? 'Đổi phiếu' : 'Liên kết phiếu'}</button>${c.workflow ? html`<button class="btn sm ghost" data-act="wf-unlink">Bỏ liên kết</button>` : ''}</div>` : ''}
    </div></div>
  </div></div>`);
  on(box, 'click', '[data-act=wf-unlink]', async () => {
    if (!(await confirmDialog('Bỏ liên kết phiếu quy trình khỏi hồ sơ này?', { okText: 'Bỏ liên kết' }))) return;
    try { await api.put(`/gpmb/cases/${c.id}/workflow`, { job_id: null }); toast('Đã bỏ liên kết', 'success'); reload(); } catch (e) { toastError(e); }
  });
  on(box, 'click', '[data-act=wf-link]', () => wfPicker(c, reload));
}

function wfPicker(c, onDone) {
  const mm = modal({
    title: 'Liên kết phiếu quy trình bồi thường', size: 'lg',
    body: html`<div class="row mb"><input type="search" data-wq placeholder="Tìm mã phiếu, bộ đếm, tiêu đề" aria-label="Tìm phiếu" style="flex:1">
      <label class="check"><input type="checkbox" data-wall> Mọi quy trình</label></div><div data-wlist>${raw('<div class="loading"><span class="spinner"></span> Đang tải…</div>')}</div>`,
    footer: html`<button class="btn" data-close>Đóng</button>`,
  });
  const list = $('[data-wlist]', mm.el);
  const load = async () => {
    try {
      const rows = await api.get('/gpmb/wf-jobs', { q: $('[data-wq]', mm.el).value, all: $('[data-wall]', mm.el).checked ? '1' : '' });
      list.innerHTML = String(rows.length ? html`<div class="list">${rows.map((j) => html`<div class="list-item"><div class="grow"><div class="title">${j.code || `#${j.id}`}${j.counter_no ? ` (${j.counter_no})` : ''}: ${j.title}</div>
        <div class="small muted">${j.template_name}${j.step_name ? `, bước: ${j.step_name}` : ''}${j.linked_case ? `, đã gắn hồ sơ ${j.linked_case}` : ''}</div></div>
        <button class="btn sm" data-pick="${j.id}" ${j.id === c.workflow_job_id ? raw('disabled') : ''}>Chọn</button></div>`)}</div>` : empty('Không có phiếu phù hợp (chỉ hiện phiếu bạn được xem)'));
    } catch (e) { list.textContent = e.message; }
  };
  $('[data-wq]', mm.el).addEventListener('input', debounce(load, 350));
  $('[data-wall]', mm.el).addEventListener('change', load);
  on(mm.el, 'click', '[data-pick]', async (e, t) => {
    try { await api.put(`/gpmb/cases/${c.id}/workflow`, { job_id: Number(t.dataset.pick) }); toast('Đã liên kết phiếu quy trình', 'success'); mm.close(); onDone(); } catch (err) { toastError(err); }
  });
  load();
}

function stepsTab(box, { c, reload }) {
  const can = c.perms.edit;
  box.innerHTML = String(html`<div class="small muted mb">Ghi nhận ngày hoàn thành từng bước theo khung quy trình bồi thường (danh mục bước sửa ở Cấu hình). Bước gắn “mốc báo cáo” được dùng để tổng hợp báo cáo tiến độ GPMB.</div>
    ${table([
    { label: 'Số', render: (s) => html`<span class="nowrap">${s.no || ''}</span>` },
    { label: 'Bước', render: (s) => html`<div>${s.name}</div>${s.milestone ? html`<div class="small muted">Mốc báo cáo</div>` : ''}` },
    { label: 'Ngày hoàn thành', render: (s) => (s.done_date ? html`${icon('check', 'sm text-success')} ${fmtDate(s.done_date)}` : html`<span class="muted small">Chưa</span>`) },
    { label: 'Ghi chú', render: (s) => html`<span class="small pre">${s.note || ''}</span>` },
    can ? { label: '', cls: 'nowrap', render: (s) => html`${s.done_date ? '' : html`<button class="btn xs" data-act="step-today" data-key="${s.code}">Hoàn thành hôm nay</button>`}${actBtn('step-edit', s.code, 'Cập nhật bước', 'edit')}` } : null,
  ].filter(Boolean), c.steps, { rowAttr: (s) => (s.done_date ? 'class="gpmb-done"' : '') })}`);
  const save = async (code, body) => { try { await api.put(`/gpmb/cases/${c.id}/steps/${encodeURIComponent(code)}`, body); toast('Đã cập nhật bước', 'success'); reload(); } catch (e) { toastError(e); } };
  on(box, 'click', '[data-act=step-today]', (e, t) => save(t.dataset.key, { done_date: todayStr() }));
  on(box, 'click', '[data-act=step-edit]', async (e, t) => {
    const s = c.steps.find((x) => x.code === t.dataset.id);
    if (!s) return;
    const r = await formModal({
      title: `Bước ${stepLabel(s)}`, size: 'sm',
      fields: [
        { name: 'done_date', label: 'Ngày hoàn thành (để trống: chưa hoàn thành)', type: 'date', full: true, max: todayStr() },
        { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 3 },
      ],
      values: s,
      onSubmit: async (v) => api.put(`/gpmb/cases/${c.id}/steps/${encodeURIComponent(s.code)}`, { done_date: v.done_date || null, note: v.note || '' }),
    });
    if (r) { toast('Đã cập nhật bước', 'success'); reload(); }
  });
}

function planTab(box, { m, c, reload }) {
  if (c.money_hidden) {
    box.innerHTML = String(html`<div class="card"><div class="card-body"><div class="detail-grid">
      <div class="k">Quyết định phê duyệt</div><div>${c.plan_decision_no ? `${c.plan_decision_no}${c.plan_decision_date ? `, ngày ${fmtDate(c.plan_decision_date)}` : ''}` : html`<span class="muted">Chưa phê duyệt</span>`}</div></div>
      <div class="small muted mt">${icon('lock', 'sm')} Giá trị phương án, chi trả chỉ hiển thị với cán bộ phụ trách hồ sơ hoặc người có quyền tài chính (gpmb.finance).</div></div></div>`);
    return;
  }
  const fig = (label, v, strong = false) => html`<div class="gpmb-fig ${strong ? 'strong' : ''}"><span class="small muted">${label}</span><b>${money(v)}</b></div>`;
  box.innerHTML = String(html`<div class="grid side"><div class="stack">
    <div class="card"><div class="card-head">${icon('file-text')}<h3>Phương án bồi thường, hỗ trợ (đồng)</h3>${c.perms.edit ? html`<div class="actions"><button class="btn sm" data-act="plan">${icon('edit', 'sm')} Cập nhật phương án</button></div>` : ''}</div><div class="card-body">
      <div class="gpmb-figs">${fig('Bồi thường về đất', c.comp_land)}${fig('Bồi thường tài sản', c.comp_assets)}${fig('Hỗ trợ', c.comp_support)}${fig('Thưởng tiến độ', c.comp_bonus)}${fig('Tổng giá trị phương án', c.plan_total, true)}</div>
      <div class="detail-grid mt"><div class="k">Quyết định phê duyệt</div><div>${c.plan_decision_no ? `${c.plan_decision_no}${c.plan_decision_date ? `, ngày ${fmtDate(c.plan_decision_date)}` : ''}` : html`<span class="muted">Chưa phê duyệt</span>`}</div>
        <div class="k">Ghi chú</div><div class="pre">${c.plan_note || ''}</div></div></div></div>
    <div class="card"><div class="card-head">${icon('database')}<h3>Chi trả từng lần</h3>${c.perms.pay ? html`<div class="actions"><button class="btn sm primary" data-act="pay">${icon('plus', 'sm')} Ghi nhận chi trả</button></div>` : ''}</div>
      ${table([
    { label: 'Ngày chi trả', render: (p) => fmtDate(p.pay_date) }, { label: 'Số tiền (đồng)', cls: 'num', render: (p) => money(p.amount) },
    { label: 'Chứng từ', key: 'voucher_no' }, { label: 'Nội dung', render: (p) => html`<span class="small">${p.content || ''}</span>` },
    { label: 'Người ghi nhận', render: (p) => html`<span class="small">${p.created_by_name || ''}</span>` },
    c.perms.pay ? { label: '', render: (p) => actBtn('pay-del', p.id, 'Xóa lần chi trả', 'trash') } : null,
  ].filter(Boolean), c.payments, { emptyText: 'Chưa chi trả lần nào' })}</div>
  </div><div class="stack">
    <div class="card"><div class="card-head">${icon('pie-chart')}<h3>Tình hình chi trả</h3></div><div class="card-body">
      ${fig('Đã chi trả', c.paid_total, true)}${fig('Còn lại', c.remaining)}
      <div class="mt">${progressBar(c.plan_total ? (c.paid_total / c.plan_total) * 100 : 0, 'green')}</div>
      ${c.overdue_payment ? html`<div class="mt">${badge(`Quá ${m.options.payment_days} ngày kể từ ngày phê duyệt phương án chưa chi trả`, 'red')}</div>` : ''}</div></div>
  </div></div>`);
  on(box, 'click', '[data-act=plan]', async () => {
    const r = await formModal({
      title: 'Phương án bồi thường, hỗ trợ', size: 'lg',
      fields: [
        { name: 'comp_land', label: 'Bồi thường về đất (đồng)', type: 'number', min: 0, step: 1 }, { name: 'comp_assets', label: 'Bồi thường tài sản (đồng)', type: 'number', min: 0, step: 1 },
        { name: 'comp_support', label: 'Hỗ trợ (đồng)', type: 'number', min: 0, step: 1 }, { name: 'comp_bonus', label: 'Thưởng tiến độ (đồng)', type: 'number', min: 0, step: 1 },
        { name: 'total_view', type: 'html', html: html`<div class="small" data-total></div>` },
        { name: 'plan_decision_no', label: 'Số quyết định phê duyệt phương án' }, { name: 'plan_decision_date', label: 'Ngày quyết định', type: 'date', max: todayStr() },
        { name: 'plan_note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      ],
      values: c,
      onChange: (v, form) => { const s = ['comp_land', 'comp_assets', 'comp_support', 'comp_bonus'].reduce((t, k) => t + (Number(v[k]) || 0), 0); const b = $('[data-total]', form.container); if (b) b.textContent = `Tổng giá trị phương án: ${fmtNum(s)} đồng`; },
      onSubmit: async (v) => { const body = { ...v }; delete body.total_view; return api.put(`/gpmb/cases/${c.id}/plan`, body); },
    });
    if (r) { toast('Đã lưu phương án', 'success'); reload(); }
  });
  on(box, 'click', '[data-act=pay]', async () => {
    const r = await formModal({
      title: 'Ghi nhận chi trả', size: 'sm',
      intro: html`<div class="small muted">Còn lại theo phương án: <b>${money(c.remaining)}</b> đồng</div>`,
      fields: [
        { name: 'pay_date', label: 'Ngày chi trả', type: 'date', required: true, full: true, max: todayStr() },
        { name: 'amount', label: 'Số tiền (đồng)', type: 'number', min: 1, step: 1, required: true, full: true },
        { name: 'voucher_no', label: 'Số chứng từ chi trả', full: true }, { name: 'content', label: 'Nội dung', type: 'textarea', rows: 2 },
      ],
      values: { pay_date: todayStr(), amount: c.remaining > 0 ? c.remaining : null },
      onSubmit: async (v) => api.post(`/gpmb/cases/${c.id}/payments`, v),
    });
    if (r) { toast('Đã ghi nhận chi trả', 'success'); reload(); }
  });
  on(box, 'click', '[data-act=pay-del]', async (e, t) => {
    if (!(await confirmDialog('Xóa lần chi trả này?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/gpmb/payments/${Number(t.dataset.id)}`); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
  });
}

function handoverTab(box, { m, c, reload }) {
  const row = (k, v) => html`<div class="k">${k}</div><div>${v || html`<span class="muted">—</span>`}</div>`;
  const can = c.perms.edit;
  const cat = m.catalogs;
  const card = (ic, title, act, inner) => html`<div class="card"><div class="card-head">${icon(ic)}<h3>${title}</h3>${can ? html`<div class="actions"><button class="btn sm" data-act="${act}">${icon('edit', 'sm')} Cập nhật</button></div>` : ''}</div><div class="card-body"><div class="detail-grid">${inner}</div></div></div>`;
  box.innerHTML = String(html`<div class="grid c2">
    ${card('home', 'Tái định cư', 'tdc', html`${row('Hình thức', c.tdc_form_name)}${row('Nguyện vọng', [c.tdc_wish1, c.tdc_wish2, c.tdc_wish3].filter(Boolean).map((w, i) => `${i + 1}) ${w}`).join('; '))}
      ${row('Trạng thái', c.tdc_status_name)}${row('QĐ bố trí', c.tdc_decision_no ? `${c.tdc_decision_no}${c.tdc_decision_date ? `, ngày ${fmtDate(c.tdc_decision_date)}` : ''}` : '')}
      ${row('Ngày bàn giao tái định cư', fmtDate(c.tdc_handover_date))}${row('Ghi chú', c.tdc_note)}`)}
    ${card('map-pin', 'Bàn giao mặt bằng', 'handover', html`${row('Trạng thái', c.handover_status_name)}${row('Ngày bàn giao', fmtDate(c.handover_date))}
      ${row('Biên bản số', c.handover_record_no)}${row('Diện tích đã bàn giao', area(c.handover_area))}${row('Ghi chú', c.handover_note)}`)}
    ${card('alert', 'Cưỡng chế thu hồi đất', 'enforce', html`${row('Có cưỡng chế', c.enforce ? 'Có' : 'Không')}${c.enforce ? html`${row('QĐ cưỡng chế', c.enforce_decision_no ? `${c.enforce_decision_no}${c.enforce_decision_date ? `, ngày ${fmtDate(c.enforce_decision_date)}` : ''}` : '')}
      ${row('Ngày thực hiện', fmtDate(c.enforce_date))}${row('Ghi chú', c.enforce_note)}` : ''}`)}
  </div>`);
  const edit = async (title, fields, onChange) => {
    const r = await formModal({ title, size: 'lg', fields, values: c, onChange, onSubmit: async (v) => api.put(`/gpmb/cases/${c.id}`, Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x === null && typeof c[k] === 'string' ? '' : x]))) });
    if (r) { toast('Đã lưu', 'success'); reload(); }
  };
  on(box, 'click', '[data-act=tdc]', () => edit('Tái định cư', [
    { name: 'tdc_form', label: 'Hình thức tái định cư', type: 'select', options: opts(cat.tdc_forms) }, { name: 'tdc_status', label: 'Trạng thái', type: 'select', options: opts(cat.tdc_statuses) },
    { name: 'tdc_wish1', label: 'Nguyện vọng 1' }, { name: 'tdc_wish2', label: 'Nguyện vọng 2' }, { name: 'tdc_wish3', label: 'Nguyện vọng 3' },
    { name: 'tdc_decision_no', label: 'Số QĐ bố trí tái định cư' }, { name: 'tdc_decision_date', label: 'Ngày quyết định', type: 'date' },
    { name: 'tdc_handover_date', label: 'Ngày bàn giao tái định cư', type: 'date' }, { name: 'tdc_note', label: 'Ghi chú', type: 'textarea', rows: 2 },
  ]));
  on(box, 'click', '[data-act=handover]', () => edit('Bàn giao mặt bằng', [
    { name: 'handover_status', label: 'Trạng thái bàn giao', type: 'select', options: opts(cat.handover_statuses) },
    { name: 'handover_date', label: 'Ngày bàn giao', type: 'date', max: todayStr() }, { name: 'handover_record_no', label: 'Số biên bản bàn giao' },
    { name: 'handover_area', label: 'Diện tích đã bàn giao (m²)', type: 'number', min: 0, step: 0.1, help: c.recover_area ? `Diện tích thu hồi: ${fmtNum(c.recover_area, 1)} m²` : '' },
    { name: 'handover_note', label: 'Ghi chú (hiện trạng, đất dôi dư…)', type: 'textarea', rows: 2 },
  ]));
  on(box, 'click', '[data-act=enforce]', () => edit('Cưỡng chế thu hồi đất', [
    { name: 'enforce', label: 'Cưỡng chế', type: 'checkbox', checkLabel: 'Hồ sơ phải cưỡng chế thu hồi đất' },
    { name: 'enforce_decision_no', label: 'Số QĐ cưỡng chế' }, { name: 'enforce_decision_date', label: 'Ngày quyết định', type: 'date' },
    { name: 'enforce_date', label: 'Ngày thực hiện cưỡng chế', type: 'date' }, { name: 'enforce_note', label: 'Ghi chú', type: 'textarea', rows: 2 },
  ], (v, form) => ['enforce_decision_no', 'enforce_decision_date', 'enforce_date', 'enforce_note'].forEach((k) => form.show(k, !!v.enforce))));
}

async function filesTab(box, { c, reload }) {
  let files = [];
  try { files = await api.get('/files', { entity: 'gpmb_case', entity_id: c.id }); } catch (e) { box.innerHTML = String(html`<div class="card">${empty(e.message, 'lock')}</div>`); return; }
  files.forEach((f) => { f.canDelete = c.perms.edit; });
  box.innerHTML = String(html`<div class="card"><div class="card-head">${icon('paperclip')}<h3>Tệp hồ sơ (${files.length})</h3>
      ${c.perms.edit ? html`<div class="actions"><label class="btn sm">${icon('upload', 'sm')} Tải lên<input type="file" multiple hidden data-up></label></div>` : ''}</div>
    <div class="card-body"><div class="small muted mb">Biên bản kiểm đếm, bản vẽ, giấy tờ pháp lý, quyết định, chứng từ chi trả. Chỉ cán bộ phụ trách trong phạm vi Tổ và người có quyền tài chính xem, tải được.</div>
      <div class="files-list">${files.length ? files.map((f) => html`${fileLink(f)}<div class="small muted" style="margin:-2px 0 4px 26px">${f.uploaded_by_name || ''}, ${relTime(f.created_at)}</div>`) : html`<div class="muted small">Chưa có tệp</div>`}</div></div></div>`);
  const up = $('[data-up]', box);
  if (up) up.addEventListener('change', async () => {
    try {
      const res = await api.upload(up.files);
      await api.post(`/gpmb/cases/${c.id}/files`, { file_ids: res.map((f) => f.id) });
      toast('Đã tải lên', 'success'); reload();
    } catch (e) { toastError(e); }
  });
  on(box, 'click', '[data-del-file]', async (e, t) => {
    if (!(await confirmDialog('Xóa tệp này khỏi hồ sơ?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/gpmb/cases/${c.id}/files/${t.dataset.delFile}`); toast('Đã xóa tệp', 'success'); reload(); } catch (err) { toastError(err); }
  });
}

// =====================================================================================================
// NHẬP TỪ EXCEL
// =====================================================================================================
async function importPage(el, ctx) {
  css();
  let m; try { m = await meta(); } catch (e) { noAccess(el, e); return; }
  ctx.setTitle('Nhập hồ sơ từ Excel');
  if (!m.perms.manage) { el.innerHTML = String(html`${shell(m, 'cases')}<div class="card">${empty('Chỉ cán bộ bồi thường (quyền gpmb.manage) được nhập hồ sơ', 'lock')}</div>`); return; }
  let fileB64 = null; let preview = null;
  el.innerHTML = String(html`${shell(m, 'import', { sub: 'Nhập danh sách hồ sơ hộ, tổ chức từ tệp Excel (.xlsx): xem trước, kiểm trùng tờ/thửa trong cùng dự án rồi mới nhập' })}
    <div class="card mb"><div class="card-body"><div class="form-grid">
      <div class="field"><label class="lbl" for="gi-p">Dự án <span class="req">*</span></label><select id="gi-p" data-p><option value="">— Chọn dự án —</option>${m.projects.map((p) => html`<option value="${p.id}" ${String(ctx.query.project_id) === String(p.id) ? raw('selected') : ''}>${p.label}</option>`)}</select></div>
      <div class="field"><label class="lbl" for="gi-f">Tệp Excel (.xlsx)</label><input id="gi-f" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" data-file></div>
    </div>
    <div class="row mt wrap"><button class="btn" data-act="tpl">${icon('download', 'sm')} Tải tệp mẫu</button><button class="btn primary" data-act="preview">${icon('eye', 'sm')} Xem trước</button>
      <span class="small muted">Cột bắt buộc: Chủ sử dụng, Số tờ, Số thửa. Nhiều người trong một ô cách nhau dấu chấm phẩy. Mã hồ sơ để trống sẽ tự sinh.</span></div></div></div>
    <div data-result></div>`);
  const result = $('[data-result]', el);
  const readFile = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('Không đọc được tệp')); r.readAsDataURL(f); });
  const draw = () => {
    if (!preview) { result.innerHTML = ''; return; }
    const pv = preview;
    const okRows = pv.rows.filter((x) => !x.errors.length);
    result.innerHTML = String(html`<div class="grid c4 mb">
        <div class="card stat"><span class="val">${pv.counts.total}</span><span class="lbl">Dòng dữ liệu (trang tính “${pv.sheet}”, tiêu đề ở dòng ${pv.header_row})</span></div>
        <div class="card stat tone-green"><span class="val">${pv.counts.ok}</span><span class="lbl">Hợp lệ, sẵn sàng nhập</span></div>
        <div class="card stat tone-orange"><span class="val">${pv.counts.duplicate}</span><span class="lbl">Trùng tờ/thửa (đã có trong dự án hoặc trong tệp)</span></div>
        <div class="card stat tone-red"><span class="val">${pv.counts.error}</span><span class="lbl">Lỗi, sẽ bỏ qua</span></div></div>
      <div class="card mb"><div class="card-body small"><b>Cột đã nhận:</b> ${pv.mapped.map((x) => `${x.label} (“${x.column}”)`).join('; ')}${pv.missing.length ? html`<div class="muted mt">Cột không có trong tệp: ${pv.missing.join('; ')}</div>` : ''}</div></div>
      ${table([
    { label: 'Dòng', key: 'row' }, { label: 'Mã hồ sơ', render: (x) => x.data.code || html`<span class="muted small">Tự sinh</span>` },
    { label: 'Chủ sử dụng', render: (x) => html`<span class="small">${x.data.owners.map((o) => o.full_name).join('; ')}</span>` },
    { label: 'Địa chỉ', render: (x) => html`<span class="small">${[x.data.house_no, x.data.street, nameIn(m.catalogs.quarters, x.data.quarter)].filter(Boolean).join(', ')}</span>` },
    { label: 'Tờ, thửa', render: (x) => `${x.data.map_sheet || '?'} / ${x.data.parcel_no || '?'}` },
    { label: 'DT thu hồi', cls: 'num', render: (x) => (isNum(x.data.recover_area) ? fmtNum(x.data.recover_area, 1) : '') },
    { label: 'Kiểm tra', render: (x) => html`${x.errors.map((er) => html`<div>${badge(er, 'red')}</div>`)}${x.duplicate ? html`<div>${badge(x.duplicate === 'db' ? `Trùng hồ sơ ${x.dup_with}` : `Trùng ${x.dup_with}`, 'orange')}</div>` : ''}${x.warnings.map((w) => html`<div class="small muted">${w}</div>`)}${!x.errors.length && !x.duplicate ? badge('Hợp lệ', 'green') : ''}` },
  ], pv.rows, { emptyText: 'Không có dòng dữ liệu' })}
      <div class="row mt wrap"><label class="check"><input type="checkbox" data-incdup> Nhập cả các dòng trùng tờ/thửa</label>
        <button class="btn primary ml-auto" data-act="commit" ${okRows.length ? '' : raw('disabled')}>${icon('upload', 'sm')} Nhập hồ sơ</button></div>`);
  };
  const projectId = () => Number($('[data-p]', el).value) || null;
  on(el, 'click', '[data-act=tpl]', () => download('/api/gpmb/import/template'));
  on(el, 'change', '[data-file]', () => { fileB64 = null; preview = null; draw(); });
  on(el, 'change', '[data-p]', () => { preview = null; draw(); });
  on(el, 'click', '[data-act=preview]', async (e, t) => {
    const f = $('[data-file]', el).files[0];
    if (!projectId()) { toast('Chọn dự án', 'warning'); return; }
    if (!f) { toast('Chọn tệp Excel', 'warning'); return; }
    if (f.size > 3.5 * 1024 * 1024) { toast('Tệp quá lớn (tối đa khoảng 3,5 MB). Hãy tách thành nhiều tệp.', 'warning'); return; }
    t.disabled = true;
    try { fileB64 = await readFile(f); preview = await api.post('/gpmb/import/preview', { project_id: projectId(), file_b64: fileB64 }); draw(); } catch (err) { toastError(err); } finally { t.disabled = false; }
  });
  on(el, 'click', '[data-act=commit]', async (e, t) => {
    if (!preview || !fileB64) return;
    const inc = $('[data-incdup]', el).checked;
    const n = preview.counts.ok + (inc ? preview.counts.duplicate : 0);
    if (!(await confirmDialog(`Nhập ${n} hồ sơ vào dự án đã chọn? Các dòng lỗi${inc ? '' : ', dòng trùng tờ/thửa'} sẽ bị bỏ qua.`, { okText: 'Nhập' }))) return;
    t.disabled = true;
    try {
      const r = await api.post('/gpmb/import/commit', { project_id: projectId(), file_b64: fileB64, include_duplicates: inc });
      toast(`Đã nhập ${r.created} hồ sơ, bỏ qua ${r.skipped} dòng`, 'success');
      ctx.navigate(`/gpmb?project_id=${projectId()}`);
    } catch (err) { toastError(err); t.disabled = false; }
  });
}

// =====================================================================================================
// BÁO CÁO TIẾN ĐỘ GPMB
// =====================================================================================================
async function reportPage(el, ctx) {
  css();
  let m; try { m = await meta(); } catch (e) { noAccess(el, e); return; }
  ctx.setTitle('Báo cáo tiến độ GPMB');
  const q = ctx.query;
  const d = await api.get('/gpmb/report', { project_id: q.project_id });
  const stages = [['counted', 'Đã kiểm đếm'], ['listed', 'Đã niêm yết dự thảo phương án'], ['approved', 'Đã phê duyệt phương án'], ['paid', 'Đã chi trả'], ['recovered_decision', 'Đã có QĐ thu hồi đất'], ['handed', 'Đã bàn giao mặt bằng']];
  const visual = (x) => html`<div class="gpmb-funnel">${stages.map(([k, label]) => html`<div class="bar-row"><span>${label}</span>${progressBar(x.total ? (x[k] / x.total) * 100 : 0, k === 'handed' ? 'green' : '')}<span class="num small">${x[k]}/${x.total}</span></div>`)}
    <div class="bar-row"><span>Diện tích đã bàn giao</span>${progressBar(x.area_pct, 'green')}<span class="num small">${fmtNum(x.area_pct, 1)}%</span></div></div>`;
  const cell = (c, v) => (c.type === 'number' ? (isNum(v) ? fmtNum(v, c.key.startsWith('area') ? 1 : 0) : '') : (v ?? ''));
  const repTable = (rows, firstKey, firstLabel) => {
    const cols = [{ key: firstKey, label: firstLabel }, ...d.columns.slice(1)];
    return html`<div class="table-wrap gpmb-rep"><table class="table"><thead><tr>${cols.map((c) => html`<th class="${c.type === 'number' ? 'num' : ''}">${c.label}</th>`)}</tr></thead>
      <tbody>${rows.map((r) => html`<tr>${cols.map((c) => html`<td class="${c.type === 'number' ? 'num' : ''}">${cell(c, r[c.key])}</td>`)}</tr>`)}</tbody></table></div>`;
  };
  const org = store.meta || {};
  el.innerHTML = String(html`${shell(m, 'report', { sub: 'Tổng hợp tiến độ bồi thường, giải phóng mặt bằng theo dự án và theo Tổ phụ trách', actions: html`<button class="btn" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button><button class="btn" data-act="print">${icon('printer', 'sm')} In</button>` })}
    <div class="filters gpmb-filters no-print"><select data-f="project_id" aria-label="Dự án"><option value="">Tất cả dự án</option>${m.projects.map((p) => html`<option value="${p.id}" ${String(q.project_id) === String(p.id) ? raw('selected') : ''}>${p.label}</option>`)}</select>
      ${d.money ? '' : html`<span class="small muted">Số tiền chi trả chỉ hiển thị với người có quyền tài chính (gpmb.finance).</span>`}</div>
    <div class="print-only gpmb-print-head"><div>${String(org.parentOrg || '').toUpperCase()}<br><b>${String(org.orgName || '').toUpperCase()}</b></div><div><i>Ngày lập: ${fmtDate(todayStr())}</i></div></div>
    <h2 class="gpmb-rep-title">BÁO CÁO TIẾN ĐỘ BỒI THƯỜNG, GIẢI PHÓNG MẶT BẰNG</h2>
    ${d.rows.length ? html`
      <div class="grid c4 mb">
        <div class="card stat"><span class="val">${fmtNum(d.total.total)}</span><span class="lbl">Tổng hồ sơ</span></div>
        <div class="card stat tone-green"><span class="val">${fmtNum(d.total.handed)}</span><span class="lbl">Đã bàn giao mặt bằng</span></div>
        <div class="card stat"><span class="val">${fmtNum(d.total.area_handed, 1)}/${fmtNum(d.total.area_total, 1)}</span><span class="lbl">Diện tích đã bàn giao trên tổng (m²), ${fmtNum(d.total.area_pct, 1)}%</span></div>
        ${d.money ? html`<div class="card stat"><span class="val">${fmtNum(d.total.paid_amount)}</span><span class="lbl">Đã chi trả (đồng) / ${fmtNum(d.total.plan_total)} theo phương án</span></div>`
    : html`<div class="card stat ${d.total.blocked ? 'tone-orange' : ''}"><span class="val">${fmtNum(d.total.blocked)}</span><span class="lbl">Hồ sơ vướng mắc</span></div>`}
      </div>
      <div class="grid c2 mb">${d.rows.map((x) => html`<div class="card gpmb-proj"><div class="card-head">${icon('map-pin')}<h3>${x.project}</h3><div class="actions small muted">${x.total} hồ sơ</div></div><div class="card-body">${visual(x)}
        ${x.blocked ? html`<div class="small mt">${badge(`${x.blocked} vướng mắc`, 'orange')} <span class="muted">${x.issues_text}</span></div>` : ''}
        ${x.overdue_payment ? html`<div class="small mt">${badge(`${x.overdue_payment} quá hạn chi trả`, 'red')}</div>` : ''}</div></div>`)}</div>
      <h3 class="mb">Bảng tổng hợp theo dự án</h3>${repTable(d.rows, 'project', 'Dự án')}
      ${d.teams.length ? html`<h3 class="mb mt">Theo Tổ phụ trách</h3>${repTable(d.teams, 'team', 'Tổ phụ trách')}` : ''}` : html`<div class="card">${empty('Chưa có hồ sơ bồi thường, GPMB')}</div>`}`);
  on(el, 'change', '[data-f=project_id]', (e, t) => ctx.setQuery({ project_id: t.value }));
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-act=xlsx]', () => download(`/api/gpmb/report${qs({ project_id: q.project_id, format: 'xlsx' })}`));
}

// =====================================================================================================
// CẤU HÌNH
// =====================================================================================================
async function settingsPage(el, ctx) {
  css();
  let m; try { m = await meta(); } catch (e) { noAccess(el, e); return; }
  ctx.setTitle('Cấu hình Bồi thường – GPMB');
  const s = await api.get('/gpmb/settings');
  const can = s.can_edit; const o = s.options;
  const reload = async () => { await meta(true); ctx.navigate('/gpmb/settings'); };
  const row = (k, v, note) => html`<div class="k">${k}</div><div>${v}${note ? html`<div class="small muted">${note}</div>` : ''}</div>`;
  el.innerHTML = String(html`${shell(m, 'settings', { sub: 'Danh mục bước tiến trình, loại đất, pháp lý, tài sản, tái định cư, vướng mắc; phân Tổ; thời hạn cảnh báo' })}
    <div class="notice mb">Các thời hạn, danh mục dưới đây là giá trị mặc định kèm căn cứ tham khảo (Luật Đất đai 2024, Nghị định 88/2024/NĐ-CP, quy trình đang dùng), cần Phòng HCTH, Tổ Pháp chế xác nhận.</div>
    <div class="card mb"><div class="card-head">${icon('settings')}<h3>Tham số</h3>${can ? html`<div class="actions"><button class="btn sm" data-act="options">${icon('edit', 'sm')} Sửa</button></div>` : ''}</div><div class="card-body"><div class="detail-grid">
      ${row('Giới hạn theo Tổ', o.restrict_team ? 'Có: cán bộ thuộc Tổ bồi thường chỉ cập nhật, xem CCCD, điện thoại của hồ sơ thuộc Tổ mình' : 'Không giới hạn', s.options_basis.restrict_team)}
      ${row('Các Tổ bồi thường', s.teams.map((t) => t.name).join(', ') || 'Chưa có')}
      ${row('Cảnh báo quá hạn chi trả', `${o.payment_days} ngày kể từ ngày phê duyệt phương án`, s.options_basis.payment_days)}
      ${row('Thời gian niêm yết dự thảo', `${o.listing_days} ngày`, s.options_basis.listing_days)}
      ${row('Thông báo thu hồi đất nông nghiệp', `trước ${o.notice_days_agri} ngày`, s.options_basis.notice_days_agri)}
      ${row('Thông báo thu hồi đất phi nông nghiệp', `trước ${o.notice_days_nonagri} ngày`, s.options_basis.notice_days_nonagri)}
    </div></div></div>
    <div class="grid c2">${s.catalogs.map((c) => html`<div class="card"><div class="card-head">${icon('list')}<h3>${c.label}</h3>${c.customized ? badge('Đã tùy chỉnh', 'cyan') : badge('Mặc định', 'gray')}
      ${can ? html`<div class="actions"><button class="btn sm" data-act="cat" data-key="${c.key}">${icon('edit', 'sm')} Sửa</button>${c.customized ? html`<button class="btn sm ghost" data-act="cat-reset" data-key="${c.key}" title="Khôi phục mặc định">${icon('undo', 'sm')}</button>` : ''}</div>` : ''}</div>
      <div class="card-body"><div class="small muted mb">${c.basis}</div><div class="gpmb-cat-list">${c.items.map((it) => html`<div>${c.stepList ? html`<span class="gpmb-no">${it.no || ''}</span>` : html`<span class="gpmb-no">${it.code}</span>`} ${it.name}${it.milestone ? html` ${badge(s.milestones[it.milestone], 'blue')}` : ''}</div>`)}</div></div></div>`)}</div>`);
  on(el, 'click', '[data-act=options]', async () => {
    const r = await formModal({
      title: 'Tham số Bồi thường – GPMB', size: 'lg',
      fields: [
        { name: 'restrict_team', label: 'Giới hạn theo Tổ', type: 'checkbox', checkLabel: 'Cán bộ thuộc Tổ bồi thường chỉ cập nhật hồ sơ của Tổ mình', full: true },
        { name: 'team_dept_ids', label: 'Các Tổ bồi thường (để trống: các Tổ có mã TOBT1 đến TOBT4)', type: 'checks', options: s.departments.map((d) => ({ value: d.id, label: d.name })) },
        { name: 'payment_days', label: 'Cảnh báo quá hạn chi trả sau (ngày)', type: 'number', min: 0, max: 365, required: true },
        { name: 'listing_days', label: 'Thời gian niêm yết dự thảo (ngày)', type: 'number', min: 0, max: 365, required: true },
        { name: 'notice_days_agri', label: 'Thông báo thu hồi đất nông nghiệp trước (ngày)', type: 'number', min: 0, max: 730, required: true },
        { name: 'notice_days_nonagri', label: 'Thông báo thu hồi đất phi nông nghiệp trước (ngày)', type: 'number', min: 0, max: 730, required: true },
      ],
      values: { ...o, team_dept_ids: (o.team_dept_ids || []).map(String) },
      onSubmit: async (v) => api.put('/gpmb/settings/options', { ...v, team_dept_ids: (v.team_dept_ids || []).map(Number) }),
    });
    if (r) { toast('Đã lưu tham số', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=cat]', (e, t) => { const c = s.catalogs.find((x) => x.key === t.dataset.key); if (c) catalogEditor(c, s, reload); });
  on(el, 'click', '[data-act=cat-reset]', async (e, t) => {
    const c = s.catalogs.find((x) => x.key === t.dataset.key);
    if (!c || !(await confirmDialog(`Khôi phục danh mục “${c.label}” về mặc định? Các mục đã tùy chỉnh sẽ mất${c.stepList ? '; ngày hoàn thành đã ghi cho các bước có mã trùng vẫn được giữ' : ''}.`, { danger: true, okText: 'Khôi phục' }))) return;
    try { await api.del(`/gpmb/settings/catalogs/${c.key}`); toast('Đã khôi phục mặc định', 'success'); reload(); } catch (err) { toastError(err); }
  });
}

function catalogEditor(cat, s, onSaved) {
  let items = cat.items.map((x) => ({ ...x }));
  const msOpts = [{ value: '', label: 'Không' }, ...Object.entries(s.milestones).map(([value, label]) => ({ value, label }))];
  const mm = modal({
    title: `Sửa danh mục: ${cat.label}`, size: 'xl', body: html`<div data-body></div>`,
    footer: html`<button class="btn left" data-add type="button">${icon('plus', 'sm')} Thêm dòng</button><button class="btn" data-close type="button">Hủy</button><button class="btn primary" data-save type="button">Lưu danh mục</button>`,
  });
  const body = $('[data-body]', mm.el);
  const draw = () => {
    body.innerHTML = String(html`<div class="small muted mb">${cat.basis}${cat.stepList ? ' Mã bước dùng để lưu ngày hoàn thành: không đổi mã của bước đã dùng; bước mới để trống mã sẽ được tự sinh.' : ''}</div>
      <div class="table-wrap"><table class="table gpmb-cat-edit"><thead><tr>${cat.stepList ? html`<th>Số bước</th>` : ''}<th>Mã</th><th>Tên</th>${cat.stepList ? html`<th>Mốc báo cáo</th>` : html`<th>Ghi chú</th>`}<th></th></tr></thead>
      <tbody>${items.map((it, i) => html`<tr data-i="${i}">${cat.stepList ? html`<td><input data-k="no" value="${it.no || ''}" maxlength="10" aria-label="Số bước" style="width:70px"></td>` : ''}
        <td><input data-k="code" value="${it.code || ''}" maxlength="30" aria-label="Mã"></td><td><input data-k="name" value="${it.name || ''}" maxlength="300" aria-label="Tên"></td>
        ${cat.stepList ? html`<td><select data-k="milestone" aria-label="Mốc báo cáo">${msOpts.map((o) => html`<option value="${o.value}" ${(it.milestone || '') === o.value ? raw('selected') : ''}>${o.label}</option>`)}</select></td>` : html`<td><input data-k="note" value="${it.note || ''}" maxlength="500" aria-label="Ghi chú"></td>`}
        <td class="nowrap"><button class="btn xs ghost" data-up="${i}" type="button" title="Lên">${icon('arrow-up', 'sm')}</button><button class="btn xs ghost" data-down="${i}" type="button" title="Xuống">${icon('arrow-down', 'sm')}</button><button class="btn xs ghost" data-rm="${i}" type="button" title="Xóa dòng">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>`);
  };
  const sync = () => { $$('tr[data-i]', body).forEach((tr) => { const i = Number(tr.dataset.i); $$('[data-k]', tr).forEach((inp) => { items[i][inp.dataset.k] = inp.value; }); }); };
  on(mm.el, 'click', '[data-add]', () => { sync(); items.push({ code: '', name: '' }); draw(); });
  on(mm.el, 'click', '[data-rm]', (e, t) => { sync(); items.splice(Number(t.dataset.rm), 1); draw(); });
  on(mm.el, 'click', '[data-up]', (e, t) => { sync(); const i = Number(t.dataset.up); if (i > 0) [items[i - 1], items[i]] = [items[i], items[i - 1]]; draw(); });
  on(mm.el, 'click', '[data-down]', (e, t) => { sync(); const i = Number(t.dataset.down); if (i < items.length - 1) [items[i + 1], items[i]] = [items[i], items[i + 1]]; draw(); });
  on(mm.el, 'click', '[data-save]', async (e, t) => {
    sync();
    const clean = items.filter((x) => String(x.name || '').trim() || String(x.code || '').trim());
    t.disabled = true;
    try { await api.put(`/gpmb/settings/catalogs/${cat.key}`, { items: clean }); toast('Đã lưu danh mục', 'success'); mm.close(); onSaved(); } catch (err) { toastError(err); t.disabled = false; }
  });
  draw();
}

export default {
  routes: [
    { path: '/gpmb', render: listPage },
    { path: '/gpmb/cases/:id', render: casePage },
    { path: '/gpmb/import', render: importPage },
    { path: '/gpmb/report', render: reportPage },
    { path: '/gpmb/settings', render: settingsPage },
  ],
};
