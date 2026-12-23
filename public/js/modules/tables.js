// Giao diện module BẢNG DỮ LIỆU: danh sách bảng, bảng (lưới có sửa trực tiếp, Kanban theo cột chọn một), lọc nhiều điều kiện,
// sắp xếp, tìm, phân trang, chế độ xem đã lưu, bản ghi (biểu mẫu, nhật ký sửa, trao đổi), cột (kể cả công thức, liên kết),
// phân quyền, thùng rác, nhập Excel/dán dữ liệu có ánh xạ cột, xuất Excel, biểu mẫu công khai, cấu hình quản trị.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, badge, fmtDate, fmtDateTime, fmtNum, fmtSize, pageHead, empty, modal, formModal, confirmDialog,
  toast, toastError, download, qs, debounce, userPicker, renderFields, dropdownMenu, loadCss, pager, userCell, el, unaccent, relTime,
  copyText,
} from '../core/ui.js';
import { mountComments } from '../core/components.js';

const css = () => loadCss('/css/m-tables.css');
const ROLE_LABEL = { manager: 'Quản lý', editor: 'Biên tập', viewer: 'Xem' };
const ROLE_COLOR = { manager: 'blue', editor: 'green', viewer: 'gray' };
const SOURCE_LABEL = { app: 'Nhập tay', import: 'Nhập Excel', form: 'Biểu mẫu công khai', automation: 'Liên kết tự động', service: 'Module khác', test: 'Dữ liệu thử' };
const SYS = [
  { key: '_seq', name: 'Số thứ tự', type: 'number' }, { key: '_created_at', name: 'Ngày tạo', type: 'date' },
  { key: '_updated_at', name: 'Ngày cập nhật', type: 'date' }, { key: '_created_by', name: 'Người tạo', type: 'user' },
];
const OPS = {
  text: [['contains', 'có chứa'], ['not_contains', 'không chứa'], ['eq', 'là'], ['neq', 'khác'], ['starts', 'bắt đầu bằng'], ['empty', 'để trống'], ['not_empty', 'có giá trị']],
  number: [['eq', 'bằng'], ['neq', 'khác'], ['gt', 'lớn hơn'], ['gte', 'lớn hơn hoặc bằng'], ['lt', 'nhỏ hơn'], ['lte', 'nhỏ hơn hoặc bằng'], ['empty', 'để trống'], ['not_empty', 'có giá trị']],
  date: [['eq', 'đúng ngày'], ['lt', 'trước ngày'], ['gt', 'sau ngày'], ['between', 'trong khoảng'], ['today', 'hôm nay'], ['overdue', 'đã qua (trước hôm nay)'], ['empty', 'để trống'], ['not_empty', 'có giá trị']],
  select: [['eq', 'là'], ['neq', 'không là'], ['empty', 'để trống'], ['not_empty', 'có giá trị']],
  multiselect: [['has', 'có'], ['not_has', 'không có'], ['empty', 'để trống'], ['not_empty', 'có giá trị']],
  checkbox: [['checked', 'được đánh dấu'], ['unchecked', 'chưa đánh dấu']],
  user: [['eq', 'là'], ['neq', 'không là'], ['empty', 'để trống'], ['not_empty', 'có giá trị']],
  link: [['empty', 'để trống'], ['not_empty', 'có giá trị']],
  file: [['empty', 'không có tệp'], ['not_empty', 'có tệp']],
};
const opsFor = (type) => OPS[type === 'longtext' ? 'text' : (['currency', 'formula'].includes(type) ? 'number' : type)] || OPS.text;
const NOVALUE = new Set(['empty', 'not_empty', 'checked', 'unchecked', 'today', 'overdue']);
const k = (id) => `c${id}`;

let metaCache = null;
async function meta(force = false) { if (!metaCache || force) metaCache = await api.get('/tables/meta'); return metaCache; }

// =====================================================================================================
// HIỂN THỊ GIÁ TRỊ Ô
// =====================================================================================================
const choiceColor = (col, label) => ((col.options.choices || []).find((c) => c.label === label) || {}).color || 'gray';
function cellView(col, rec, { short = true } = {}) {
  const v = rec.data[k(col.id)];
  switch (col.type) {
    case 'number': case 'currency': case 'formula': return typeof v === 'number' ? fmtNum(v, col.options.decimals ?? 2) : '';
    case 'date': return v ? (String(v).length > 10 ? fmtDateTime(v) : fmtDate(v)) : '';
    case 'select': return v ? badge(v, choiceColor(col, v)) : '';
    case 'multiselect': return (v || []).map((x) => html`${badge(x, choiceColor(col, x))} `);
    case 'checkbox': return v ? html`<span class="tb-check" title="Có">${icon('check', 'sm')}</span>` : '';
    case 'user': {
      const ids = Array.isArray(v) ? v : (v ? [v] : []);
      if (!ids.length) return '';
      if (ids.length === 1) return userCell(ids[0]);
      return ids.map((id) => html`<span class="chip sm">${(store.user(id) || {}).full_name || `#${id}`}</span>`);
    }
    case 'file': {
      const fs = (rec.files && rec.files[k(col.id)]) || [];
      if (!fs.length) return '';
      return short ? html`<span class="muted nowrap">${icon('paperclip', 'sm')} ${fs.length} tệp</span>`
        : fs.map((f) => html`<div class="file-row">${icon('paperclip', 'sm')}<a class="name" href="/api/files/${f.id}">${f.original_name}</a><span class="muted small">${fmtSize(f.size)}</span></div>`);
    }
    case 'link': {
      const ls = (rec.links && rec.links[k(col.id)]) || [];
      return ls.map((l) => html`<span class="chip sm tb-link" title="${(l.lookups || []).map((x) => `${x.name}: ${x.text}`).join('; ')}">${l.hidden ? 'Bản ghi được liên kết' : (l.missing ? `#${l.id}` : l.label)}${!short && l.lookups && l.lookups.length ? html`<span class="muted small">, ${l.lookups.map((x) => x.text).join(', ')}</span>` : ''}</span>`);
    }
    case 'longtext': return short && v && v.length > 90 ? `${v.slice(0, 90)}…` : (v ?? '');
    default: return v ?? '';
  }
}
const numeric = (t) => ['number', 'currency', 'formula'].includes(t);

// =====================================================================================================
// DANH SÁCH BẢNG
// =====================================================================================================
async function renderList(host, ctx) {
  css();
  ctx.setTitle('Bảng dữ liệu');
  const m = await meta(true);
  let q = ctx.query.q || '';
  host.innerHTML = String(html`${pageHead({
    title: 'Bảng dữ liệu', sub: 'Tự tạo bảng theo dõi số liệu, danh mục của phòng; phân quyền theo người hoặc phòng; thu thập dữ liệu qua biểu mẫu công khai',
    actions: html`${m.perms.settings ? html`<button class="btn" data-act="settings">${icon('settings', 'sm')} Cấu hình biểu mẫu công khai</button>` : ''}
      ${m.perms.create ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Tạo bảng</button>` : ''}`,
  })}
  <div class="filters"><input type="search" placeholder="Tìm theo tên, mô tả bảng" value="${q}" data-q aria-label="Tìm bảng"></div>
  <div data-list></div>`);
  const listEl = $('[data-list]', host);
  async function load() {
    const rows = await api.get('/tables', { q });
    if (!rows.length) {
      listEl.innerHTML = String(html`<div class="card">${empty(q ? 'Không tìm thấy bảng phù hợp' : 'Bạn chưa có bảng dữ liệu nào. Bấm "Tạo bảng" để bắt đầu, hoặc đề nghị người quản lý bảng cấp quyền.', 'database')}</div>`);
      return;
    }
    listEl.innerHTML = String(html`<div class="table-wrap"><table class="table"><thead><tr><th>Tên bảng</th><th>Vai trò của tôi</th><th class="num">Bản ghi</th><th class="num">Cột</th><th>Biểu mẫu đang mở</th><th>Người quản lý</th><th>Cập nhật</th></tr></thead>
      <tbody>${rows.map((t) => html`<tr class="clickable" data-open="${t.id}"><td><a href="#/tables/${t.id}" class="bold">${t.name}</a>${t.description ? html`<div class="small muted ellipsis tb-desc">${t.description}</div>` : ''}</td>
        <td>${badge(ROLE_LABEL[t.my_role] || '', ROLE_COLOR[t.my_role])}</td><td class="num">${fmtNum(t.record_count)}</td><td class="num">${t.column_count}</td>
        <td>${t.form_count ? badge(`${t.form_count} biểu mẫu`, 'cyan') : html`<span class="muted">Không</span>`}</td><td>${userCell(t.owner_id)}</td><td class="nowrap">${relTime(t.updated_at)}</td></tr>`)}</tbody></table></div>`);
  }
  on(host, 'click', 'tr[data-open]', (e, t) => { if (!e.target.closest('a')) ctx.navigate(`/tables/${t.dataset.open}`); });
  $('[data-q]', host).addEventListener('input', debounce((e) => { q = e.target.value.trim(); ctx.setQuery({ q }, { replace: true }); }, 400));
  on(host, 'click', '[data-act=new]', async () => {
    const r = await formModal({
      title: 'Tạo bảng dữ liệu', submitText: 'Tạo bảng',
      intro: html`<div class="notice">Bảng mới có sẵn cột "Tên" (cột chính, bắt buộc). Sau khi tạo, thêm các cột cần theo dõi và phân quyền cho người, phòng liên quan.</div>`,
      fields: [
        { name: 'name', label: 'Tên bảng', required: true, full: true, maxlength: 150, placeholder: 'VD: Danh sách nhà thầu; Theo dõi hồ sơ thanh toán' },
        { name: 'description', label: 'Mô tả', type: 'textarea', rows: 2 },
        { name: 'owner_id', label: 'Người quản lý chính', type: 'user', value: store.me.id, help: 'Mặc định là bạn; luôn có vai trò Quản lý' },
      ],
      onSubmit: (v) => api.post('/tables', v),
    });
    if (r && r.id) ctx.navigate(`/tables/${r.id}`);
  });
  on(host, 'click', '[data-act=settings]', () => openSettings());
  await load();
}

async function openSettings() {
  const s = await api.get('/tables/settings');
  await formModal({
    title: 'Cấu hình biểu mẫu công khai', submitText: 'Lưu cấu hình',
    intro: html`<div class="notice mb">Biểu mẫu công khai cho phép người ngoài cơ quan (người dân, nhà thầu) gửi thông tin vào bảng dữ liệu qua đường dẫn bí mật, không cần đăng nhập.
      Chỉ nên bật khi máy chủ chạy HTTPS để dữ liệu được mã hóa trên đường truyền.</div>
      <div class="mb">${s.secure ? badge('Kết nối hiện tại dùng HTTPS', 'green') : badge('Máy chủ chưa chạy HTTPS: chưa nên bật cho người ngoài cơ quan', 'orange')}
      <span class="small muted">Đang có ${s.forms_count} biểu mẫu ở trạng thái mở.</span></div>`,
    fields: [
      { name: 'public_forms_enabled', type: 'checkbox', label: 'Trạng thái', checkLabel: 'Bật biểu mẫu công khai cho toàn hệ thống', value: s.public_forms_enabled, full: true },
      { name: 'public_rate_ip', type: 'number', label: 'Số lần gửi tối đa của một địa chỉ IP trong 10 phút', min: 1, max: 100, value: s.public_rate_ip, required: true },
      { name: 'public_rate_form_day', type: 'number', label: 'Số phản hồi tối đa mỗi biểu mẫu trong một ngày', min: 10, max: 20000, value: s.public_rate_form_day, required: true },
    ],
    onSubmit: async (v) => { await api.put('/tables/settings', v); toast('Đã lưu cấu hình', 'success'); metaCache = null; },
  });
}

// =====================================================================================================
// CHỌN BẢN GHI LIÊN KẾT
// =====================================================================================================
function linkPicker(host, { tableId, multi, initial = [], disabled = false }) {
  let sel = initial.map((x) => ({ id: x.id, label: x.hidden ? `Bản ghi #${x.id}` : (x.label || `#${x.id}`) }));
  host.innerHTML = String(html`<div class="picker tb-lp"><div class="picker-box"><span data-chips></span><input type="text" placeholder="Tìm bản ghi theo tên…" ${disabled ? raw('disabled') : ''}></div></div>`);
  const input = $('input', host); const chips = $('[data-chips]', host); const box = $('.picker', host);
  let dd = null;
  const render = () => { chips.innerHTML = String(html`${sel.map((x) => html`<span class="chip">${x.label}${disabled ? '' : html`<span class="x" data-rm="${x.id}">×</span>`}</span>`)}`); };
  const close = () => { if (dd) { dd.remove(); dd = null; } };
  const search = debounce(async () => {
    let items = [];
    try { items = await api.get(`/tables/${tableId}/options`, { q: input.value.trim(), limit: 30 }); } catch (e) { toastError(e); return; }
    close();
    items = items.filter((x) => !sel.some((s) => s.id === x.id));
    dd = el(html`<div class="dropdown">${items.length ? items.map((x) => html`<div class="dd-item" data-pick="${x.id}">${x.label}</div>`) : html`<div class="muted small tb-pad">Không tìm thấy</div>`}</div>`);
    box.appendChild(dd);
    on(dd, 'mousedown', '[data-pick]', (e, t) => {
      e.preventDefault();
      const it = items.find((x) => String(x.id) === t.dataset.pick);
      sel = multi ? [...sel, it] : [it];
      input.value = ''; render(); close();
    });
  }, 250);
  input.addEventListener('focus', search); input.addEventListener('input', search);
  input.addEventListener('blur', () => setTimeout(close, 180));
  on(host, 'click', '[data-rm]', (e, t) => { sel = sel.filter((x) => String(x.id) !== t.dataset.rm); render(); });
  render();
  return { getValue: () => sel.map((x) => x.id) };
}

// =====================================================================================================
// TRANG BẢNG
// =====================================================================================================
async function renderTable(host, ctx) {
  css();
  const id = Number(ctx.params.id);
  let T = await api.get(`/tables/${id}`);
  let views = await api.get(`/tables/${id}/views`);
  ctx.setTitle(T.name);
  const st = {
    mode: 'grid', q: '', filters: [], match: 'all', sort: [], page: 1, size: 50, hidden: [], group_col: null, viewId: '',
    selected: new Set(), records: [], total: 0,
    date_col: null, cover_col: null, month: null, audience: [],
  };
  const cols = () => T.columns;
  const colById = (cid) => T.columns.find((c) => c.id === Number(String(cid).replace(/^c/, '')));
  const visibleCols = () => T.columns.filter((c) => !st.hidden.includes(c.id));
  const selectCols = () => T.columns.filter((c) => c.type === 'select');
  const applyView = (v) => {
    const c = (v && v.config) || {};
    Object.assign(st, { mode: c.mode || 'grid', q: c.q || '', filters: c.filters || [], match: c.match || 'all', sort: c.sort || [], hidden: c.hidden || [], group_col: c.group_col || null, date_col: c.date_col || null, cover_col: c.cover_col || null, audience: c.audience || [], size: c.size || 50, page: 1, viewId: v ? String(v.id) : '' });
  };
  if (ctx.query.view) applyView(views.find((v) => String(v.id) === ctx.query.view));

  function head() {
    const p = T.perm;
    return pageHead({
      crumbs: html`<a href="#/tables">Bảng dữ liệu</a>`,
      title: T.name,
      sub: html`${T.description || ''} ${badge(`Vai trò: ${ROLE_LABEL[T.my_role]}`, ROLE_COLOR[T.my_role])} <span class="muted small">${fmtNum(T.record_count)} bản ghi, ${T.columns.length} cột</span>`,
      actions: html`${p.edit ? html`<button class="btn" data-act="import">${icon('upload', 'sm')} Nhập Excel</button>` : ''}
        <button class="btn" data-act="export">${icon('download', 'sm')} Xuất Excel</button>
        <button class="btn" data-act="more" aria-label="Thao tác khác">${icon('more', 'sm')} Khác</button>
        ${p.edit ? html`<button class="btn primary" data-act="add">${icon('plus', 'sm')} Thêm bản ghi</button>` : ''}`,
    });
  }
  const modeCol = (type, key) => { const list = T.columns.filter((c) => c.type === type); return list.find((c) => c.id === st[key]) || list[0]; };
  function colSelect(type, key, label) {
    const list = T.columns.filter((c) => c.type === type);
    const cur = modeCol(type, key);
    return list.length ? html`<select data-modecol="${key}" aria-label="${label}">${list.map((c) => html`<option value="${c.id}" ${cur && c.id === cur.id ? raw('selected') : ''}>${label}: ${c.name}</option>`)}</select>` : '';
  }
  function toolbar() {
    const sc = selectCols();
    return html`<div class="filters tb-toolbar">
      <select data-view aria-label="Chế độ xem đã lưu"><option value="">Chế độ xem: mặc định</option>${views.map((v) => html`<option value="${v.id}" ${String(v.id) === st.viewId ? raw('selected') : ''}>${v.name}${v.shared ? ' (dùng chung)' : ''}</option>`)}</select>
      <div class="btn-group" role="group" aria-label="Kiểu hiển thị"><button class="btn sm ${st.mode === 'grid' ? 'active' : ''}" data-mode="grid">${icon('list', 'sm')} Bảng</button><button class="btn sm ${st.mode === 'kanban' ? 'active' : ''}" data-mode="kanban">${icon('columns', 'sm')} Kanban</button><button class="btn sm ${st.mode === 'calendar' ? 'active' : ''}" data-mode="calendar">${icon('calendar', 'sm')} Lịch</button><button class="btn sm ${st.mode === 'gallery' ? 'active' : ''}" data-mode="gallery">${icon('grid', 'sm')} Thư viện</button></div>
      ${st.mode === 'calendar' ? colSelect('date', 'date_col', 'Ngày theo') : ''}
      ${st.mode === 'gallery' ? colSelect('file', 'cover_col', 'Ảnh bìa') : ''}
      ${st.mode === 'kanban' ? html`<select data-group aria-label="Nhóm Kanban theo cột">${sc.length ? sc.map((c) => html`<option value="${c.id}" ${c.id === (st.group_col || sc[0].id) ? raw('selected') : ''}>Nhóm theo: ${c.name}</option>`) : html`<option value="">Chưa có cột Chọn một</option>`}</select>` : ''}
      <input type="search" placeholder="Tìm trong bảng" value="${st.q}" data-search aria-label="Tìm trong bảng">
      <button class="btn sm ${st.filters.length ? 'tb-on' : ''}" data-act="filter">${icon('filter', 'sm')} Lọc${st.filters.length ? ` (${st.filters.length})` : ''}</button>
      <button class="btn sm ${st.sort.length ? 'tb-on' : ''}" data-act="sort">${icon('arrow-down', 'sm')} Sắp xếp${st.sort.length ? ` (${st.sort.length})` : ''}</button>
      <button class="btn sm" data-act="hide">${icon('eye', 'sm')} Cột hiển thị${st.hidden.length ? ` (ẩn ${st.hidden.length})` : ''}</button>
      <button class="btn sm" data-act="saveview">${icon('star', 'sm')} Lưu chế độ xem</button>
      ${st.viewId && (views.find((v) => String(v.id) === st.viewId) || {}).mine ? html`<button class="btn sm ghost" data-act="delview" title="Xóa chế độ xem đang chọn">${icon('trash', 'sm')}</button>` : ''}
      ${st.selected.size ? html`<button class="btn sm danger" data-act="bulkdel">${icon('trash', 'sm')} Xóa ${st.selected.size} bản ghi</button>` : ''}
    </div>`;
  }
  host.innerHTML = String(html`<div data-head></div><div data-tools></div><div data-body></div>`);
  const renderHead = () => { $('[data-head]', host).innerHTML = String(head()); $('[data-tools]', host).innerHTML = String(toolbar()); };
  const body = $('[data-body]', host);
  const params = (extra = {}) => ({ q: st.q, filters: st.filters.length ? JSON.stringify(st.filters) : '', match: st.match, sort: st.sort.length ? JSON.stringify(st.sort) : '', ...extra });

  async function reloadMeta() { T = await api.get(`/tables/${id}`); views = await api.get(`/tables/${id}/views`); renderHead(); }
  async function load() {
    renderHead();
    body.innerHTML = '<div class="loading"><span class="spinner"></span> Đang tải…</div>';
    if (st.mode === 'kanban') return loadKanban();
    if (st.mode === 'calendar') return loadCalendar();
    if (st.mode === 'gallery') return loadGallery();
    let res;
    try { res = await api.get(`/tables/${id}/records`, params({ page: st.page, size: st.size })); } catch (e) { body.innerHTML = String(html`<div class="card card-body text-danger">${e.message}</div>`); return; }
    st.records = res.records; st.total = res.total;
    renderGrid();
  }

  // ------------------------------------------------------------------ Lưới
  function renderGrid() {
    const vc = visibleCols();
    const canEdit = T.perm.edit;
    if (!st.records.length) {
      body.innerHTML = String(html`<div class="card">${empty(st.q || st.filters.length ? 'Không có bản ghi phù hợp điều kiện lọc' : (canEdit ? 'Bảng chưa có bản ghi. Bấm "Thêm bản ghi" hoặc "Nhập Excel".' : 'Bảng chưa có bản ghi'), 'database')}</div>`);
      return;
    }
    const sortOf = (c) => (st.sort[0] && st.sort[0].col === k(c.id) ? st.sort[0].dir : null);
    body.innerHTML = String(html`<div class="table-wrap tb-grid-wrap"><table class="table tb-grid"><thead><tr>
      ${canEdit ? html`<th class="sel"><input type="checkbox" data-selall aria-label="Chọn tất cả"></th>` : ''}<th class="num tb-seq">STT</th>
      ${vc.map((c) => html`<th class="${numeric(c.type) ? 'num' : ''}" title="${c.type_label}${c.description ? `: ${c.description}` : ''}"><button class="tb-th" data-sortcol="${c.id}">${c.name}${c.required ? html`<span class="req">*</span>` : ''}${sortOf(c) ? icon(sortOf(c) === 'asc' ? 'chevron-up' : 'chevron-down', 'sm') : ''}</button></th>`)}
      <th class="tb-act"></th></tr></thead>
      <tbody>${st.records.map((r) => rowHtml(r, vc, canEdit))}</tbody></table></div>
      ${pager({ page: st.page, size: st.size, total: st.total })}
      ${canEdit ? html`<div class="small muted">Bấm vào ô để sửa trực tiếp (Enter để lưu, Esc để hủy). Cột Công thức tự tính.</div>` : ''}`);
  }
  function rowHtml(r, vc, canEdit) {
    return html`<tr data-rid="${r.id}">${canEdit ? html`<td class="sel"><input type="checkbox" data-sel="${r.id}" ${st.selected.has(r.id) ? raw('checked') : ''} aria-label="Chọn bản ghi"></td>` : ''}
      <td class="num tb-seq muted">${r.seq}</td>
      ${vc.map((c) => html`<td class="tb-cell ${numeric(c.type) ? 'num' : ''} ${canEdit && c.type !== 'formula' ? 'tb-editable' : ''} ${c.is_primary ? 'tb-primary' : ''}" data-cid="${c.id}">${c.is_primary ? html`<a href="#" data-openrec="${r.id}">${r.label || html`<span class="muted">(chưa đặt tên)</span>`}</a>` : cellView(c, r)}</td>`)}
      <td class="tb-act"><button class="btn xs ghost" data-openrec="${r.id}" title="Mở bản ghi">${icon('edit', 'sm')}</button></td></tr>`;
  }
  function replaceRow(rec) {
    const i = st.records.findIndex((x) => x.id === rec.id);
    if (i >= 0) st.records[i] = rec;
    const tr = $(`tr[data-rid="${rec.id}"]`, body);
    if (tr) tr.replaceWith(el(html`<table><tbody>${rowHtml(rec, visibleCols(), T.perm.edit)}</tbody></table>`).querySelector('tr'));
  }
  async function saveCell(rec, col, value) {
    try {
      const r = await api.put(`/tables/${id}/records/${rec.id}`, { data: { [k(col.id)]: value } });
      replaceRow(r.record);
      return true;
    } catch (e) { toastError(e); return false; }
  }
  function startEdit(td) {
    if (td.classList.contains('tb-editing')) return;
    const rec = st.records.find((x) => x.id === Number(td.closest('tr').dataset.rid));
    const col = colById(td.dataset.cid);
    if (!rec || !col || col.type === 'formula') return;
    const v = rec.data[k(col.id)];
    if (col.type === 'checkbox') { saveCell(rec, col, !v); return; }
    if (['multiselect', 'user', 'file', 'link'].includes(col.type)) { openRecord(rec.id); return; }
    let editor;
    if (col.type === 'select') editor = el(html`<select class="tb-ed"><option value="">— Trống —</option>${(col.options.choices || []).map((c) => html`<option value="${c.label}" ${c.label === v ? raw('selected') : ''}>${c.label}</option>`)}</select>`);
    else if (col.type === 'longtext') editor = el(html`<textarea class="tb-ed" rows="3">${v || ''}</textarea>`);
    else if (col.type === 'date') editor = el(html`<input class="tb-ed" type="${col.options.with_time ? 'datetime-local' : 'date'}" value="${v ? String(v).replace(' ', 'T').slice(0, col.options.with_time ? 16 : 10) : ''}">`);
    else if (numeric(col.type)) editor = el(html`<input class="tb-ed" type="number" step="any" value="${v ?? ''}">`);
    else editor = el(html`<input class="tb-ed" type="text" maxlength="1000" value="${v ?? ''}">`);
    const old = td.innerHTML;
    td.classList.add('tb-editing'); td.innerHTML = ''; td.appendChild(editor); editor.focus();
    if (editor.select && editor.tagName === 'INPUT' && editor.type === 'text') editor.select();
    let done = false;
    const finish = async (save) => {
      if (done) return; done = true;
      if (save) {
        let nv = editor.value;
        if (numeric(col.type)) nv = nv === '' ? null : Number(nv);
        const same = (nv ?? '') === (v ?? '') || (col.type === 'date' && String(nv || '').replace('T', ' ') === String(v || '').slice(0, 16));
        if (!same) { const okSave = await saveCell(rec, col, nv); if (okSave) return; }
      }
      td.classList.remove('tb-editing'); td.innerHTML = old;
    };
    editor.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      if (e.key === 'Enter' && (col.type !== 'longtext' || e.ctrlKey)) { e.preventDefault(); finish(true); }
    });
    editor.addEventListener('blur', () => finish(true));
    if (col.type === 'select') editor.addEventListener('change', () => finish(true));
  }

  // ------------------------------------------------------------------ Kanban
  async function loadKanban() {
    const sc = selectCols();
    const gcol = colById(st.group_col) || sc[0];
    if (!gcol) { body.innerHTML = String(html`<div class="card">${empty('Kanban nhóm bản ghi theo cột "Chọn một". Bảng chưa có cột kiểu Chọn một; người quản lý bảng thêm cột trong mục Khác, Quản lý cột.', 'columns')}</div>`); return; }
    let res;
    try { res = await api.get(`/tables/${id}/records`, params({ page: 1, size: 1000 })); } catch (e) { body.innerHTML = String(html`<div class="card card-body text-danger">${e.message}</div>`); return; }
    st.records = res.records; st.total = res.total;
    const groups = [...(gcol.options.choices || []).map((c) => ({ key: c.label, label: c.label, color: c.color })), { key: '', label: 'Chưa phân loại', color: 'gray' }];
    const extra = visibleCols().filter((c) => !c.is_primary && c.id !== gcol.id && !['longtext', 'file'].includes(c.type)).slice(0, 3);
    body.innerHTML = String(html`${res.total > 1000 ? html`<div class="notice mb">Kanban hiển thị 1.000 bản ghi đầu tiên trên tổng ${fmtNum(res.total)}; dùng bộ lọc để thu hẹp.</div>` : ''}
      <div class="kanban">${groups.map((g) => {
        const items = st.records.filter((r) => (r.data[k(gcol.id)] || '') === g.key);
        return html`<div class="kanban-col"><div class="kanban-col-head">${badge(g.label, g.color)}<span class="count">${items.length}</span></div>
          <div class="kanban-col-body" data-group="${g.key}">${items.map((r) => html`<div class="kcard" draggable="${T.perm.edit ? 'true' : 'false'}" data-kid="${r.id}">
            <div class="kt">${r.label || html`<span class="muted">(chưa đặt tên)</span>`}</div>
            <div class="km">${extra.map((c) => { const v = cellView(c, r); return v && String(v) ? html`<span title="${c.name}">${v}</span>` : ''; })}</div></div>`)}</div></div>`;
      })}</div>`);
    let dragId = null;
    on(body, 'dragstart', '.kcard', (e, t) => { dragId = Number(t.dataset.kid); e.dataTransfer.effectAllowed = 'move'; });
    on(body, 'dragover', '.kanban-col-body', (e, t) => { if (T.perm.edit) { e.preventDefault(); t.classList.add('drag-over'); } });
    on(body, 'dragleave', '.kanban-col-body', (e, t) => t.classList.remove('drag-over'));
    on(body, 'drop', '.kanban-col-body', async (e, t) => {
      e.preventDefault(); t.classList.remove('drag-over');
      const rec = st.records.find((r) => r.id === dragId);
      if (!rec || (rec.data[k(gcol.id)] || '') === t.dataset.group) return;
      try { await api.put(`/tables/${id}/records/${rec.id}`, { data: { [k(gcol.id)]: t.dataset.group || null } }); loadKanban(); } catch (err) { toastError(err); }
    });
  }

  // ------------------------------------------------------------------ Lịch, thư viện ảnh
  async function loadRecords() {
    try {
      const res = await api.get(`/tables/${id}/records`, params({ page: 1, size: 1000 }));
      st.records = res.records; st.total = res.total; return res;
    } catch (e) { body.innerHTML = String(html`<div class="card card-body text-danger">${e.message}</div>`); return null; }
  }
  const overflow = (res) => (res.total > 1000 ? html`<div class="notice mb">Chỉ hiển thị 1.000 bản ghi đầu trên tổng ${fmtNum(res.total)}; dùng bộ lọc để thu hẹp.</div>` : '');
  const card = (r, extra = '') => html`<div class="kcard" data-kid="${r.id}">${extra}<div class="kt">${r.label || html`<span class="muted">(chưa đặt tên)</span>`}</div></div>`;
  async function loadCalendar() {
    const dcol = modeCol('date', 'date_col');
    if (!dcol) { body.innerHTML = String(html`<div class="card">${empty('Chế độ Lịch cần một cột kiểu Ngày.', 'calendar')}</div>`); return; }
    const res = await loadRecords();
    if (!res) return;
    const pad = (n) => String(n).padStart(2, '0');
    if (!st.month) { const now = new Date(); st.month = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`; }
    const [y, m] = st.month.split('-').map(Number);
    const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
    const cells = [...Array(lead).fill(null), ...Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => i + 1)];
    while (cells.length % 7) cells.push(null);
    const onDay = (d) => st.records.filter((r) => String(r.data[k(dcol.id)] || '').slice(0, 10) === `${st.month}-${pad(d)}`);
    body.innerHTML = String(html`${overflow(res)}<div class="row mb"><button class="btn sm" data-month="-1" aria-label="Tháng trước">‹</button><b>Tháng ${m}/${y}</b><button class="btn sm" data-month="1" aria-label="Tháng sau">›</button></div>
      <div class="tb-cal">${['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((d) => html`<div class="tb-cal-head">${d}</div>`)}
      ${cells.map((d) => html`<div class="tb-cal-day">${d ? html`<div class="small muted">${d}</div>${onDay(d).map((r) => card(r))}` : ''}</div>`)}</div>`);
  }
  async function loadGallery() {
    const fcol = modeCol('file', 'cover_col');
    const res = await loadRecords();
    if (!res) return;
    const cover = (r) => {
      const f = fcol && ((r.files && r.files[k(fcol.id)]) || []).find((x) => /\.(png|jpe?g|gif|webp)$/i.test(x.original_name));
      return f ? html`<img class="tb-cover" loading="lazy" src="/api/files/${f.id}?inline=1" alt="${f.original_name}">` : html`<div class="tb-cover tb-cover-empty">${icon('file', 'sm')}</div>`;
    };
    body.innerHTML = String(res.total ? html`${overflow(res)}<div class="tb-gallery">${st.records.map((r) => card(r, cover(r)))}</div>` : html`<div class="card">${empty('Không có bản ghi', 'database')}</div>`);
  }

  // ------------------------------------------------------------------ Sự kiện trang
  on(host, 'change', '[data-modecol]', (e, t) => { st[t.dataset.modecol] = Number(t.value) || null; load(); });
  on(host, 'click', '[data-month]', (e, t) => {
    const [y, m] = st.month.split('-').map(Number);
    const d = new Date(y, m - 1 + Number(t.dataset.month), 1);
    st.month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    loadCalendar();
  });
  on(host, 'click', '[data-openrec]', (e, t) => { e.preventDefault(); openRecord(Number(t.dataset.openrec)); });
  on(host, 'click', '.kcard', (e, t) => openRecord(Number(t.dataset.kid)));
  on(host, 'click', 'td.tb-editable', (e, t) => { if (e.target.closest('a,button,input,select,textarea')) return; startEdit(t); });
  on(host, 'click', '[data-page]', (e, t) => { st.page = Number(t.dataset.page); load(); });
  on(host, 'click', '[data-mode]', (e, t) => { st.mode = t.dataset.mode; st.page = 1; load(); });
  on(host, 'change', '[data-group]', (e, t) => { if (t.tagName === 'SELECT') { st.group_col = Number(t.value) || null; load(); } });
  on(host, 'change', '[data-view]', (e, t) => { applyView(views.find((v) => String(v.id) === t.value)); load(); });
  on(host, 'input', '[data-search]', debounce((e) => { st.q = e.target.value.trim(); st.page = 1; load().then(() => { const s = $('[data-search]', host); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }); }, 400));
  on(host, 'click', '[data-sortcol]', (e, t) => {
    const key = k(t.dataset.sortcol);
    const cur = st.sort[0] && st.sort[0].col === key ? st.sort[0].dir : null;
    st.sort = cur === 'asc' ? [{ col: key, dir: 'desc' }] : (cur === 'desc' ? [] : [{ col: key, dir: 'asc' }]);
    load();
  });
  on(host, 'change', '[data-sel]', (e, t) => { const rid = Number(t.dataset.sel); if (t.checked) st.selected.add(rid); else st.selected.delete(rid); renderHead(); });
  on(host, 'change', '[data-selall]', (e, t) => { st.records.forEach((r) => (t.checked ? st.selected.add(r.id) : st.selected.delete(r.id))); $$('[data-sel]', body).forEach((x) => { x.checked = t.checked; }); renderHead(); });
  on(host, 'click', '[data-act]', async (e, t) => {
    const a = t.dataset.act;
    try {
      if (a === 'add') openRecord(null);
      else if (a === 'export') download(`/api/tables/${id}/export${qs({ ...params(), hidden: st.hidden.join(','), format: 'xlsx' })}`);
      else if (a === 'import') openImport();
      else if (a === 'filter') openFilter();
      else if (a === 'sort') openSort();
      else if (a === 'hide') openHide();
      else if (a === 'saveview') saveView();
      else if (a === 'delview') {
        const v = views.find((x) => String(x.id) === st.viewId);
        if (v && await confirmDialog(`Xóa chế độ xem "${v.name}"?`, { danger: true, okText: 'Xóa' })) { await api.del(`/tables/${id}/views/${v.id}`); st.viewId = ''; views = await api.get(`/tables/${id}/views`); load(); }
      } else if (a === 'bulkdel') {
        if (!(await confirmDialog(`Chuyển ${st.selected.size} bản ghi đã chọn vào thùng rác?`, { danger: true, okText: 'Chuyển vào thùng rác' }))) return;
        const r = await api.post(`/tables/${id}/records/bulk-delete`, { ids: [...st.selected] });
        toast(`Đã chuyển ${r.deleted} bản ghi vào thùng rác`, 'success'); st.selected.clear(); await reloadMeta(); load();
      } else if (a === 'more') moreMenu(t);
    } catch (err) { toastError(err); }
  });
  function moreMenu(anchor) {
    const p = T.perm;
    dropdownMenu(anchor, [
      p.manage ? { label: 'Quản lý cột', icon: 'columns', onClick: () => openColumns() } : null,
      p.manage ? { label: 'Phân quyền', icon: 'users', onClick: () => openMembers() } : null,
      p.manage ? { label: 'Biểu mẫu công khai', icon: 'link', onClick: () => openForms() } : null,
      p.edit ? { label: `Thùng rác (${T.trash_count || 0})`, icon: 'trash', onClick: () => openTrash() } : null,
      p.manage ? { sep: true } : null,
      p.manage ? { label: 'Sửa thông tin bảng', icon: 'edit', onClick: () => editTable() } : null,
      p.manage ? { label: 'Xóa bảng', icon: 'trash', danger: true, onClick: () => deleteTable() } : null,
      !p.manage ? { header: 'Chỉ người quản lý bảng thay đổi được cột, phân quyền' } : null,
    ]);
  }

  // ------------------------------------------------------------------ Bản ghi
  async function openRecord(rid) {
    let rec = null;
    try { if (rid) rec = await api.get(`/tables/${id}/records/${rid}`); } catch (e) { toastError(e); return; }
    const canEdit = rid ? rec.can_edit : T.perm.edit;
    const m = modal({
      title: rec ? (rec.label || `Bản ghi ${rec.seq}`) : 'Thêm bản ghi', size: 'lg',
      body: html`${rec ? html`<div class="tabs tb-rtabs"><button class="active" data-rt="info">Thông tin</button><button data-rt="hist">Lịch sử thay đổi (${rec.history.length})</button><button data-rt="cm">Trao đổi</button></div>` : ''}
        <div data-pane="info"><form novalidate data-form></form>${rec ? html`<div class="small muted mt">Tạo ${fmtDateTime(rec.created_at)}${rec.created_by ? `, ${(store.user(rec.created_by) || {}).full_name || ''}` : ''}${rec.source && rec.source !== 'app' ? `, nguồn: ${SOURCE_LABEL[rec.source] || rec.source}${rec.form_name ? ` “${rec.form_name}”` : ''}` : ''}. Cập nhật ${fmtDateTime(rec.updated_at)}.</div>` : ''}</div>
        ${rec ? html`<div data-pane="hist" hidden>${histHtml(rec.history)}</div><div data-pane="cm" hidden></div>` : ''}`,
      footer: html`${rec && canEdit ? html`<button class="btn danger left" data-del>${icon('trash', 'sm')} Xóa</button>` : ''}<button class="btn" data-close>Đóng</button>${canEdit ? html`<button class="btn primary" data-save>${rec ? 'Lưu' : 'Thêm bản ghi'}</button>` : ''}`,
      onClose: () => { if (ctx.query.record) ctx.setQuery({ record: null }, { replace: true }); },
    });
    const formEl = $('[data-form]', m.el);
    const editable = T.columns.filter((c) => c.type !== 'formula');
    let form = null; const links = {};
    if (canEdit) {
      const fields = T.columns.map((c) => {
        const base = { name: k(c.id), label: c.name, required: c.required && c.type !== 'checkbox', help: c.description || '' };
        switch (c.type) {
          case 'longtext': return { ...base, type: 'textarea', rows: 4, full: true };
          case 'number': case 'currency': return { ...base, type: 'number', step: 'any', help: c.type === 'currency' ? `Đơn vị: ${c.options.unit || 'đồng'}` : base.help };
          case 'date': return { ...base, type: c.options.with_time ? 'datetime' : 'date' };
          case 'select': return { ...base, type: 'select', options: (c.options.choices || []).map((x) => ({ value: x.label, label: x.label })) };
          case 'multiselect': return { ...base, type: 'checks', options: (c.options.choices || []).map((x) => ({ value: x.label, label: x.label })) };
          case 'checkbox': return { ...base, type: 'checkbox', checkLabel: 'Có' };
          case 'user': return { ...base, type: c.options.multi ? 'users' : 'user' };
          case 'file': return { ...base, type: 'files', initial: (rec && rec.files && rec.files[k(c.id)]) || [] };
          case 'link': return { ...base, type: 'html', full: true, html: html`<div class="field"><label class="lbl">${c.name}${c.required ? html` <span class="req">*</span>` : ''}</label><div data-link="${c.id}"></div><div class="help">Liên kết tới bảng “${c.options.table_name}”${c.options.multi ? ', chọn được nhiều bản ghi' : ''}</div></div>` };
          case 'formula': return { ...base, type: 'html', html: html`<div class="field"><label class="lbl">${c.name}</label><div class="tb-formula-val">${rec ? cellView(c, rec) || html`<span class="muted">(trống)</span>` : html`<span class="muted">Tự tính sau khi lưu</span>`}</div></div>` };
          default: return { ...base, type: 'text', maxlength: 1000, full: c.is_primary };
        }
      });
      const values = {};
      if (rec) for (const c of editable) values[k(c.id)] = rec.data[k(c.id)] ?? (c.type === 'multiselect' ? [] : null);
      form = renderFields(formEl, fields, values);
      for (const c of T.columns.filter((x) => x.type === 'link')) {
        const hostEl = $(`[data-link="${c.id}"]`, formEl);
        links[c.id] = linkPicker(hostEl, { tableId: c.options.table_id, multi: c.options.multi, initial: (rec && rec.links && rec.links[k(c.id)]) || [] });
      }
    } else {
      formEl.innerHTML = String(html`<div class="detail-grid">${T.columns.map((c) => html`<div class="k">${c.name}</div><div class="tb-dv">${c.type === 'longtext' ? html`<div class="pre">${rec.data[k(c.id)] || ''}</div>` : cellView(c, rec, { short: false })}</div>`)}</div>`);
    }
    if (rec) {
      on(m.el, 'click', '[data-rt]', (e, t) => {
        $$('[data-rt]', m.el).forEach((b) => b.classList.toggle('active', b === t));
        $$('[data-pane]', m.el).forEach((p) => { p.hidden = p.dataset.pane !== t.dataset.rt; });
        if (t.dataset.rt === 'cm' && !$('[data-pane=cm]', m.el).dataset.loaded) { $('[data-pane=cm]', m.el).dataset.loaded = '1'; mountComments($('[data-pane=cm]', m.el), { entity: 'tables_record', entityId: rec.id }); }
      });
    }
    const saveBtn = $('[data-save]', m.el);
    if (saveBtn) saveBtn.addEventListener('click', async () => {
      const vals = form.validate();
      if (!vals) return;
      const data = {};
      for (const c of editable) {
        let v = c.type === 'link' ? links[c.id].getValue() : vals[k(c.id)];
        if (c.type === 'link' && c.required && !v.length) { toast(`Vui lòng chọn "${c.name}"`, 'error'); return; }
        if (v === '' || v === undefined) v = null;
        data[k(c.id)] = v;
      }
      saveBtn.disabled = true;
      try {
        if (rec) await api.put(`/tables/${id}/records/${rec.id}`, { data });
        else await api.post(`/tables/${id}/records`, { data });
        toast(rec ? 'Đã lưu bản ghi' : 'Đã thêm bản ghi', 'success');
        m.close(); await reloadMeta(); load();
      } catch (e) { toastError(e); saveBtn.disabled = false; }
    });
    const delBtn = $('[data-del]', m.el);
    if (delBtn) delBtn.addEventListener('click', async () => {
      if (!(await confirmDialog('Chuyển bản ghi này vào thùng rác? Có thể khôi phục trong mục Thùng rác.', { danger: true, okText: 'Chuyển vào thùng rác' }))) return;
      try { await api.del(`/tables/${id}/records/${rec.id}`); toast('Đã chuyển vào thùng rác', 'success'); m.close(); await reloadMeta(); load(); } catch (e) { toastError(e); }
    });
  }
  function histHtml(list) {
    if (!list.length) return empty('Chưa có lịch sử', 'clock');
    const act = { create: 'tạo bản ghi', update: 'sửa', delete: 'chuyển vào thùng rác', restore: 'khôi phục' };
    return html`<div class="timeline">${list.map((h) => html`<div class="tl-item"><div><b>${h.user_name || (h.note && /biểu mẫu/.test(h.note) ? 'Người gửi biểu mẫu' : 'Hệ thống')}</b> ${act[h.action] || h.action}${h.note ? html` <span class="muted">(${h.note})</span>` : ''}</div>
      ${h.changes && h.changes.length ? html`<ul class="tb-changes">${h.changes.map((c) => html`<li><b>${c.n}</b>: <span class="tb-old">${c.f || '(trống)'}</span> thành <span>${c.t || '(trống)'}</span></li>`)}</ul>` : ''}
      <div class="tl-time">${fmtDateTime(h.created_at)}</div></div>`)}</div>`;
  }

  // ------------------------------------------------------------------ Lọc, sắp xếp, cột hiển thị, chế độ xem
  const allFilterCols = () => [...T.columns.map((c) => ({ key: k(c.id), name: c.name, type: c.type, col: c })), ...SYS];
  function valueInput(fc, f) {
    if (!fc || NOVALUE.has(f.op)) return '';
    const t = fc.type;
    if ((t === 'select' || t === 'multiselect') && fc.col) return html`<select data-fv><option value="">— Chọn —</option>${(fc.col.options.choices || []).map((c) => html`<option value="${c.label}" ${c.label === f.value ? raw('selected') : ''}>${c.label}</option>`)}</select>`;
    if (t === 'user') return html`<select data-fv><option value="me" ${f.value === 'me' ? raw('selected') : ''}>Tôi</option>${store.users.filter((u) => u.status !== 'disabled').map((u) => html`<option value="${u.id}" ${String(u.id) === String(f.value) ? raw('selected') : ''}>${u.full_name}</option>`)}</select>`;
    if (t === 'date') return html`<input type="date" data-fv value="${f.value || ''}">${f.op === 'between' ? html`<span class="muted">đến</span><input type="date" data-fv2 value="${f.value2 || ''}">` : ''}`;
    if (numeric(t)) return html`<input type="number" step="any" data-fv value="${f.value || ''}">`;
    return html`<input type="text" data-fv value="${f.value || ''}" placeholder="Giá trị">`;
  }
  function openFilter() {
    let list = st.filters.map((f) => ({ ...f }));
    let match = st.match;
    const m = modal({ title: 'Lọc bản ghi', size: 'lg', body: html`<div data-fl></div>`, footer: html`<button class="btn left" data-clear>Bỏ lọc</button><button class="btn" data-close>Hủy</button><button class="btn primary" data-apply>Áp dụng</button>` });
    const box = $('[data-fl]', m.el);
    const fcs = allFilterCols();
    const read = () => { $$('[data-frow]', box).forEach((row, i) => { const f = list[i]; const v = $('[data-fv]', row); const v2 = $('[data-fv2]', row); f.value = v ? v.value : ''; if (v2) f.value2 = v2.value; }); };
    const render = () => {
      box.innerHTML = String(html`<div class="row mb">Bản ghi thỏa <select data-match><option value="all" ${match === 'all' ? raw('selected') : ''}>tất cả điều kiện (VÀ)</option><option value="any" ${match === 'any' ? raw('selected') : ''}>một điều kiện bất kỳ (HOẶC)</option></select></div>
        ${list.length ? list.map((f, i) => { const fc = fcs.find((x) => x.key === f.col); return html`<div class="row wrap tb-frow" data-frow="${i}">
          <select data-fc>${fcs.map((x) => html`<option value="${x.key}" ${x.key === f.col ? raw('selected') : ''}>${x.name}</option>`)}</select>
          <select data-fo>${opsFor(fc ? fc.type : 'text').map(([o, l]) => html`<option value="${o}" ${o === f.op ? raw('selected') : ''}>${l}</option>`)}</select>
          ${valueInput(fc, f)}<button class="btn xs ghost" data-frm="${i}" title="Bỏ điều kiện">${icon('x', 'sm')}</button></div>`; }) : html`<div class="muted mb">Chưa có điều kiện lọc.</div>`}
        <button class="btn sm" data-fadd>${icon('plus', 'sm')} Thêm điều kiện</button>`);
    };
    on(box, 'change', '[data-match]', (e, t) => { match = t.value; });
    on(box, 'change', '[data-fc]', (e, t) => { read(); const i = Number(t.closest('[data-frow]').dataset.frow); const fc = fcs.find((x) => x.key === t.value); list[i] = { col: t.value, op: opsFor(fc.type)[0][0], value: '' }; render(); });
    on(box, 'change', '[data-fo]', (e, t) => { read(); list[Number(t.closest('[data-frow]').dataset.frow)].op = t.value; render(); });
    on(box, 'click', '[data-frm]', (e, t) => { read(); list.splice(Number(t.dataset.frm), 1); render(); });
    on(box, 'click', '[data-fadd]', () => { read(); const fc = fcs[0]; list.push({ col: fc.key, op: opsFor(fc.type)[0][0], value: '' }); render(); });
    $('[data-apply]', m.el).addEventListener('click', () => {
      read();
      st.filters = list.filter((f) => NOVALUE.has(f.op) || String(f.value || '').trim() !== '');
      st.match = match; st.page = 1; m.close(); load();
    });
    $('[data-clear]', m.el).addEventListener('click', () => { st.filters = []; st.page = 1; m.close(); load(); });
    if (!list.length) { const fc = fcs[0]; list.push({ col: fc.key, op: opsFor(fc.type)[0][0], value: '' }); }
    render();
  }
  function openSort() {
    const list = st.sort.length ? st.sort.map((s) => ({ ...s })) : [{ col: k(T.columns[0].id), dir: 'asc' }];
    const fcs = allFilterCols().filter((x) => x.type !== 'file');
    const m = modal({ title: 'Sắp xếp', body: html`<div data-sl></div>`, footer: html`<button class="btn left" data-clear>Bỏ sắp xếp</button><button class="btn" data-close>Hủy</button><button class="btn primary" data-apply>Áp dụng</button>` });
    const box = $('[data-sl]', m.el);
    const read = () => $$('[data-srow]', box).forEach((row, i) => { list[i] = { col: $('[data-sc]', row).value, dir: $('[data-sd]', row).value }; });
    const render = () => {
      box.innerHTML = String(html`${list.map((s, i) => html`<div class="row mb" data-srow="${i}"><span class="muted tb-w80">${i ? 'rồi theo' : 'Theo'}</span>
        <select data-sc>${fcs.map((x) => html`<option value="${x.key}" ${x.key === s.col ? raw('selected') : ''}>${x.name}</option>`)}</select>
        <select data-sd><option value="asc" ${s.dir === 'asc' ? raw('selected') : ''}>tăng dần (A đến Z, nhỏ đến lớn)</option><option value="desc" ${s.dir === 'desc' ? raw('selected') : ''}>giảm dần</option></select>
        <button class="btn xs ghost" data-srm="${i}">${icon('x', 'sm')}</button></div>`)}
        ${list.length < 3 ? html`<button class="btn sm" data-sadd>${icon('plus', 'sm')} Thêm mức sắp xếp</button>` : ''}`);
    };
    on(box, 'click', '[data-sadd]', () => { read(); list.push({ col: fcs[0].key, dir: 'asc' }); render(); });
    on(box, 'click', '[data-srm]', (e, t) => { read(); list.splice(Number(t.dataset.srm), 1); render(); });
    $('[data-apply]', m.el).addEventListener('click', () => { read(); st.sort = list; m.close(); load(); });
    $('[data-clear]', m.el).addEventListener('click', () => { st.sort = []; m.close(); load(); });
    render();
  }
  async function openHide() {
    const r = await formModal({
      title: 'Cột hiển thị', submitText: 'Áp dụng',
      fields: [{ name: 'show', label: 'Chọn cột hiển thị trong bảng và khi xuất Excel', type: 'checks', options: T.columns.filter((c) => !c.is_primary).map((c) => ({ value: String(c.id), label: c.name })), value: T.columns.filter((c) => !c.is_primary && !st.hidden.includes(c.id)).map((c) => String(c.id)) }],
    });
    if (!r) return;
    const show = new Set(r.show.map(Number));
    st.hidden = T.columns.filter((c) => !c.is_primary && !show.has(c.id)).map((c) => c.id);
    load();
  }
  async function saveView() {
    const cur = views.find((v) => String(v.id) === st.viewId && (v.mine || (v.shared && T.perm.manage)));
    const config = { mode: st.mode, q: st.q, filters: st.filters, match: st.match, sort: st.sort, hidden: st.hidden, group_col: st.group_col, date_col: st.date_col, cover_col: st.cover_col, size: st.size };
    const r = await formModal({
      title: cur ? `Lưu chế độ xem “${cur.name}”` : 'Lưu chế độ xem mới', submitText: 'Lưu',
      intro: html`<div class="small muted mb">Lưu bộ lọc, sắp xếp, cột hiển thị và kiểu hiển thị hiện tại để mở lại nhanh.</div>`,
      fields: [
        { name: 'name', label: 'Tên chế độ xem', required: true, value: cur ? cur.name : '', maxlength: 100, full: true },
        T.perm.manage ? { name: 'shared', type: 'checkbox', label: 'Phạm vi', checkLabel: 'Dùng chung cho mọi người xem bảng', value: cur ? cur.shared : false } : null,
        T.perm.manage ? { name: 'aud_users', type: 'users', label: 'Chỉ hiện cho người (khi dùng chung; để trống là mọi người)', value: st.audience.filter((a) => a.kind === 'user').map((a) => a.ref_id), help: 'Chỉ ẩn chế độ xem khỏi danh sách, không giới hạn quyền xem dữ liệu của bảng.' } : null,
        T.perm.manage && store.depts.length ? { name: 'aud_depts', type: 'checks', label: 'Chỉ hiện cho phòng (gồm phòng con)', options: store.depts.map((d) => ({ value: String(d.id), label: d.name })), value: st.audience.filter((x) => x.kind === 'dept').map((x) => String(x.ref_id)) } : null,
        cur ? { name: 'as_new', type: 'checkbox', label: 'Lưu thành', checkLabel: 'Tạo chế độ xem mới (không ghi đè)', value: false } : null,
      ].filter(Boolean),
      onSubmit: async (v) => {
        const audience = T.perm.manage && v.shared ? [...(v.aud_users || []).map((u) => ({ kind: 'user', ref_id: u })), ...(v.aud_depts || []).map((d) => ({ kind: 'dept', ref_id: Number(d) }))] : [];
        config.audience = st.audience = audience;
        if (cur && !v.as_new) { await api.put(`/tables/${id}/views/${cur.id}`, { name: v.name, shared: !!v.shared, config }); return { id: cur.id }; }
        return api.post(`/tables/${id}/views`, { name: v.name, shared: !!v.shared, config });
      },
    });
    if (r && r.id) { views = await api.get(`/tables/${id}/views`); st.viewId = String(r.id); toast('Đã lưu chế độ xem', 'success'); renderHead(); }
  }

  // ------------------------------------------------------------------ Bảng: sửa, xóa
  async function editTable() {
    const r = await formModal({
      title: 'Sửa thông tin bảng', fields: [
        { name: 'name', label: 'Tên bảng', required: true, value: T.name, full: true },
        { name: 'description', label: 'Mô tả', type: 'textarea', rows: 2, value: T.description || '' },
        { name: 'owner_id', label: 'Người quản lý chính', type: 'user', value: T.owner_id, required: true },
      ],
      onSubmit: (v) => api.put(`/tables/${id}`, v),
    });
    if (r) { await reloadMeta(); toast('Đã lưu', 'success'); }
  }
  async function deleteTable() {
    if (!(await confirmDialog(`Xóa bảng “${T.name}” cùng ${fmtNum(T.record_count)} bản ghi? Các biểu mẫu công khai của bảng sẽ ngừng nhận phản hồi.`, { danger: true, okText: 'Xóa bảng' }))) return;
    try { await api.del(`/tables/${id}`); } catch (e) {
      if (/liên kết/.test(e.message) && await confirmDialog(`${e.message}\n\nVẫn xóa bảng?`, { danger: true, okText: 'Vẫn xóa' })) await api.del(`/tables/${id}?force=1`);
      else { toastError(e); return; }
    }
    toast('Đã xóa bảng', 'success'); ctx.navigate('/tables');
  }

  // ------------------------------------------------------------------ Cột
  async function openColumns() {
    const m = modal({ title: 'Quản lý cột', size: 'lg', body: html`<div data-cl></div>`, footer: html`<span class="small muted left">Tối đa 100 cột mỗi bảng.</span><button class="btn" data-close>Đóng</button><button class="btn primary" data-cadd>${icon('plus', 'sm')} Thêm cột</button>`, onClose: () => load() });
    const box = $('[data-cl]', m.el);
    const render = () => {
      box.innerHTML = String(html`<div class="table-wrap"><table class="table"><thead><tr><th>Tên cột</th><th>Kiểu</th><th>Bắt buộc</th><th></th></tr></thead><tbody>
        ${T.columns.map((c, i) => html`<tr><td><b>${c.name}</b>${c.is_primary ? html` ${badge('Cột chính', 'blue')}` : ''}${c.type === 'formula' ? html`<div class="small muted">${c.options.formula}</div>` : ''}${c.type === 'link' ? html`<div class="small muted">Bảng “${c.options.table_name}”</div>` : ''}</td>
          <td>${c.type_label}</td><td>${c.required ? 'Có' : ''}</td>
          <td class="nowrap right"><button class="btn xs ghost" data-up="${c.id}" ${i <= 1 || c.is_primary ? raw('disabled') : ''} title="Lên">${icon('arrow-up', 'sm')}</button><button class="btn xs ghost" data-down="${c.id}" ${c.is_primary || i === T.columns.length - 1 ? raw('disabled') : ''} title="Xuống">${icon('arrow-down', 'sm')}</button>
          <button class="btn xs" data-cedit="${c.id}">${icon('edit', 'sm')} Sửa</button>${c.is_primary ? '' : html`<button class="btn xs ghost" data-cdel="${c.id}" title="Xóa cột">${icon('trash', 'sm')}</button>`}</td></tr>`)}</tbody></table></div>`);
    };
    const move = async (cid, d) => {
      const ids = T.columns.map((c) => c.id); const i = ids.indexOf(cid);
      [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
      try { await api.post(`/tables/${id}/columns/reorder`, { ids }); await reloadMeta(); render(); } catch (e) { toastError(e); }
    };
    on(box, 'click', '[data-up]', (e, t) => move(Number(t.dataset.up), -1));
    on(box, 'click', '[data-down]', (e, t) => move(Number(t.dataset.down), 1));
    on(box, 'click', '[data-cedit]', async (e, t) => { if (await columnForm(colById(t.dataset.cedit))) { await reloadMeta(); render(); } });
    on(box, 'click', '[data-cdel]', async (e, t) => {
      const c = colById(t.dataset.cdel);
      if (!(await confirmDialog(`Xóa cột “${c.name}”? Dữ liệu của cột trong mọi bản ghi sẽ bị xóa, không khôi phục được.`, { danger: true, okText: 'Xóa cột' }))) return;
      try { await api.del(`/tables/${id}/columns/${c.id}`); toast('Đã xóa cột', 'success'); await reloadMeta(); render(); } catch (err) { toastError(err); }
    });
    $('[data-cadd]', m.el).addEventListener('click', async () => { if (await columnForm(null)) { await reloadMeta(); render(); } });
    render();
  }
  async function columnForm(col) {
    const m0 = await meta();
    let tables = [];
    try { tables = (await api.get('/tables')).filter((t) => t.id !== id); } catch (_) { tables = []; }
    const o = col ? col.options : {};
    let choices = (o.choices || []).map((c) => ({ label: c.label, color: c.color, old: c.label }));
    const typeOpts = Object.entries(m0.types).map(([v, l]) => ({ value: v, label: l }));
    const fields = [
      { name: 'name', label: 'Tên cột', required: true, value: col ? col.name : '', maxlength: 100 },
      { name: 'type', label: 'Kiểu cột', type: 'select', options: col && col.is_primary ? [{ value: 'text', label: 'Văn bản' }] : typeOpts, value: col ? col.type : 'text', required: true, disabled: !!(col && (col.is_primary || ['formula', 'link', 'file'].includes(col.type))), help: col ? 'Đổi kiểu cột sẽ chuyển đổi dữ liệu cũ; giá trị không chuyển được sẽ để trống' : '' },
      { name: 'required', type: 'checkbox', label: 'Ràng buộc', checkLabel: 'Bắt buộc nhập', value: col ? col.required : false, disabled: !!(col && col.is_primary) },
      { name: 'description', label: 'Mô tả, hướng dẫn nhập', value: col ? col.description || '' : '' },
      { name: 'decimals', label: 'Số chữ số thập phân', type: 'number', min: 0, max: 6, value: o.decimals ?? '' },
      { name: 'unit', label: 'Đơn vị tiền', value: o.unit || 'đồng' },
      { name: 'with_time', type: 'checkbox', label: 'Ngày', checkLabel: 'Kèm giờ, phút', value: !!o.with_time },
      { name: 'multi', type: 'checkbox', label: 'Số lượng', checkLabel: 'Cho chọn nhiều', value: col ? !!o.multi : true },
      { name: 'max_files', label: 'Số tệp tối đa mỗi ô', type: 'number', min: 1, max: 10, value: o.max_files || 5 },
      { name: 'choices', type: 'html', full: true, html: html`<div class="field"><label class="lbl">Danh sách lựa chọn</label><div data-choices></div><button type="button" class="btn sm mt" data-chadd>${icon('plus', 'sm')} Thêm lựa chọn</button><div class="help">Đổi tên lựa chọn sẽ cập nhật mọi bản ghi; bỏ lựa chọn sẽ xóa giá trị đó khỏi bản ghi.</div></div>` },
      { name: 'table_id', label: 'Bảng liên kết', type: 'select', options: tables.map((t) => ({ value: t.id, label: t.name })), value: o.table_id || '', numeric: true, disabled: !!(col && col.type === 'link') },
      { name: 'lookups', type: 'html', full: true, html: html`<div class="field"><label class="lbl">Cột tra cứu hiển thị kèm (tối đa 5)</label><div data-lookups class="checks"><span class="muted small">Chọn bảng liên kết trước</span></div></div>` },
      { name: 'formula', label: 'Công thức', type: 'textarea', rows: 3, full: true, value: o.formula || '', placeholder: 'VD: {Đơn giá} * {Số lượng}' },
      { name: 'fhelp', type: 'html', full: true, html: html`<div class="small muted">Tham chiếu cột bằng {Tên cột}; dùng được + - * / %, so sánh, hàm SUM, AVG, MIN, MAX, ROUND, ABS, CEIL, FLOOR, IF, AND, OR, NOT. Chỉ dùng cột Số, Tiền, Ngày (tính theo ngày), Ô đánh dấu, Công thức.
        <div class="tb-colchips">${T.columns.filter((c) => ['number', 'currency', 'formula', 'checkbox', 'date'].includes(c.type) && (!col || c.id !== col.id)).map((c) => html`<button type="button" class="chip sm" data-ins="${c.name}">{${c.name}}</button>`)}</div>
        <button type="button" class="btn sm" data-fcheck>Kiểm tra công thức</button> <span data-fres></span></div>` },
    ];
    let form0 = null;
    const lookupSel = new Set((o.lookup_cols || []).map(Number));
    const renderChoices = (f) => {
      const b = $('[data-choices]', f.container);
      b.innerHTML = String(html`${choices.map((c, i) => html`<div class="row mb tb-choice" data-ch="${i}"><input type="text" value="${c.label}" data-chl maxlength="120" placeholder="Tên lựa chọn"><select data-chc>${m0.colors.map((x) => html`<option value="${x}" ${x === c.color ? raw('selected') : ''}>${({ blue: 'Xanh dương', green: 'Xanh lá', orange: 'Cam', red: 'Đỏ', violet: 'Tím', cyan: 'Xanh ngọc', gray: 'Xám' })[x]}</option>`)}</select>${badge(c.label || 'Mẫu', c.color || 'gray')}<button type="button" class="btn xs ghost" data-chrm="${i}">${icon('x', 'sm')}</button></div>`)}`);
    };
    const readChoices = (f) => { $$('[data-ch]', f.container).forEach((row, i) => { choices[i].label = $('[data-chl]', row).value.trim(); choices[i].color = $('[data-chc]', row).value; }); };
    const loadLookups = async (f, tid) => {
      const b = $('[data-lookups]', f.container);
      if (!tid) { b.innerHTML = '<span class="muted small">Chọn bảng liên kết trước</span>'; return; }
      try {
        const lt = await api.get(`/tables/${tid}`);
        b.innerHTML = String(html`${lt.columns.filter((c) => !c.is_primary && !['link', 'file'].includes(c.type)).map((c) => html`<label class="check"><input type="checkbox" data-lk="${c.id}" ${lookupSel.has(c.id) ? raw('checked') : ''}> ${c.name}</label>`)}`);
      } catch (e) { b.textContent = e.message; }
    };
    let lastType = null; let lastTable = null;
    return formModal({
      title: col ? `Sửa cột “${col.name}”` : 'Thêm cột', size: 'lg', fields, submitText: col ? 'Lưu' : 'Thêm cột',
      onChange: (v, f) => {
        if (!form0) {
          form0 = f;
          renderChoices(f);
          on(f.container, 'click', '[data-chadd]', () => { readChoices(f); choices.push({ label: '', color: m0.colors[choices.length % m0.colors.length] }); renderChoices(f); });
          on(f.container, 'click', '[data-chrm]', (e, t) => { readChoices(f); choices.splice(Number(t.dataset.chrm), 1); renderChoices(f); });
          on(f.container, 'change', '[data-chc]', () => { readChoices(f); renderChoices(f); });
          on(f.container, 'click', '[data-ins]', (e, t) => { const ta = $('[name=formula]', f.container); ta.value += `{${t.dataset.ins}}`; ta.focus(); });
          on(f.container, 'click', '[data-fcheck]', async () => {
            const out = $('[data-fres]', f.container);
            try {
              const r = await api.post(`/tables/${id}/formula/check`, { formula: $('[name=formula]', f.container).value, col_id: col ? col.id : null });
              out.innerHTML = String(r.ok ? html`<span class="text-success">${icon('check', 'sm')} Công thức hợp lệ${r.sample !== null && r.sample !== undefined ? `, thử với bản ghi mới nhất: ${fmtNum(r.sample, 6)}` : ''}</span>` : html`<span class="text-danger">${r.error}</span>`);
            } catch (e) { out.textContent = e.message; }
          });
        }
        const t = v.type || (col && col.type);
        const show = (n, b) => f.show(n, b);
        show('decimals', ['number', 'currency', 'formula'].includes(t)); show('unit', t === 'currency'); show('with_time', t === 'date');
        show('multi', ['user', 'link'].includes(t)); show('max_files', t === 'file'); show('choices', ['select', 'multiselect'].includes(t));
        show('table_id', t === 'link'); show('lookups', t === 'link'); show('formula', t === 'formula'); show('fhelp', t === 'formula');
        show('required', !['formula', 'checkbox'].includes(t));
        if (t !== lastType) { lastType = t; }
        if (t === 'link' && String(v.table_id || '') !== String(lastTable)) { lastTable = v.table_id || ''; loadLookups(f, v.table_id); }
      },
      onSubmit: async (v, f) => {
        const t = v.type || col.type;
        const options = {};
        if (['number', 'currency', 'formula'].includes(t) && v.decimals !== null && v.decimals !== '') options.decimals = Number(v.decimals);
        if (t === 'currency') options.unit = v.unit;
        if (t === 'date') options.with_time = !!v.with_time;
        if (t === 'user' || t === 'link') options.multi = !!v.multi;
        if (t === 'file') options.max_files = Number(v.max_files) || 5;
        if (t === 'select' || t === 'multiselect') { readChoices(f); options.choices = choices.filter((c) => c.label); }
        if (t === 'link') { options.table_id = Number(v.table_id); options.lookup_cols = $$('[data-lk]', f.container).filter((x) => x.checked).map((x) => Number(x.dataset.lk)); }
        if (t === 'formula') options.formula = v.formula;
        const body = { name: v.name, required: !!v.required, description: v.description, options };
        if (!col || t !== col.type) body.type = t;
        if (col) await api.put(`/tables/${id}/columns/${col.id}`, body); else await api.post(`/tables/${id}/columns`, body);
        toast(col ? 'Đã lưu cột' : 'Đã thêm cột', 'success');
        return true;
      },
    });
  }

  // ------------------------------------------------------------------ Phân quyền
  async function openMembers() {
    const data = await api.get(`/tables/${id}/members`);
    let list = data.members.map((x) => ({ ...x }));
    let owner = data.owner_id;
    const m = modal({
      title: 'Phân quyền bảng', size: 'lg',
      body: html`<div class="notice mb">Quản lý: sửa cấu trúc cột, phân quyền, biểu mẫu, xóa bảng. Biên tập: thêm, sửa, xóa bản ghi, nhập dữ liệu. Xem: chỉ xem, xuất Excel. Gán cho phòng thì áp dụng cả phòng con. Khi một người có nhiều vai trò, vai trò cao nhất được áp dụng.</div>
        <div class="field mb"><label class="lbl">Người quản lý chính</label><div data-owner></div></div>
        <div data-ml></div>
        <div class="section-title">Thêm người hoặc phòng</div>
        <div class="row wrap mt"><div class="tb-grow" data-adduser></div><select data-addrole>${Object.entries(ROLE_LABEL).map(([v, l]) => html`<option value="${v}" ${v === 'viewer' ? raw('selected') : ''}>${l}</option>`)}</select><button class="btn sm" data-addu>${icon('plus', 'sm')} Thêm người</button></div>
        <div class="row wrap mt"><select data-adddept><option value="">— Chọn phòng —</option>${store.depts.map((d) => html`<option value="${d.id}">${d.name}</option>`)}</select><select data-addrole2>${Object.entries(ROLE_LABEL).map(([v, l]) => html`<option value="${v}" ${v === 'viewer' ? raw('selected') : ''}>${l}</option>`)}</select><button class="btn sm" data-addd>${icon('plus', 'sm')} Thêm phòng</button></div>`,
      footer: html`<button class="btn" data-close>Hủy</button><button class="btn primary" data-msave>Lưu phân quyền</button>`,
    });
    const ownerPick = userPicker($('[data-owner]', m.el), { value: owner });
    const userPick = userPicker($('[data-adduser]', m.el), { placeholder: 'Tìm người…' });
    const render = () => {
      $('[data-ml]', m.el).innerHTML = String(list.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Người, phòng</th><th>Vai trò</th><th></th></tr></thead><tbody>${list.map((x, i) => html`<tr><td>${x.kind === 'user' ? userCell(x.ref_id) : html`${icon('users', 'sm')} ${x.name}`}</td>
        <td><select data-mrole="${i}">${Object.entries(ROLE_LABEL).map(([v, l]) => html`<option value="${v}" ${v === x.role ? raw('selected') : ''}>${l}</option>`)}</select></td><td><button class="btn xs ghost" data-mrm="${i}" title="Bỏ">${icon('x', 'sm')}</button></td></tr>`)}</tbody></table></div>` : html`<div class="muted mb">Chưa gán cho người, phòng nào ngoài người quản lý chính.</div>`);
    };
    on(m.el, 'change', '[data-mrole]', (e, t) => { list[Number(t.dataset.mrole)].role = t.value; });
    on(m.el, 'click', '[data-mrm]', (e, t) => { list.splice(Number(t.dataset.mrm), 1); render(); });
    $('[data-addu]', m.el).addEventListener('click', () => {
      const uid = userPick.getValue(); if (!uid) { toast('Chọn người cần thêm', 'warning'); return; }
      list = list.filter((x) => !(x.kind === 'user' && x.ref_id === uid));
      list.push({ kind: 'user', ref_id: uid, role: $('[data-addrole]', m.el).value, name: (store.user(uid) || {}).full_name }); userPick.setValue(null); render();
    });
    $('[data-addd]', m.el).addEventListener('click', () => {
      const did = Number($('[data-adddept]', m.el).value); if (!did) { toast('Chọn phòng cần thêm', 'warning'); return; }
      list = list.filter((x) => !(x.kind === 'dept' && x.ref_id === did));
      list.push({ kind: 'dept', ref_id: did, role: $('[data-addrole2]', m.el).value, name: (store.dept(did) || {}).name }); render();
    });
    $('[data-msave]', m.el).addEventListener('click', async () => {
      owner = ownerPick.getValue();
      if (!owner) { toast('Cần chọn người quản lý chính', 'warning'); return; }
      try {
        const r = await api.put(`/tables/${id}/members`, { owner_id: owner, members: list.map((x) => ({ kind: x.kind, ref_id: x.ref_id, role: x.role })) });
        toast('Đã lưu phân quyền', 'success'); m.close();
        if (!r.my_role) { ctx.navigate('/tables'); return; }
        await reloadMeta(); load();
      } catch (e) { toastError(e); }
    });
    render();
  }

  // ------------------------------------------------------------------ Thùng rác
  async function openTrash() {
    const m = modal({ title: 'Thùng rác', size: 'lg', body: html`<div data-tl>${raw('<div class="loading"><span class="spinner"></span></div>')}</div>`, footer: html`${T.perm.manage ? html`<button class="btn danger left" data-empty>${icon('trash', 'sm')} Dọn sạch thùng rác</button>` : ''}<button class="btn" data-close>Đóng</button>`, onClose: async () => { await reloadMeta(); load(); } });
    const box = $('[data-tl]', m.el);
    const render = async () => {
      const r = await api.get(`/tables/${id}/records`, { trash: 1, size: 200 });
      box.innerHTML = String(r.records.length ? html`<div class="small muted mb">Bản ghi trong thùng rác tự xóa vĩnh viễn sau 90 ngày.</div><div class="table-wrap"><table class="table"><thead><tr><th>Bản ghi</th><th>Xóa lúc</th><th></th></tr></thead><tbody>${r.records.map((x) => html`<tr><td>${x.label || `Bản ghi ${x.seq}`}</td><td>${fmtDateTime(x.deleted_at)}</td>
        <td class="nowrap"><button class="btn xs" data-restore="${x.id}">${icon('undo', 'sm')} Khôi phục</button>${T.perm.manage ? html`<button class="btn xs ghost" data-purge="${x.id}" title="Xóa vĩnh viễn">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>` : empty('Thùng rác trống', 'trash'));
    };
    on(box, 'click', '[data-restore]', async (e, t) => { try { await api.post(`/tables/${id}/records/${t.dataset.restore}/restore`); toast('Đã khôi phục', 'success'); render(); } catch (err) { toastError(err); } });
    on(box, 'click', '[data-purge]', async (e, t) => {
      if (!(await confirmDialog('Xóa vĩnh viễn bản ghi này? Không thể khôi phục.', { danger: true, okText: 'Xóa vĩnh viễn' }))) return;
      try { await api.del(`/tables/${id}/records/${t.dataset.purge}/purge`); render(); } catch (err) { toastError(err); }
    });
    const emptyBtn = $('[data-empty]', m.el);
    if (emptyBtn) emptyBtn.addEventListener('click', async () => {
      if (!(await confirmDialog('Xóa vĩnh viễn mọi bản ghi trong thùng rác? Không thể khôi phục.', { danger: true, okText: 'Dọn sạch' }))) return;
      try { const r = await api.post(`/tables/${id}/trash/empty`); toast(`Đã xóa vĩnh viễn ${r.purged} bản ghi`, 'success'); render(); } catch (err) { toastError(err); }
    });
    render();
  }

  // ------------------------------------------------------------------ Nhập Excel / dán
  function openImport() {
    let rows = []; let headerRow = true; let fileName = '';
    const targets = T.columns.filter((c) => !['formula', 'file'].includes(c.type));
    const m = modal({
      title: 'Nhập dữ liệu từ Excel', size: 'xl',
      body: html`<div data-step1>
        <div class="notice mb">Chọn tệp Excel (.xlsx) hoặc dán dữ liệu sao chép từ Excel (mỗi dòng một bản ghi, các cột cách nhau bằng phím Tab). Sau đó ghép cột dữ liệu với cột của bảng, kiểm tra rồi nhập.</div>
        <div class="grid c2"><div class="field"><label class="lbl">Tệp Excel (.xlsx, tối đa 3,5 MB)</label><input type="file" accept=".xlsx" data-file></div>
          <div class="field"><label class="lbl">Hoặc dán dữ liệu</label><textarea rows="5" data-paste placeholder="Dán các ô đã sao chép từ Excel vào đây"></textarea></div></div>
        <label class="check mt"><input type="checkbox" data-hdr checked> Dòng đầu tiên là tiêu đề cột</label>
        <div data-sheets class="mt"></div></div>
        <div data-step2 hidden></div>`,
      footer: html`<button class="btn" data-close>Hủy</button><button class="btn" data-read>Đọc dữ liệu</button><button class="btn" data-check hidden>Kiểm tra</button><button class="btn primary" data-go hidden>Nhập</button>`,
    });
    let sheets = null;
    const toB64 = (buf) => { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
    $('[data-file]', m.el).addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      fileName = f.name;
      if (f.size > 3.5 * 1024 * 1024) { toast('Tệp quá lớn (tối đa 3,5 MB)', 'error'); return; }
      try {
        const r = await api.post(`/tables/${id}/import/parse`, { file_b64: toB64(await f.arrayBuffer()) });
        sheets = r.sheets.filter((s) => s.rows.length);
        $('[data-sheets]', m.el).innerHTML = String(sheets.length > 1 ? html`<div class="field"><label class="lbl">Trang tính</label><select data-sheet>${sheets.map((s, i) => html`<option value="${i}">${s.name} (${fmtNum(s.total)} dòng)</option>`)}</select></div>` : html`<div class="small muted">Đã đọc trang tính “${sheets[0] ? sheets[0].name : ''}”, ${fmtNum(sheets[0] ? sheets[0].total : 0)} dòng.</div>`);
      } catch (err) { toastError(err); }
    });
    const readRows = () => {
      const paste = $('[data-paste]', m.el).value;
      if (sheets && sheets.length) { const si = $('[data-sheet]', m.el); return sheets[si ? Number(si.value) : 0].rows; }
      if (paste.trim()) { fileName = ''; return paste.replace(/\r/g, '').split('\n').filter((l) => l.trim()).map((l) => l.split('\t')); }
      return null;
    };
    let mapping = []; let headers = []; let data = [];
    const step2 = $('[data-step2]', m.el);
    const auto = (h) => { const n = unaccent(h).trim(); const c = targets.find((x) => unaccent(x.name).trim() === n) || targets.find((x) => n && (unaccent(x.name).includes(n) || n.includes(unaccent(x.name)))); return c ? c.id : ''; };
    $('[data-read]', m.el).addEventListener('click', () => {
      rows = readRows();
      if (!rows || !rows.length) { toast('Chưa có dữ liệu: chọn tệp hoặc dán dữ liệu', 'warning'); return; }
      headerRow = $('[data-hdr]', m.el).checked;
      const width = Math.max(...rows.slice(0, 50).map((r) => r.length));
      headers = headerRow ? Array.from({ length: width }, (_, i) => String(rows[0][i] ?? `Cột ${i + 1}`)) : Array.from({ length: width }, (_, i) => `Cột ${i + 1}`);
      data = headerRow ? rows.slice(1) : rows;
      if (data.length > 40000) { toast('Quá 40.000 dòng', 'error'); return; }
      mapping = headers.map((h) => (headerRow ? auto(h) : ''));
      if (!mapping.some(Boolean) && !headerRow) mapping = headers.map((h, i) => (targets[i] ? targets[i].id : ''));
      $('[data-step1]', m.el).hidden = true; step2.hidden = false;
      $('[data-read]', m.el).hidden = true; $('[data-check]', m.el).hidden = false;
      renderMap();
    });
    const renderMap = () => {
      step2.innerHTML = String(html`<div class="mb">${fmtNum(data.length)} dòng dữ liệu. Ghép từng cột dữ liệu với cột của bảng (cột "${T.columns[0].name}" là bắt buộc).</div>
        <div class="table-wrap tb-import"><table class="table"><thead><tr>${headers.map((h, i) => html`<th><div class="small muted">${h}</div><select data-map="${i}"><option value="">— Bỏ qua —</option>${targets.map((c) => html`<option value="${c.id}" ${String(c.id) === String(mapping[i]) ? raw('selected') : ''}>${c.name}</option>`)}</select></th>`)}</tr></thead>
        <tbody>${data.slice(0, 8).map((r) => html`<tr>${headers.map((_, i) => html`<td class="small">${String(r[i] ?? '').slice(0, 80)}</td>`)}</tr>`)}</tbody></table></div>
        ${T.perm.manage ? html`<label class="check mt"><input type="checkbox" data-addch> Tự thêm lựa chọn mới cho cột Chọn một, Chọn nhiều</label>` : ''}
        <div data-result class="mt"></div>`);
    };
    on(step2, 'change', '[data-map]', (e, t) => { mapping[Number(t.dataset.map)] = t.value; $('[data-go]', m.el).hidden = true; });
    const CH = 1000;
    const run = async (dry) => {
      const addCh = !!($('[data-addch]', m.el) || {}).checked;
      const res = $('[data-result]', step2);
      let valid = 0; let errCount = 0; let created = 0; let errors = [];
      for (let i = 0; i < data.length; i += CH) {
        res.innerHTML = String(html`<span class="spinner"></span> ${dry ? 'Đang kiểm tra' : 'Đang nhập'} ${fmtNum(Math.min(i + CH, data.length))}/${fmtNum(data.length)} dòng…`);
        const r = await api.post(`/tables/${id}/import`, { rows: data.slice(i, i + CH), mapping: mapping.map((x) => (x ? Number(x) : null)), dry_run: dry, add_choices: addCh, skip_errors: true, start_line: i + (headerRow ? 2 : 1), file_name: fileName });
        if (dry) { valid += r.valid; errCount += r.error_count; } else { created += r.created; errCount += r.skipped; }
        errors = errors.concat(r.errors || []).slice(0, 100);
      }
      return { valid, errCount, created, errors };
    };
    const errList = (errors) => html`${errors.length ? html`<div class="tb-errors mt">${errors.map((x) => html`<div class="small"><b>Dòng ${x.line}:</b> ${x.error}</div>`)}</div>` : ''}`;
    $('[data-check]', m.el).addEventListener('click', async (e) => {
      e.target.disabled = true;
      try {
        const r = await run(true);
        $('[data-result]', step2).innerHTML = String(html`<div class="${r.errCount ? 'text-warning' : 'text-success'}">${fmtNum(r.valid)} dòng hợp lệ${r.errCount ? `, ${fmtNum(r.errCount)} dòng lỗi sẽ bị bỏ qua` : ''}.</div>${errList(r.errors)}`);
        const go = $('[data-go]', m.el); go.hidden = !r.valid; go.textContent = `Nhập ${fmtNum(r.valid)} dòng`;
      } catch (err) { toastError(err); } finally { e.target.disabled = false; }
    });
    $('[data-go]', m.el).addEventListener('click', async (e) => {
      e.target.disabled = true; $('[data-check]', m.el).disabled = true;
      try {
        const r = await run(false);
        toast(`Đã nhập ${fmtNum(r.created)} bản ghi`, 'success');
        $('[data-result]', step2).innerHTML = String(html`<div class="text-success">Đã nhập ${fmtNum(r.created)} bản ghi${r.errCount ? `, bỏ qua ${fmtNum(r.errCount)} dòng lỗi` : ''}.</div>${errList(r.errors)}`);
        e.target.hidden = true; await reloadMeta(); load();
      } catch (err) { toastError(err); e.target.disabled = false; $('[data-check]', m.el).disabled = false; }
    });
  }

  // ------------------------------------------------------------------ Biểu mẫu công khai
  async function openForms() {
    const m0 = await meta(true);
    const m = modal({ title: 'Biểu mẫu công khai', size: 'lg', body: html`<div data-fl></div>`, footer: html`<button class="btn" data-close>Đóng</button>${T.perm.forms ? html`<button class="btn primary" data-fnew>${icon('plus', 'sm')} Tạo biểu mẫu</button>` : ''}` });
    const box = $('[data-fl]', m.el);
    const render = async () => {
      const forms = await api.get(`/tables/${id}/forms`);
      box.innerHTML = String(html`${!m0.public_forms_enabled ? html`<div class="notice mb">Chức năng biểu mẫu công khai đang TẮT trên toàn hệ thống: đường dẫn chưa truy cập được. Quản trị hệ thống bật tại trang Bảng dữ liệu, Cấu hình biểu mẫu công khai (chỉ nên bật khi máy chủ chạy HTTPS).</div>` : ''}
        ${!m0.secure ? html`<div class="small text-warning mb">${icon('alert', 'sm')} Kết nối hiện tại chưa dùng HTTPS: không nên phát đường dẫn biểu mẫu ra ngoài cơ quan.</div>` : ''}
        ${!T.perm.forms ? html`<div class="small muted mb">Bạn chưa được cấp quyền tạo biểu mẫu công khai (tables.public_forms); chỉ xem, đóng hoặc xóa được.</div>` : ''}
        ${forms.length ? forms.map((f) => html`<div class="card card-body mb tb-form">
          <div class="row between"><div><b>${f.name}</b> ${f.enabled ? badge('Đang mở', 'green') : badge('Đã đóng', 'gray')}</div><div class="small muted">${fmtNum(f.submissions)} phản hồi${f.last_submit_at ? `, gần nhất ${relTime(f.last_submit_at)}` : ''}</div></div>
          <div class="row mt"><input type="text" readonly value="${location.origin}${f.url}" class="tb-url" aria-label="Đường dẫn biểu mẫu"><button class="btn sm" data-fcopy="${location.origin}${f.url}">${icon('copy', 'sm')} Sao chép</button><a class="btn sm" href="${f.url}" target="_blank" rel="noopener">${icon('external-link', 'sm')} Mở</a></div>
          <div class="row mt wrap">${T.perm.forms ? html`<button class="btn xs" data-fedit="${f.id}">${icon('edit', 'sm')} Sửa</button><button class="btn xs" data-ftoggle="${f.id}">${f.enabled ? 'Đóng biểu mẫu' : 'Mở lại'}</button><button class="btn xs" data-ftoken="${f.id}">${icon('refresh', 'sm')} Đổi đường dẫn</button>` : ''}
          <button class="btn xs ghost" data-fdel="${f.id}">${icon('trash', 'sm')} Xóa</button></div></div>`) : empty('Bảng chưa có biểu mẫu công khai', 'link')}`);
      box._forms = forms;
    };
    const getF = (fid) => box._forms.find((x) => String(x.id) === String(fid));
    on(box, 'click', '[data-fcopy]', (e, t) => copyText(t.dataset.fcopy));
    on(box, 'click', '[data-fedit]', async (e, t) => { if (await formEditor(getF(t.dataset.fedit))) render(); });
    on(box, 'click', '[data-ftoggle]', async (e, t) => { const f = getF(t.dataset.ftoggle); try { await api.put(`/tables/${id}/forms/${f.id}`, { enabled: !f.enabled }); render(); } catch (err) { toastError(err); } });
    on(box, 'click', '[data-ftoken]', async (e, t) => {
      if (!(await confirmDialog('Đổi đường dẫn bí mật? Đường dẫn cũ sẽ hết hiệu lực ngay.', { okText: 'Đổi đường dẫn' }))) return;
      try { await api.post(`/tables/${id}/forms/${t.dataset.ftoken}/token`); toast('Đã đổi đường dẫn', 'success'); render(); } catch (err) { toastError(err); }
    });
    on(box, 'click', '[data-fdel]', async (e, t) => {
      if (!(await confirmDialog('Xóa biểu mẫu này? Dữ liệu đã nhận vẫn giữ trong bảng.', { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/tables/${id}/forms/${t.dataset.fdel}`); render(); } catch (err) { toastError(err); }
    });
    const newBtn = $('[data-fnew]', m.el);
    if (newBtn) newBtn.addEventListener('click', async () => { if (await formEditor(null)) render(); });
    render();
  }
  async function formEditor(f) {
    const m0 = await meta();
    const eligible = T.columns.filter((c) => m0.public_types.includes(c.type));
    const cur = new Map(((f && f.fields) || []).map((x) => [x.col_id, x]));
    if (!f) eligible.filter((c) => c.required || c.is_primary).forEach((c) => cur.set(c.id, { col_id: c.id, label: c.name, required: true, help: '' }));
    return formModal({
      title: f ? `Sửa biểu mẫu “${f.name}”` : 'Tạo biểu mẫu công khai', size: 'xl', submitText: f ? 'Lưu' : 'Tạo biểu mẫu',
      fields: [
        { name: 'name', label: 'Tên biểu mẫu (hiển thị cho người gửi)', required: true, value: f ? f.name : `Phiếu ${T.name.toLowerCase()}`, full: true, maxlength: 200 },
        { name: 'intro', label: 'Lời giới thiệu', type: 'textarea', rows: 3, value: f ? f.intro || '' : '', placeholder: 'Mục đích thu thập thông tin, thời hạn, cách liên hệ…' },
        { name: 'thanks', label: 'Lời cảm ơn sau khi gửi', type: 'textarea', rows: 2, value: f ? f.thanks || '' : 'Cảm ơn ông/bà đã gửi thông tin. Ban Quản lý dự án sẽ xem xét và phản hồi theo quy định.' },
        { name: 'enabled', type: 'checkbox', label: 'Trạng thái', checkLabel: 'Mở nhận phản hồi', value: f ? f.enabled : true },
        { name: 'cols', type: 'html', full: true, html: html`<div class="field"><label class="lbl">Các trường của biểu mẫu</label>
          <div class="small muted mb">Chỉ dùng được cột Văn bản, Văn bản dài, Số, Tiền, Ngày, Chọn một, Chọn nhiều, Ô đánh dấu, Tệp (tệp tối đa 5 MB, chặn đuôi nguy hiểm). Cột bắt buộc của bảng phải có trong biểu mẫu.</div>
          <div class="table-wrap"><table class="table"><thead><tr><th>Dùng</th><th>Cột của bảng</th><th>Nhãn trên biểu mẫu</th><th>Bắt buộc</th><th>Hướng dẫn</th></tr></thead><tbody>
          ${eligible.map((c) => { const x = cur.get(c.id); return html`<tr data-fc="${c.id}"><td><input type="checkbox" data-use ${x ? raw('checked') : ''} ${c.required ? raw('checked disabled') : ''} aria-label="Dùng cột ${c.name}"></td><td>${c.name} <span class="small muted">(${c.type_label})</span></td>
            <td><input type="text" data-label value="${x ? x.label : c.name}" maxlength="200"></td><td><input type="checkbox" data-req ${x && x.required || c.required ? raw('checked') : ''} ${c.required ? raw('disabled') : ''}></td><td><input type="text" data-help value="${x ? x.help || '' : ''}" maxlength="500"></td></tr>`; })}</tbody></table></div></div>` },
      ],
      onSubmit: async (v, form) => {
        const fields = $$('[data-fc]', form.container).filter((r) => $('[data-use]', r).checked).map((r) => ({ col_id: Number(r.dataset.fc), label: $('[data-label]', r).value.trim(), required: $('[data-req]', r).checked, help: $('[data-help]', r).value.trim() }));
        const body = { name: v.name, intro: v.intro, thanks: v.thanks, enabled: !!v.enabled, fields };
        if (f) await api.put(`/tables/${id}/forms/${f.id}`, body); else await api.post(`/tables/${id}/forms`, body);
        toast('Đã lưu biểu mẫu', 'success');
        return true;
      },
    });
  }

  await load();
  if (ctx.query.record) openRecord(Number(ctx.query.record));
}

export default {
  routes: [
    { path: '/tables', render: renderList },
    { path: '/tables/:id', render: renderTable },
  ],
};
