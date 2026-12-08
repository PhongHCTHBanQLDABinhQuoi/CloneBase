// Giao diện module TÀI SẢN CÔNG: tài sản của tôi, sổ tài sản (hao mòn, giá trị còn lại), biến động có biên bản in được
// (cấp phát/bàn giao, thu hồi, điều chuyển, sửa chữa/bảo dưỡng, thanh lý, báo hỏng/mất), kiểm kê (quét mã QR), tem QR,
// báo cáo, danh mục & cấu hình, nhập CSV.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, badge, userCell, fmtDate, fmtDateTime, relTime, pageHead, tabs, empty, formModal, confirmDialog,
  promptDialog, toast, toastError, download, qs, todayStr, modal, dropdownMenu, pager, parseDate, progressBar,
} from '../core/ui.js';
import { mountAttachments, mountComments, historyTimeline } from '../core/components.js';

const STATUS_COLOR = { in_use: 'green', unused: 'cyan', broken: 'red', repairing: 'orange', pending_disposal: 'violet', disposed: 'gray', lost: 'red' };
const MOVE_COLOR = { pending: 'orange', in_progress: 'blue', done: 'green', rejected: 'red', cancelled: 'gray' };
const AUDIT_COLOR = { pending: 'gray', found: 'green', missing: 'red', broken: 'orange', surplus: 'violet' };
const MOVE_ICON = { allocate: 'send', revoke: 'undo', transfer: 'refresh', repair: 'settings', dispose: 'trash', report: 'alert' };
const DISPOSE_METHODS = ['Bán thanh lý', 'Phá dỡ, hủy bỏ', 'Điều chuyển cho cơ quan, đơn vị khác', 'Hình thức khác'];

let META = null;
async function getMeta(force = false) {
  if (!META || force) META = await api.get('/assets/meta');
  return META;
}
const canRegister = (m) => m.perm.all || m.perm.deptIds.length > 0;

// ------------------------------------------------------------------ Định dạng
const group3 = (v) => String(Math.abs(Math.round(Number(v) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
/** Tiền: 1.234.567 đ */
export function money(n) {
  if (n === null || n === undefined || n === '') return '';
  return `${Number(n) < 0 ? '-' : ''}${group3(n)} đ`;
}
const num = (n) => (n === null || n === undefined || n === '' ? '' : `${Number(n) < 0 ? '-' : ''}${group3(n)}`);
const rateText = (r) => (r ? `${String(Math.round(Number(r) * 100) / 100).replace('.', ',')}%/năm` : '—');
const stBadge = (m, s) => badge(m.status[s] || s || '—', STATUS_COLOR[s] || 'gray');
const mvBadge = (m, s) => badge(m.moveStatus[s] || s, MOVE_COLOR[s] || 'gray');
const longDate = (d) => {
  const x = parseDate(d) || new Date();
  return `ngày ${String(x.getDate()).padStart(2, '0')} tháng ${String(x.getMonth() + 1).padStart(2, '0')} năm ${x.getFullYear()}`;
};
const opts = (list, val, allLabel) => html`${allLabel !== undefined ? html`<option value="">${allLabel}</option>` : ''}${list.map((x) => html`<option value="${x.id}" ${String(x.id) === String(val ?? '') ? raw('selected') : ''}>${x.name}</option>`)}`;

function shell(m, active) {
  const p = m.perm;
  return tabs([
    { key: 'mine', label: 'Tài sản của tôi', href: '#/assets/mine', icon: 'user' },
    canRegister(m) ? { key: 'register', label: 'Sổ tài sản', href: '#/assets', icon: 'archive' } : null,
    { key: 'moves', label: 'Biến động', href: '#/assets/moves', icon: 'refresh' },
    p.all || m.audit_member ? { key: 'audits', label: 'Kiểm kê', href: '#/assets/audits', icon: 'clipboard' } : null,
    p.report ? { key: 'reports', label: 'Báo cáo', href: '#/assets/reports', icon: 'bar-chart' } : null,
    p.manage ? { key: 'catalog', label: 'Danh mục & cấu hình', href: '#/assets/catalog', icon: 'settings' } : null,
  ].filter(Boolean), active);
}

// ================================================================== Biểu mẫu tài sản
export async function openAssetForm({ asset = null } = {}) {
  const m = await getMeta();
  const isNew = !asset;
  const catOpts = m.categories.map((c) => ({ value: c.id, label: `${c.name} (${m.kind[c.kind]})` }));
  const fields = [
    { type: 'section', label: 'Thông tin tài sản' },
    { name: 'name', label: 'Tên tài sản', required: true, full: true, placeholder: 'VD: Máy tính để bàn Dell OptiPlex 7010' },
    { name: 'category_id', label: 'Loại tài sản', type: 'select', numeric: true, options: catOpts, required: true },
    { name: 'code', label: 'Mã tài sản', placeholder: isNew ? 'Để trống → tự sinh' : '', help: isNew ? `Tự sinh theo mẫu ${m.settings.code_pattern}` : 'Đổi mã sẽ phải in lại tem QR' },
    { name: 'spec', label: 'Quy cách, thông số kỹ thuật', type: 'textarea', rows: 2 },
    { name: 'serial_no', label: 'Số seri' }, { name: 'origin_country', label: 'Nước sản xuất' },
    { name: 'manufacture_year', label: 'Năm sản xuất', type: 'number', min: 1900, max: 2100 },
    { name: 'quantity', label: 'Số lượng', type: 'number', min: 1, help: 'Tài sản cố định: 1. Công cụ, dụng cụ: có thể nhiều' },
    { name: 'unit', label: 'Đơn vị tính', placeholder: 'cái, bộ, chiếc…' },
    { type: 'section', label: 'Nguyên giá, nguồn hình thành, hao mòn' },
    { name: 'purchase_date', label: 'Ngày mua', type: 'date' }, { name: 'in_use_date', label: 'Ngày đưa vào sử dụng', type: 'date', help: 'Căn cứ tính hao mòn' },
    { name: 'original_cost', label: 'Nguyên giá (đồng)', type: 'number', min: 0, step: 1, help: 'Tổng giá trị (cả số lượng)' },
    { name: 'source_id', label: 'Nguồn hình thành', type: 'select', numeric: true, options: m.sources.map((s) => ({ value: s.id, label: s.name })) },
    { name: 'voucher_no', label: 'Số chứng từ / hóa đơn' }, { name: 'voucher_date', label: 'Ngày chứng từ', type: 'date' },
    { name: 'supplier', label: 'Nhà cung cấp' }, { name: 'warranty_until', label: 'Bảo hành đến', type: 'date' },
    { name: 'depreciation_rate', label: 'Tỷ lệ hao mòn riêng (%/năm)', type: 'number', min: 0, max: 100, step: 0.01, help: 'Để trống = theo loại tài sản' },
    { name: 'opening_depreciation', label: 'Hao mòn lũy kế đầu kỳ (đồng)', type: 'number', min: 0, help: 'Khi chuyển số liệu từ sổ sách/Base' },
    { name: 'opening_year', label: 'Số dư tính đến hết năm', type: 'number', min: 1900, max: 2100 },
    { type: 'section', label: isNew ? 'Sử dụng (để trống = nhập kho)' : 'Sử dụng — chỉ điều chỉnh sai sót; giao/nhận thực tế dùng nghiệp vụ Cấp phát, Điều chuyển, Thu hồi' },
    { name: 'department_id', label: 'Phòng sử dụng', type: 'department' },
    { name: 'holder_id', label: 'Người sử dụng', type: 'user' },
    { name: 'location_id', label: 'Địa điểm', type: 'select', numeric: true, options: m.locations.map((l) => ({ value: l.id, label: l.name })) },
    asset && asset.status === 'repairing' ? null : { name: 'status', label: 'Tình trạng', type: 'select', options: ['in_use', 'unused', 'broken', 'pending_disposal'].map((k) => ({ value: k, label: m.status[k] })), placeholder: '— Tự xác định —' },
    { type: 'section', label: 'Bảo dưỡng định kỳ' },
    { name: 'maintenance_months', label: 'Chu kỳ bảo dưỡng (tháng)', type: 'number', min: 0, max: 120, help: 'Để trống = theo loại' },
    { name: 'last_maintenance_date', label: 'Bảo dưỡng gần nhất', type: 'date' }, { name: 'next_maintenance_date', label: 'Hạn bảo dưỡng kế tiếp', type: 'date' },
    { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    { name: 'photo', label: 'Ảnh tài sản (1 ảnh)', type: 'files' },
    isNew ? { name: 'file_ids', label: 'Chứng từ (hóa đơn, biên bản nghiệm thu, hợp đồng…)', type: 'files' } : null,
  ].filter(Boolean);
  const values = asset ? { ...asset } : { quantity: 1, in_use_date: todayStr(), source_id: (m.sources[0] || {}).id };
  return formModal({
    title: isNew ? 'Ghi tăng tài sản' : `Sửa tài sản ${asset.code}`, size: 'lg', fields, values, submitText: isNew ? 'Ghi tăng' : 'Lưu',
    onChange: (v, form) => {
      const cat = m.categories.find((c) => c.id === Number(v.category_id));
      const setHelp = (name, text) => { const h = $(`[data-field="${name}"] .help`, form.container); if (h) h.textContent = text; };
      setHelp('original_cost', v.original_cost ? `= ${money(v.original_cost)} (tổng giá trị cả số lượng)` : 'Tổng giá trị (cả số lượng)');
      if (cat) {
        setHelp('depreciation_rate', cat.depreciation_rate ? `Để trống = theo loại (${rateText(cat.depreciation_rate)})` : 'Loại này không tính hao mòn');
        setHelp('maintenance_months', cat.maintenance_months ? `Để trống = theo loại (${cat.maintenance_months} tháng)` : 'Để trống = không nhắc bảo dưỡng');
        const unit = $('[name="unit"]', form.container);
        if (unit && !unit.value && cat.unit) unit.value = cat.unit;
      }
      if (v.opening_depreciation) setHelp('opening_depreciation', `= ${money(v.opening_depreciation)}`);
    },
    onSubmit: async (v) => {
      const body = { ...v };
      const photo = (v.photo || [])[0];
      delete body.photo;
      if (photo) body.photo_file_id = photo;
      for (const k of Object.keys(body)) if (body[k] === '') body[k] = null;
      if (!isNew) {
        delete body.file_ids;
        const r = await api.put(`/assets/${asset.id}`, body);
        toast(r.changed && r.changed.length ? `Đã lưu: ${r.changed.join(', ')}` : 'Không có thay đổi', 'success');
        return { id: asset.id };
      }
      const r = await api.post('/assets', body);
      toast(`Đã ghi tăng tài sản ${r.code}`, 'success');
      if (r.warning) toast(r.warning, 'warning', 9000);
      return r;
    },
  });
}

// ================================================================== Biểu mẫu nghiệp vụ (biên bản)
/** Lập biên bản biến động cho danh sách tài sản [{id, code, name}] (rỗng → nhập/quét mã). */
export async function openMoveForm(type, assets = []) {
  const m = await getMeta();
  const me = store.me.id;
  const locOpts = m.locations.map((l) => ({ value: l.id, label: l.name }));
  const F = [];
  if (!assets.length) F.push({ name: 'codes', label: 'Mã tài sản — quét mã QR hoặc nhập, mỗi dòng một mã', type: 'textarea', rows: 3, required: true, full: true });
  const values = { move_date: todayStr() };
  switch (type) {
    case 'allocate': case 'transfer':
      F.push(
        { name: 'to_user_id', label: 'Người nhận', type: 'user', help: type === 'allocate' ? 'Người nhận phải xác nhận trên hệ thống (hoặc Phòng HCTH xác nhận thay khi đã ký biên bản giấy)' : 'Để trống nếu chỉ điều chuyển phòng/địa điểm' },
        { name: 'to_dept_id', label: 'Phòng nhận', type: 'department', help: 'Để trống = phòng của người nhận' },
        { name: 'to_location_id', label: 'Địa điểm đặt', type: 'select', numeric: true, options: locOpts },
        { name: 'move_date', label: 'Ngày bàn giao', type: 'date', required: true },
        { name: 'giver_id', label: 'Người giao (ký biên bản)', type: 'user', help: type === 'transfer' ? 'Để trống = người đang sử dụng' : '' },
        { name: 'reason', label: type === 'allocate' ? 'Mục đích sử dụng' : 'Lý do điều chuyển', type: 'textarea', rows: 2 },
      );
      if (type === 'allocate') values.giver_id = me;
      break;
    case 'revoke':
      F.push(
        { name: 'to_location_id', label: 'Thu hồi về', type: 'select', numeric: true, options: locOpts },
        { name: 'move_date', label: 'Ngày thu hồi', type: 'date', required: true },
        { name: 'receiver_id', label: 'Người nhận (Phòng HCTH)', type: 'user' },
        { name: 'reason', label: 'Lý do thu hồi', type: 'textarea', rows: 2 },
      );
      values.to_location_id = m.settings.store_location_id; values.receiver_id = me;
      break;
    case 'repair':
      F.push(
        { name: 'repair_kind', label: 'Loại', type: 'radio', options: [{ value: 'repair', label: 'Sửa chữa' }, { value: 'maintenance', label: 'Bảo dưỡng định kỳ' }], required: true },
        { name: 'move_date', label: 'Ngày đưa đi', type: 'date', required: true },
        { name: 'vendor', label: 'Đơn vị sửa chữa, bảo dưỡng', full: true },
        { name: 'cost', label: 'Chi phí dự kiến (đồng)', type: 'number', min: 0 },
        { name: 'assignee_id', label: 'Giao việc theo dõi cho', type: 'user', help: 'Tạo công việc trong module Công việc (không bắt buộc)' },
        { name: 'reason', label: 'Tình trạng hư hỏng / nội dung yêu cầu', type: 'textarea', rows: 3, required: true },
      );
      values.repair_kind = 'repair';
      break;
    case 'dispose':
      F.push(
        { name: 'decision_no', label: 'Số quyết định thanh lý', required: true, placeholder: 'VD: 15/QĐ-BQLDA' },
        { name: 'decision_date', label: 'Ngày quyết định', type: 'date' },
        { name: 'method', label: 'Hình thức thanh lý', type: 'select', options: DISPOSE_METHODS.map((x) => ({ value: x, label: x })) },
        { name: 'move_date', label: 'Ngày thanh lý (ghi giảm)', type: 'date', required: true },
        { name: 'recovery_value', label: 'Giá trị thu hồi (đồng)', type: 'number', min: 0 },
        { name: 'cost', label: 'Chi phí thanh lý (đồng)', type: 'number', min: 0 },
        { name: 'reason', label: 'Lý do thanh lý', type: 'textarea', rows: 2 },
      );
      values.method = DISPOSE_METHODS[0];
      break;
    case 'report':
      F.push(
        { name: 'report_kind', label: 'Báo', type: 'radio', options: [{ value: 'broken', label: 'Tài sản bị hỏng' }, { value: 'lost', label: 'Tài sản bị mất' }], required: true, full: true },
        { name: 'reason', label: 'Mô tả tình trạng hỏng / hoàn cảnh mất', type: 'textarea', rows: 3, required: true },
        { name: 'move_date', label: 'Ngày phát hiện', type: 'date', required: true },
      );
      values.report_kind = 'broken';
      break;
    default: break;
  }
  F.push({ name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 });
  F.push({ name: 'file_ids', label: type === 'report' ? 'Ảnh, tài liệu kèm theo' : 'Tệp kèm theo (biên bản đã ký, quyết định, báo giá…)', type: 'files' });
  const list = assets.map((a) => `${a.code}${a.name ? ` – ${a.name}` : ''}`);
  const intro = html`${assets.length ? html`<div class="small mb"><b>${assets.length} tài sản:</b> ${list.slice(0, 12).join('; ')}${list.length > 12 ? ` … và ${list.length - 12} tài sản khác` : ''}</div>` : ''}
    ${type === 'report' ? html`<div class="small muted">Báo cáo được gửi Phòng HCTH (người quản lý tài sản) xác nhận.</div>` : ''}`;
  const r = await formModal({
    title: `${m.moveType[type]}${type === 'report' ? '' : ' — lập biên bản'}`, size: 'lg', fields: F, values, intro,
    submitText: type === 'report' ? 'Gửi báo cáo' : 'Lập biên bản',
    onSubmit: async (v) => {
      let ids = assets.map((a) => a.id);
      if (!ids.length) {
        const codes = String(v.codes || '').split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);
        ids = [];
        for (const c of codes) {
          try { ids.push((await api.get('/assets/lookup', { code: c })).id); } catch (e) { throw new Error(`Mã "${c}": ${e.message}`); }
        }
      }
      const body = { ...v, type, asset_ids: [...new Set(ids)] };
      delete body.codes;
      for (const k of Object.keys(body)) if (body[k] === '' || body[k] === null) delete body[k];
      return api.post('/assets/moves', body);
    },
  });
  if (r && r.id) toast(`Đã lập ${r.code}${r.status === 'pending' && type !== 'report' ? ' — chờ người nhận xác nhận' : ''}`, 'success');
  return r;
}

// ================================================================== Sổ tài sản
const SEL = new Map(); // id → {id, code, name}

async function registerPage(el, ctx) {
  const m = await getMeta(true);
  if (!canRegister(m)) return minePage(el, ctx);
  ctx.setTitle('Sổ tài sản');
  const q = ctx.query; const p = m.perm;
  const filter = {
    q: q.q, category_id: q.category_id, kind: q.kind, status: q.status, department_id: q.department_id, location_id: q.location_id,
    source_id: q.source_id, maintenance_due: q.maintenance_due, sort: q.sort,
  };
  const d = await api.get('/assets', { ...filter, page: q.page || 1, size: 50 });
  const depts = p.all ? store.depts : store.depts.filter((x) => p.deptIds.includes(x.id));
  const row = (a) => html`<tr class="clickable" data-aid="${a.id}">
    <td><input type="checkbox" data-sel="${a.id}" ${SEL.has(a.id) ? raw('checked') : ''}></td>
    <td class="nowrap bold">${a.code}</td>
    <td><div>${a.name}</div><div class="small muted">${a.category_name || ''}${a.kind === 'tool' ? `, ${num(a.quantity)} ${a.unit || ''}` : ''}${a.serial_no ? `, Seri ${a.serial_no}` : ''}</div></td>
    <td>${a.holder_id ? userCell(a.holder_id, a.department_name) : html`<span class="small">${a.department_name || html`<span class="muted">Kho / chưa giao</span>`}</span>`}</td>
    <td class="small">${a.location_name || ''}</td>
    <td class="num nowrap">${money(a.original_cost)}</td>
    <td class="num nowrap">${a.rate ? money(a.remaining) : html`<span class="muted" title="Không tính hao mòn">—</span>`}</td>
    <td>${stBadge(m, a.status)} ${a.pending_move_id ? badge('Chờ nhận', 'orange') : ''} ${a.maintenance_due ? badge('Đến hạn bảo dưỡng', 'orange') : ''}</td></tr>`;
  el.innerHTML = String(html`${pageHead({
    title: 'Tài sản công', sub: p.all ? 'Sổ tài sản toàn cơ quan — nguyên giá, hao mòn, giá trị còn lại, người/phòng sử dụng' : 'Tài sản các phòng bạn quản lý',
    actions: html`${p.manage ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Ghi tăng tài sản</button>
      <button class="btn" data-act="import">${icon('upload', 'sm')} Nhập CSV</button>
      <button class="btn" data-act="newmove">${icon('file-text', 'sm')} Lập biên bản</button>` : ''}
      <button class="btn" data-act="labels" title="In tem QR các tài sản đã chọn (hoặc đang lọc)">${icon('printer', 'sm')} In tem</button>
      <button class="btn" data-act="csv" title="Xuất Excel (CSV)">${icon('download', 'sm')} CSV</button>`,
  })}
  ${shell(m, 'register')}
  <div class="filters">
    <input type="search" placeholder="Tìm mã, tên, số seri…" value="${q.q || ''}" data-f="q">
    <select data-f="category_id">${opts(m.categories, q.category_id, 'Mọi loại tài sản')}</select>
    <select data-f="kind"><option value="">TSCĐ và CCDC</option>${Object.entries(m.kind).map(([k, l]) => html`<option value="${k}" ${q.kind === k ? raw('selected') : ''}>${l}</option>`)}</select>
    <select data-f="status"><option value="">Còn trên sổ</option><option value="all" ${q.status === 'all' ? raw('selected') : ''}>Mọi tình trạng (kể cả đã ghi giảm)</option>
      ${Object.entries(m.status).map(([k, l]) => html`<option value="${k}" ${q.status === k ? raw('selected') : ''}>${l}</option>`)}</select>
    <select data-f="department_id"><option value="">Mọi phòng</option>${p.all ? html`<option value="none" ${q.department_id === 'none' ? raw('selected') : ''}>Kho / chưa giao phòng</option>` : ''}${opts(depts, q.department_id)}</select>
    <select data-f="location_id">${opts(m.locations, q.location_id, 'Mọi địa điểm')}</select>
    <select data-f="source_id">${opts(m.sources, q.source_id, 'Mọi nguồn hình thành')}</select>
    <label class="check"><input type="checkbox" data-f="maintenance_due" ${q.maintenance_due === '1' ? raw('checked') : ''}> Đến hạn bảo dưỡng</label>
    <select data-f="sort">${[['', 'Sắp xếp theo mã'], ['name', 'Theo tên'], ['cost', 'Nguyên giá giảm dần'], ['in_use', 'Mới đưa vào sử dụng'], ['created', 'Mới ghi tăng'], ['dept', 'Theo phòng']].map(([k, l]) => html`<option value="${k}" ${(q.sort || '') === k ? raw('selected') : ''}>${l}</option>`)}</select>
  </div>
  <div data-selbar></div>
  <div class="small muted mb">${num(d.total)} tài sản, Nguyên giá <b>${money(d.totals.original_cost)}</b>, Hao mòn lũy kế ${money(d.totals.accumulated)}, Giá trị còn lại (31/12/${d.year}) <b>${money(d.totals.remaining)}</b></div>
  ${d.items.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th style="width:32px"><input type="checkbox" data-selall title="Chọn cả trang"></th><th>Mã</th><th>Tên tài sản</th><th>Phòng / người sử dụng</th><th>Địa điểm</th><th class="num">Nguyên giá</th><th class="num">Còn lại</th><th>Tình trạng</th></tr></thead>
    <tbody>${d.items.map(row)}</tbody></table></div>${pager({ page: d.page, size: d.size, total: d.total })}`
    : html`<div class="card">${empty(q.q || q.status || q.category_id ? 'Không có tài sản phù hợp bộ lọc' : 'Chưa có tài sản. Dùng "Ghi tăng tài sản" hoặc "Nhập CSV" để chuyển dữ liệu từ Base / sổ sách.', 'archive')}</div>`}`);

  const selbar = () => {
    const box = $('[data-selbar]', el);
    if (!SEL.size) { box.innerHTML = ''; return; }
    box.innerHTML = String(html`<div class="card card-body mb row wrap"><b>Đã chọn ${SEL.size} tài sản</b>
      <button class="btn sm" data-act="labels">${icon('printer', 'sm')} In tem</button>
      ${p.manage ? ['allocate', 'transfer', 'revoke', 'repair', 'dispose'].map((t) => html`<button class="btn sm" data-bulk="${t}">${icon(MOVE_ICON[t], 'sm')} ${m.moveType[t]}</button>`) : ''}
      <button class="btn sm ghost ml-auto" data-act="clearsel">${icon('x', 'sm')} Bỏ chọn</button></div>`);
  };
  selbar();
  const apply = () => {
    const patch = { page: '' };
    $$('[data-f]', el).forEach((i) => { patch[i.dataset.f] = i.type === 'checkbox' ? (i.checked ? '1' : '') : i.value; });
    ctx.setQuery(patch, { replace: true });
  };
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', apply));
  on(el, 'click', '[data-aid]', (e, t) => { if (!e.target.closest('[data-sel]')) ctx.navigate(`/assets/${t.dataset.aid}`); });
  on(el, 'change', '[data-sel]', (e, t) => {
    const a = d.items.find((x) => x.id === Number(t.dataset.sel));
    if (t.checked) SEL.set(a.id, { id: a.id, code: a.code, name: a.name }); else SEL.delete(a.id);
    selbar();
  });
  on(el, 'change', '[data-selall]', (e, t) => {
    for (const a of d.items) { if (t.checked) SEL.set(a.id, { id: a.id, code: a.code, name: a.name }); else SEL.delete(a.id); }
    $$('[data-sel]', el).forEach((c) => { c.checked = t.checked; });
    selbar();
  });
  on(el, 'click', '[data-page]', (e, t) => ctx.setQuery({ page: t.dataset.page }, { replace: true }));
  on(el, 'click', '[data-act=clearsel]', () => { SEL.clear(); $$('[data-sel]', el).forEach((c) => { c.checked = false; }); selbar(); });
  on(el, 'click', '[data-act=csv]', () => download(`/api/assets${qs({ ...filter, format: 'csv' })}`));
  on(el, 'click', '[data-act=labels]', () => ctx.navigate(`/assets/labels${SEL.size ? qs({ ids: [...SEL.keys()].join(',') }) : qs(filter)}`));
  on(el, 'click', '[data-act=new]', async () => { const r = await openAssetForm(); if (r && r.id) ctx.navigate(`/assets/${r.id}`); });
  on(el, 'click', '[data-act=import]', () => openImport(() => ctx.setQuery({}, { replace: true })));
  on(el, 'click', '[data-act=newmove]', (e, b) => moveMenu(b, m, [], ctx));
  on(el, 'click', '[data-bulk]', async (e, b) => {
    const r = await openMoveForm(b.dataset.bulk, [...SEL.values()]);
    if (r && r.id) { SEL.clear(); ctx.navigate(`/assets/moves/${r.id}`); }
  });
  if (q.new === '1' && p.manage) { history.replaceState(null, '', `#/assets${qs({ ...q, new: '' })}`); const r = await openAssetForm(); if (r && r.id) ctx.navigate(`/assets/${r.id}`); }
}

function moveMenu(anchor, m, assets, ctx) {
  dropdownMenu(anchor, ['allocate', 'transfer', 'revoke', 'repair', 'dispose', 'report'].map((t) => ({
    label: m.moveType[t], icon: MOVE_ICON[t],
    onClick: async () => { const r = await openMoveForm(t, assets); if (r && r.id) ctx.navigate(`/assets/moves/${r.id}`); },
  })));
}

// ================================================================== Nhập CSV
function openImport(onDone) {
  let csvText = ''; let checked = null;
  const mm = modal({
    title: 'Nhập tài sản hàng loạt từ CSV', size: 'xl',
    body: html`<div class="small mb">Dùng để chuyển dữ liệu từ Base Asset hoặc sổ sách (Excel → Lưu dạng CSV UTF-8). Cột bắt buộc: <b>Tên tài sản</b>, <b>Loại tài sản</b> (mã hoặc tên loại).
      Các cột khác: Mã tài sản (trống → tự sinh), Quy cách, Số seri, Nước sản xuất, Năm sản xuất, Ngày mua, Ngày đưa vào sử dụng (dd/mm/yyyy), Nguyên giá, Nguồn hình thành,
      Số lượng, Đơn vị tính, Phòng sử dụng (mã/tên phòng), Người sử dụng (tên đăng nhập), Địa điểm, Tình trạng, Tỷ lệ hao mòn, Hao mòn lũy kế + Năm số dư hao mòn (số dư khi chuyển), Số chứng từ, Nhà cung cấp, Chu kỳ bảo dưỡng, Ghi chú.
      <a href="/api/assets/import/template">${icon('download', 'sm')} Tải tệp mẫu</a></div>
      <div class="row wrap mb"><input type="file" accept=".csv,text/csv" data-file style="max-width:360px">
        <label class="check"><input type="checkbox" data-opt="create_locations"> Tự tạo địa điểm chưa có trong danh mục</label>
        <label class="check"><input type="checkbox" data-opt="skip_errors"> Bỏ qua dòng lỗi khi nhập</label></div>
      <div data-result class="small muted">Chọn tệp CSV rồi bấm "Kiểm tra".</div>`,
    footer: html`<button class="btn" data-close>Đóng</button><button class="btn" data-check disabled>${icon('check', 'sm')} Kiểm tra</button><button class="btn primary" data-import disabled>${icon('upload', 'sm')} Nhập vào sổ</button>`,
  });
  const box = $('[data-result]', mm.el);
  const optv = (k) => $(`[data-opt="${k}"]`, mm.el).checked;
  const render = (r, done) => {
    box.innerHTML = String(html`<div class="row wrap mb">${badge(`${r.total} dòng`, 'gray')} ${badge(`${r.valid} hợp lệ`, 'green')} ${r.invalid ? badge(`${r.invalid} lỗi`, 'red') : ''}
      ${r.new_locations && r.new_locations.length ? badge(`Tạo ${r.new_locations.length} địa điểm mới: ${r.new_locations.join(', ')}`, 'orange') : ''}
      ${r.unknown_columns && r.unknown_columns.length ? badge(`Cột không nhận ra (bỏ qua): ${r.unknown_columns.join(', ')}`, 'orange') : ''}
      ${done ? badge(`Đã nhập ${r.imported} tài sản`, 'green') : ''}</div>
      ${r.errors && r.errors.length ? html`<div class="bold mb">Dòng lỗi</div><div class="table-wrap mb" style="max-height:200px"><table class="table"><thead><tr><th>Dòng</th><th>Tên</th><th>Lỗi</th></tr></thead>
        <tbody>${r.errors.map((x) => html`<tr><td>${x.line}</td><td>${x.name}</td><td class="text-danger">${x.message}</td></tr>`)}</tbody></table></div>` : ''}
      ${r.preview && r.preview.length && !done ? html`<div class="bold mb">Xem trước (tối đa 30 dòng hợp lệ)</div><div class="table-wrap" style="max-height:260px"><table class="table"><thead><tr><th>Dòng</th><th>Mã</th><th>Tên</th><th>Loại</th><th>Ngày sử dụng</th><th class="num">Nguyên giá</th><th>SL</th><th>Phòng</th><th>Người sử dụng</th><th>Địa điểm</th></tr></thead>
        <tbody>${r.preview.map((x) => html`<tr><td>${x.line}</td><td>${x.code || html`<i class="muted">tự sinh</i>`}</td><td>${x.name}</td><td class="small">${x.category_name}</td><td>${fmtDate(x.in_use_date)}</td>
          <td class="num nowrap">${money(x.original_cost || 0)}</td><td>${x.quantity || 1}</td><td class="small">${x.department_name}</td><td class="small">${x.holder_name}</td><td class="small">${x.location_name}</td></tr>`)}</tbody></table></div>` : ''}`);
  };
  $('[data-file]', mm.el).addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    csvText = await f.text(); checked = null;
    $('[data-check]', mm.el).disabled = false; $('[data-import]', mm.el).disabled = true;
    box.textContent = `Đã chọn ${f.name} — bấm "Kiểm tra".`;
  });
  $$('[data-opt]', mm.el).forEach((c) => c.addEventListener('change', () => { checked = null; $('[data-import]', mm.el).disabled = true; }));
  $('[data-check]', mm.el).addEventListener('click', async () => {
    try {
      checked = await api.post('/assets/import', { csv: csvText, dry_run: true, create_locations: optv('create_locations') });
      render(checked);
      $('[data-import]', mm.el).disabled = !checked.valid || (checked.invalid > 0 && !optv('skip_errors'));
    } catch (e) { toastError(e); }
  });
  $('[data-import]', mm.el).addEventListener('click', async (e) => {
    if (!checked) return;
    if (!(await confirmDialog(`Nhập ${checked.valid} tài sản vào sổ?${checked.invalid ? ` (bỏ qua ${checked.invalid} dòng lỗi)` : ''}`))) return;
    e.target.disabled = true;
    try {
      const r = await api.post('/assets/import', { csv: csvText, create_locations: optv('create_locations'), skip_errors: optv('skip_errors') });
      render(r, true); toast(`Đã nhập ${r.imported} tài sản`, 'success');
      await getMeta(true);
      if (onDone) onDone();
    } catch (err) { toastError(err); e.target.disabled = false; }
  });
}

// ================================================================== Chi tiết tài sản
async function detailPage(el, ctx) {
  const [m, a] = await Promise.all([getMeta(), api.get(`/assets/${ctx.params.id}`)]);
  ctx.setTitle(`${a.code} – ${a.name}`);
  const p = a.perm; const onBook = !['disposed', 'lost'].includes(a.status);
  const reload = () => ctx.navigate(`/assets/${a.id}`);
  const dep = a.depreciation; const cy = a.value_year;
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/assets${canRegister(m) ? '' : '/mine'}">Tài sản</a> › ${a.category_name || ''}`,
    title: a.name, sub: html`<b>${a.code}</b>, ${a.kind_label}, ${stBadge(m, a.status)} ${a.pending_move ? badge(`Chờ người nhận xác nhận (${a.pending_move.code})`, 'orange') : ''} ${a.pending_report ? badge(`Đã báo ${a.pending_report.report_kind === 'lost' ? 'mất' : 'hỏng'} – chờ xác nhận`, 'red') : ''}`,
    actions: html`${p.confirm ? html`<a class="btn success" href="#/assets/moves/${a.pending_move.id}">${icon('user-check', 'sm')} Xác nhận đã nhận</a>` : ''}
      ${p.report ? html`<button class="btn warning" data-act="report">${icon('alert', 'sm')} Báo hỏng / mất</button>` : ''}
      ${p.manage && onBook ? html`<button class="btn primary" data-act="moves">${icon('file-text', 'sm')} Nghiệp vụ ${icon('chevron-down', 'sm')}</button>` : ''}
      ${p.manage ? html`<button class="btn" data-act="edit">${icon('edit', 'sm')} Sửa</button>` : ''}
      <a class="btn" href="#/assets/labels?ids=${a.id}">${icon('printer', 'sm')} In tem</a>
      ${p.manage ? html`<button class="btn ghost" data-act="more">${icon('more')}</button>` : ''}`,
  })}
  ${a.threshold_warning ? html`<div class="card card-body mb" style="border-left:4px solid var(--warning)">${icon('alert', 'sm')} ${a.threshold_warning} — kiểm tra lại loại tài sản (có thể là công cụ, dụng cụ).</div>` : ''}
  <div class="grid side"><div class="stack">
    <div class="card card-body"><div class="row" style="align-items:flex-start;gap:16px">
      ${a.photo_file_id ? html`<a href="/api/files/${a.photo_file_id}?inline=1" target="_blank" rel="noopener"><img src="/api/files/${a.photo_file_id}?inline=1" alt="Ảnh tài sản" style="width:150px;height:150px;object-fit:cover;border-radius:var(--r-panel);border:1px solid var(--line)"></a>` : ''}
      <div class="detail-grid" style="flex:1">
        <div class="k">Mã tài sản</div><div class="bold">${a.code}</div>
        <div class="k">Loại</div><div>${a.category_name} <span class="muted small">(${a.kind_label})</span></div>
        ${a.spec ? html`<div class="k">Quy cách</div><div class="pre">${a.spec}</div>` : ''}
        ${a.serial_no ? html`<div class="k">Số seri</div><div>${a.serial_no}</div>` : ''}
        ${a.origin_country || a.manufacture_year ? html`<div class="k">Nước / năm sản xuất</div><div>${[a.origin_country, a.manufacture_year].filter(Boolean).join(', ')}</div>` : ''}
        <div class="k">Số lượng</div><div>${num(a.quantity)} ${a.unit || ''}</div>
        <div class="k">Ngày mua</div><div>${fmtDate(a.purchase_date) || '—'}</div>
        <div class="k">Đưa vào sử dụng</div><div>${fmtDate(a.in_use_date) || '—'}</div>
        <div class="k">Nguồn hình thành</div><div>${a.source_name || '—'}</div>
        ${a.voucher_no || a.supplier ? html`<div class="k">Chứng từ</div><div>${[a.voucher_no, a.voucher_date ? fmtDate(a.voucher_date) : '', a.supplier].filter(Boolean).join(', ')}</div>` : ''}
        ${a.warranty_until ? html`<div class="k">Bảo hành đến</div><div>${fmtDate(a.warranty_until)}</div>` : ''}
        <div class="k">Phòng sử dụng</div><div>${a.department_name || html`<span class="muted">Kho / chưa giao phòng</span>`}</div>
        <div class="k">Người sử dụng</div><div>${a.holder_id ? userCell(a.holder_id) : html`<span class="muted">—</span>`}${a.received_confirmed_at && a.holder_id ? html`<div class="small muted">Đã xác nhận nhận lúc ${fmtDateTime(a.received_confirmed_at)}</div>` : ''}</div>
        <div class="k">Địa điểm</div><div>${a.location_name || '—'}</div>
        <div class="k">Bảo dưỡng</div><div>${a.maint_months_effective ? `Chu kỳ ${a.maint_months_effective} tháng` : 'Không định kỳ'}${a.last_maintenance_date ? `, gần nhất ${fmtDate(a.last_maintenance_date)}` : ''}${a.next_maintenance_date ? html`, kế tiếp <b class="${a.next_maintenance_date <= todayStr() ? 'text-danger' : ''}">${fmtDate(a.next_maintenance_date)}</b>` : ''}</div>
        ${a.repair_total ? html`<div class="k">Chi phí sửa chữa</div><div>${money(a.repair_total)}</div>` : ''}
        ${a.decrease_date ? html`<div class="k">Ghi giảm</div><div class="text-danger">${fmtDate(a.decrease_date)} — ${a.decrease_reason || ''}</div>` : ''}
        ${a.last_audited_at ? html`<div class="k">Kiểm kê gần nhất</div><div>${fmtDate(a.last_audited_at)}</div>` : ''}
        ${a.note ? html`<div class="k">Ghi chú</div><div class="pre">${a.note}</div>` : ''}
      </div></div></div>
    <div class="card"><div class="card-head">${icon('bar-chart', 'sm')}<h3>Hao mòn tài sản (phương pháp đường thẳng)</h3>
      <div class="actions"><button class="btn sm" data-act="depcsv">${icon('download', 'sm')} CSV</button></div></div>
      <div class="card-body">${dep.rate ? html`<div class="small muted mb">Tỷ lệ ${rateText(dep.rate)}, Mức hao mòn năm ${money(dep.annual)}${dep.opening ? `, Số dư hao mòn lũy kế đến hết năm ${dep.opening.year}: ${money(dep.opening.accumulated)}` : ''}${dep.end_year ? `, Hết hao mòn năm ${dep.end_year}` : ''}</div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Năm</th><th class="num">Hao mòn năm</th><th class="num">Hao mòn lũy kế</th><th class="num">Giá trị còn lại</th><th></th></tr></thead><tbody>
        ${dep.rows.map((x) => html`<tr ${x.year === cy ? raw('style="font-weight:600;background:var(--brand-50)"') : ''}><td>${x.year}</td><td class="num">${money(x.amount)}</td><td class="num">${money(x.accumulated)}</td><td class="num">${money(x.remaining)}</td>
          <td>${x.closed ? badge('Đã chốt', 'green') : x.year === cy ? badge('Năm hiện tại', 'blue') : x.year > cy ? badge('Dự kiến', 'gray') : ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="muted small">${a.kind === 'tool' ? 'Công cụ, dụng cụ — không tính hao mòn tài sản cố định.' : 'Chưa tính hao mòn (thiếu tỷ lệ hao mòn, nguyên giá hoặc ngày đưa vào sử dụng).'}</div>`}</div></div>
    <div class="card"><div class="card-head">${icon('refresh', 'sm')}<h3>Biến động (${a.moves.length})</h3></div>
      <div class="card-body tight">${a.moves.length ? html`<div class="list">${a.moves.map((x) => html`<a class="list-item" href="#/assets/moves/${x.id}">${icon(MOVE_ICON[x.type] || 'file-text', 'sm')}
        <div class="grow"><div class="title">${x.code}, ${x.type_label}${x.type === 'report' ? ` (${x.report_kind === 'lost' ? 'mất' : 'hỏng'})` : ''}</div>
          <div class="small muted">${fmtDate(x.move_date)}${x.to_user_name ? `, đến ${x.to_user_name}` : ''}${x.to_dept_name && !x.to_user_name ? `, đến ${x.to_dept_name}` : ''}${x.from_holder_name && ['revoke', 'transfer'].includes(x.type) ? `, từ ${x.from_holder_name}` : ''}${x.vendor ? `, ${x.vendor}` : ''}${x.cost ? `, ${money(x.cost)}` : ''}${x.reason ? `, ${x.reason}` : ''}</div></div>
        ${mvBadge(m, x.status)}</a>`)}</div>` : html`<div class="muted small" style="padding:8px 16px">Chưa có biến động</div>`}</div></div>
    <div class="card card-body" data-comments></div>
  </div>
  <div class="stack">
    <div class="card card-body"><div class="detail-grid">
      <div class="k">Nguyên giá</div><div class="bold">${money(a.original_cost)}</div>
      ${dep.rate ? html`<div class="k">Hao mòn năm ${cy}</div><div>${money(a.amount_year)}</div>
        <div class="k">Hao mòn lũy kế</div><div>${money(a.accumulated)}</div>
        <div class="k">Giá trị còn lại</div><div class="bold">${money(a.remaining)} <span class="small muted">(31/12/${cy})</span></div>` : ''}
      ${a.kind === 'tool' && a.quantity > 1 ? html`<div class="k">Đơn giá</div><div>${money(Math.round(a.original_cost / a.quantity))}</div>` : ''}
    </div>${dep.rate && a.original_cost ? html`<div class="mt">${progressBar((a.accumulated / a.original_cost) * 100, a.remaining ? '' : 'red')}<div class="small muted">Đã hao mòn ${Math.round((a.accumulated / a.original_cost) * 100)}%</div></div>` : ''}</div>
    <div class="card card-body" style="text-align:center"><img src="/api/assets/${a.id}/qr" alt="Mã QR ${a.code}" width="170" height="170" style="width:170px;height:170px">
      <div class="bold">${a.code}</div><div class="small muted" style="word-break:break-all">${a.qr_content}</div>
      <div class="row mt" style="justify-content:center"><a class="btn sm" href="/api/assets/${a.id}/qr?format=png&size=600" download="QR-${a.code}.png">${icon('download', 'sm')} PNG</a>
        <a class="btn sm" href="/api/assets/${a.id}/qr" download="QR-${a.code}.svg">${icon('download', 'sm')} SVG</a><a class="btn sm" href="#/assets/labels?ids=${a.id}">${icon('printer', 'sm')} In tem</a></div></div>
    <div class="card card-body" data-files></div>
    ${a.audits.length ? html`<div class="card"><div class="card-head">${icon('clipboard', 'sm')}<h3>Kiểm kê</h3></div><div class="card-body">${a.audits.map((x) => html`<div class="row small" style="padding:3px 0"><a href="#/assets/audits/${x.id}">${x.code}</a><span class="muted">${fmtDate(x.audit_date)}</span><span class="ml-auto">${badge(m.auditResult[x.result] || x.result, AUDIT_COLOR[x.result])}</span></div>`)}</div></div>` : ''}
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử</h3></div><div class="card-body" style="max-height:460px;overflow:auto">${historyTimeline(a.history.map((h) => ({ ...h, text: h.move_code ? `${h.text} [${h.move_code}]` : h.text })))}</div></div>
  </div></div>`);

  mountComments($('[data-comments]', el), { entity: 'asset', entityId: a.id });
  mountAttachments($('[data-files]', el), { entity: 'asset', entityId: a.id, canUpload: p.manage, title: 'Chứng từ, ảnh, tài liệu' });
  const assetRef = [{ id: a.id, code: a.code, name: a.name }];
  on(el, 'click', '[data-act=edit]', async () => { if (await openAssetForm({ asset: a })) reload(); });
  on(el, 'click', '[data-act=report]', async () => { const r = await openMoveForm('report', assetRef); if (r && r.id) reload(); });
  on(el, 'click', '[data-act=depcsv]', () => download(`/api/assets/${a.id}/depreciation?format=csv`));
  on(el, 'click', '[data-act=moves]', (e, b) => {
    const avail = a.holder_id || a.department_id ? ['transfer', 'revoke', 'repair', 'dispose', 'report'] : ['allocate', 'transfer', 'repair', 'dispose', 'report'];
    dropdownMenu(b, avail.filter((t) => t !== 'report' || p.report).map((t) => ({
      label: m.moveType[t], icon: MOVE_ICON[t],
      onClick: async () => { const r = await openMoveForm(t, assetRef); if (r && r.id) ctx.navigate(`/assets/moves/${r.id}`); },
    })));
  });
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    onBook && a.status !== 'repairing' ? { label: 'Đổi tình trạng', icon: 'activity', onClick: async () => {
      const r = await formModal({
        title: 'Đổi tình trạng tài sản', size: 'sm', values: { status: a.status },
        fields: [{ name: 'status', label: 'Tình trạng', type: 'select', required: true, full: true, options: ['in_use', 'unused', 'broken', 'pending_disposal'].map((k) => ({ value: k, label: m.status[k] })) },
          { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }],
        onSubmit: (v) => api.post(`/assets/${a.id}/status`, v),
      });
      if (r) reload();
    } } : null,
    { label: 'Đổi ảnh tài sản', icon: 'upload', onClick: () => {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
      inp.addEventListener('change', async () => {
        try {
          const [f] = await api.upload(inp.files, { entity: 'asset', entity_id: a.id });
          await api.put(`/assets/${a.id}`, { photo_file_id: f.id }); toast('Đã cập nhật ảnh', 'success'); reload();
        } catch (err) { toastError(err); }
      });
      inp.click();
    } },
    { label: 'Xem bảng hao mòn (CSV)', icon: 'download', onClick: () => download(`/api/assets/${a.id}/depreciation?format=csv`) },
    { sep: true },
    { label: 'Xóa (ghi nhầm)', icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog(`Xóa tài sản ${a.code} – ${a.name}? Chỉ dùng khi ghi nhầm (chưa phát sinh biến động). Ghi giảm thực tế dùng nghiệp vụ Thanh lý.`, { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/assets/${a.id}`); toast('Đã xóa', 'success'); ctx.navigate('/assets'); } catch (err) { toastError(err); }
    } },
  ]));
}

/** Đường dẫn từ mã QR: /assets/code/:code → chi tiết tài sản. */
async function codePage(el, ctx) {
  try {
    const r = await api.get('/assets/lookup', { code: ctx.params.code });
    location.replace(`#/assets/${r.id}`);
  } catch (e) {
    el.innerHTML = String(html`<div class="card card-body">${empty(`${e.message}`, 'alert')}<div class="row" style="justify-content:center"><a class="btn" href="#/assets/mine">Tài sản của tôi</a></div></div>`);
  }
}

// ================================================================== Tài sản của tôi
async function minePage(el, ctx) {
  const m = await getMeta(true);
  ctx.setTitle('Tài sản của tôi');
  const d = await api.get('/assets/mine');
  const reload = () => ctx.navigate('/assets/mine');
  const assetTable = (rows, showHolder) => (rows.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Mã</th><th>Tên tài sản</th>${showHolder ? html`<th>Người sử dụng</th>` : ''}<th>Địa điểm</th><th>Nhận từ ngày</th><th>Tình trạng</th><th></th></tr></thead>
    <tbody>${rows.map((a) => html`<tr class="clickable" data-aid="${a.id}"><td class="bold nowrap">${a.code}</td><td>${a.name}<div class="small muted">${a.category_name || ''}${a.quantity > 1 ? `, ${num(a.quantity)} ${a.unit || ''}` : ''}${a.serial_no ? `, Seri ${a.serial_no}` : ''}</div></td>
      ${showHolder ? html`<td>${a.holder_id ? userCell(a.holder_id) : html`<span class="small">${a.department_name || ''}</span>`}</td>` : ''}
      <td class="small">${a.location_name || ''}</td><td class="small">${fmtDate(a.received_confirmed_at || a.in_use_date)}</td>
      <td>${stBadge(m, a.status)} ${a.pending_move_id ? badge('Chờ xác nhận', 'orange') : ''}</td>
      <td class="nowrap">${['in_use', 'unused', 'broken'].includes(a.status) ? html`<button class="btn xs" data-report="${a.id}">${icon('alert', 'sm')} Báo hỏng/mất</button>` : ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card-body">${empty('Không có tài sản', 'archive')}</div>`);
  el.innerHTML = String(html`${pageHead({ title: 'Tài sản của tôi', sub: 'Tài sản công bạn đang được giao sử dụng; xác nhận nhận bàn giao, báo hỏng/mất' })}
  ${shell(m, 'mine')}
  ${d.pending.length ? html`<div class="card mb" style="border-left:4px solid var(--warning)"><div class="card-head">${icon('user-check', 'sm')}<h3>Chờ bạn xác nhận đã nhận bàn giao (${d.pending.length})</h3></div><div class="card-body">
    ${d.pending.map((x) => html`<div class="mb"><div class="row wrap"><b>${x.code}</b>, ${x.type_label}, ${fmtDate(x.move_date)}, người giao: ${x.giver_name || x.created_by_name}
      <span class="ml-auto row"><a class="btn sm" href="#/assets/moves/${x.id}/print">${icon('printer', 'sm')} Biên bản</a><button class="btn sm success" data-confirm="${x.id}">${icon('check', 'sm')} Xác nhận đã nhận</button><button class="btn sm" data-reject="${x.id}">Từ chối</button></span></div>
      <div class="small muted">${x.items.map((i) => `${i.code} – ${i.name}`).join('; ')}${x.reason ? `, ${x.reason}` : ''}</div></div>`)}</div></div>` : ''}
  <div class="grid c4 mb">
    <div class="card stat tone-cyan"><div class="ic">${icon('archive')}</div><div><div class="val">${d.items.length}</div><div class="lbl">Tài sản tôi đang giữ</div></div></div>
    <div class="card stat"><div class="ic">${icon('bar-chart')}</div><div><div class="val">${money(d.items.reduce((t, a) => t + (a.original_cost || 0), 0))}</div><div class="lbl">Tổng nguyên giá</div></div></div>
    <div class="card stat tone-red"><div class="ic">${icon('alert')}</div><div><div class="val">${d.reports.filter((x) => x.status === 'pending').length}</div><div class="lbl">Báo hỏng/mất chờ xác nhận</div></div></div>
    ${d.managed_dept_ids.length ? html`<a class="card stat tone-violet" href="#/assets?department_id=${d.managed_dept_ids.length === 1 ? d.managed_dept_ids[0] : ''}"><div class="ic">${icon('layers')}</div><div><div class="val">${d.dept.length}</div><div class="lbl">Tài sản phòng tôi quản lý</div></div></a>` : html`<div></div>`}
  </div>
  <div class="card mb"><div class="card-head">${icon('archive', 'sm')}<h3>Tài sản tôi đang giữ</h3></div>${assetTable(d.items, false)}</div>
  ${d.reports.length ? html`<div class="card mb"><div class="card-head">${icon('alert', 'sm')}<h3>Báo hỏng, mất của tôi</h3></div><div class="card-body tight"><div class="list">
    ${d.reports.map((x) => html`<a class="list-item" href="#/assets/moves/${x.id}"><div class="grow"><div class="title">${x.code}, ${x.report_kind === 'lost' ? 'Báo mất' : 'Báo hỏng'}: ${x.asset_codes || ''}</div>
      <div class="small muted">${fmtDate(x.move_date)}, ${x.reason || ''}${x.decided_note ? `, Phản hồi: ${x.decided_note}` : ''}</div></div>${mvBadge(m, x.status)}</a>`)}</div></div></div>` : ''}
  ${d.managed_dept_ids.length ? html`<div class="card"><div class="card-head">${icon('layers', 'sm')}<h3>Tài sản phòng tôi quản lý (${d.dept.length})</h3>
    <div class="actions"><a class="btn sm" href="#/assets">Xem sổ tài sản</a></div></div>${assetTable(d.dept, true)}</div>` : ''}`);
  const all = [...d.items, ...d.dept];
  on(el, 'click', '[data-aid]', (e, t) => { if (!e.target.closest('button')) ctx.navigate(`/assets/${t.dataset.aid}`); });
  on(el, 'click', '[data-report]', async (e, b) => {
    const a = all.find((x) => x.id === Number(b.dataset.report));
    const r = await openMoveForm('report', [{ id: a.id, code: a.code, name: a.name }]);
    if (r && r.id) reload();
  });
  on(el, 'click', '[data-confirm]', async (e, b) => {
    const r = await formModal({ title: 'Xác nhận đã nhận bàn giao tài sản', size: 'sm', submitText: 'Xác nhận', fields: [{ name: 'note', label: 'Ghi chú (tình trạng khi nhận…)', type: 'textarea', rows: 2 }], onSubmit: (v) => api.post(`/assets/moves/${b.dataset.confirm}/confirm`, v) });
    if (r) { toast('Đã xác nhận nhận bàn giao', 'success'); reload(); }
  });
  on(el, 'click', '[data-reject]', async (e, b) => {
    const note = await promptDialog({ title: 'Từ chối nhận bàn giao', label: 'Lý do từ chối', multiline: true, required: true, okText: 'Từ chối' });
    if (!note) return;
    try { await api.post(`/assets/moves/${b.dataset.reject}/reject`, { note }); toast('Đã từ chối', 'success'); reload(); } catch (err) { toastError(err); }
  });
}

// ================================================================== Biến động
async function movesPage(el, ctx) {
  const m = await getMeta(true);
  ctx.setTitle('Biến động tài sản');
  const q = ctx.query;
  const filter = { type: q.type, status: q.status, q: q.q, from: q.from, to: q.to };
  const rows = await api.get('/assets/moves', filter);
  el.innerHTML = String(html`${pageHead({
    title: 'Biến động tài sản', sub: 'Biên bản cấp phát, bàn giao, thu hồi, điều chuyển, sửa chữa, thanh lý, báo hỏng/mất',
    actions: html`${m.perm.manage ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Lập biên bản ${icon('chevron-down', 'sm')}</button>` : html`<button class="btn warning" data-act="report">${icon('alert', 'sm')} Báo hỏng / mất</button>`}
      <button class="btn" data-act="csv">${icon('download', 'sm')} CSV</button>`,
  })}
  ${shell(m, 'moves')}
  <div class="filters">
    <input type="search" placeholder="Tìm số biên bản, mã/tên tài sản, quyết định…" value="${q.q || ''}" data-f="q">
    <select data-f="type"><option value="">Mọi nghiệp vụ</option>${Object.entries(m.moveType).map(([k, l]) => html`<option value="${k}" ${q.type === k ? raw('selected') : ''}>${l}</option>`)}</select>
    <select data-f="status"><option value="">Mọi trạng thái</option><option value="open" ${q.status === 'open' ? raw('selected') : ''}>Đang chờ / đang thực hiện</option>${Object.entries(m.moveStatus).map(([k, l]) => html`<option value="${k}" ${q.status === k ? raw('selected') : ''}>${l}</option>`)}</select>
    <label>Từ <input type="date" value="${q.from || ''}" data-f="from"></label><label>Đến <input type="date" value="${q.to || ''}" data-f="to"></label>
    <span class="ml-auto small muted">${rows.length} biên bản</span>
  </div>
  ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Số biên bản</th><th>Nghiệp vụ</th><th>Ngày</th><th>Tài sản</th><th>Từ → Đến</th><th>Người lập</th><th>Trạng thái</th></tr></thead><tbody>
    ${rows.map((x) => html`<tr class="clickable" data-mid="${x.id}"><td class="bold nowrap">${x.code}</td><td class="nowrap">${icon(MOVE_ICON[x.type], 'sm')} ${x.type_label}${x.type === 'report' ? ` (${x.report_kind === 'lost' ? 'mất' : 'hỏng'})` : ''}</td>
      <td class="nowrap">${fmtDate(x.move_date)}</td><td><div class="ellipsis" style="max-width:320px" title="${x.asset_names || ''}">${x.asset_codes || ''}</div><div class="small muted">${x.item_count} tài sản</div></td>
      <td class="small">${x.from_user_name || ''}${x.to_user_name || x.to_dept_name || x.to_location_name ? ` → ${[x.to_user_name, x.to_dept_name, x.to_location_name].filter(Boolean).join(', ')}` : ''}${x.vendor ? x.vendor : ''}${x.decision_no ? `QĐ ${x.decision_no}` : ''}</td>
      <td class="small">${x.created_by_name || ''}</td><td>${mvBadge(m, x.status)}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Chưa có biên bản nào', 'refresh')}</div>`}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-mid]', (e, t) => ctx.navigate(`/assets/moves/${t.dataset.mid}`));
  on(el, 'click', '[data-act=csv]', () => download(`/api/assets/moves${qs({ ...filter, format: 'csv' })}`));
  on(el, 'click', '[data-act=new]', (e, b) => moveMenu(b, m, [], ctx));
  on(el, 'click', '[data-act=report]', async () => { const r = await openMoveForm('report', []); if (r && r.id) ctx.navigate(`/assets/moves/${r.id}`); });
}

async function moveDetailPage(el, ctx) {
  const [m, x] = await Promise.all([getMeta(), api.get(`/assets/moves/${ctx.params.mid}`)]);
  ctx.setTitle(`${x.code} – ${x.type_label}`);
  const p = x.perm;
  const reload = () => ctx.navigate(`/assets/moves/${x.id}`);
  const isTransfer = ['allocate', 'transfer'].includes(x.type);
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/assets/moves">Biến động tài sản</a>`,
    title: `${x.code}, ${x.type_label}${x.type === 'report' ? ` (${x.report_kind === 'lost' ? 'mất' : 'hỏng'})` : ''}`,
    sub: html`${mvBadge(m, x.status)}, Lập bởi ${x.created_by_name || ''}, ${relTime(x.created_at)}`,
    actions: html`${p.confirm ? html`<button class="btn success" data-act="confirm">${icon('check', 'sm')} ${x.type === 'report' ? 'Xác nhận' : 'Xác nhận đã nhận'}</button>` : ''}
      ${p.reject ? html`<button class="btn" data-act="reject">${icon('x', 'sm')} ${x.type === 'report' ? 'Không xác nhận' : 'Từ chối nhận'}</button>` : ''}
      ${p.complete ? html`<button class="btn success" data-act="complete">${icon('check-square', 'sm')} Hoàn thành sửa chữa</button>` : ''}
      <a class="btn" href="#/assets/moves/${x.id}/print">${icon('printer', 'sm')} In biên bản</a>
      ${p.edit || p.cancel ? html`<button class="btn ghost" data-act="more">${icon('more')}</button>` : ''}`,
  })}
  ${x.status === 'pending' && isTransfer ? html`<div class="card card-body mb" style="border-left:4px solid var(--warning)">Biên bản chờ <b>${x.to_user_name}</b> xác nhận đã nhận tài sản trên hệ thống${p.manage ? ' (Phòng HCTH có thể xác nhận thay khi người nhận đã ký biên bản giấy)' : ''}.</div>` : ''}
  ${x.status === 'pending' && x.type === 'report' ? html`<div class="card card-body mb" style="border-left:4px solid var(--danger)">Báo cáo chờ Phòng HCTH kiểm tra, xác nhận.${p.confirm ? ' Xác nhận "Hỏng" → tài sản chuyển tình trạng Hỏng (lập phiếu sửa chữa từ trang tài sản); xác nhận "Mất" → ghi giảm tài sản.' : ''}</div>` : ''}
  <div class="grid side"><div class="stack">
    <div class="card"><div class="card-head">${icon('archive', 'sm')}<h3>Tài sản (${x.items.length})</h3></div>
      <div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Mã</th><th>Tên tài sản</th><th>Trước</th><th>Sau</th><th class="num">Nguyên giá</th><th class="num">Giá trị còn lại</th><th>Hiện tại</th></tr></thead><tbody>
      ${x.items.map((i) => html`<tr class="clickable" data-aid="${i.asset_id}"><td class="bold nowrap">${i.code}</td><td>${i.name}<div class="small muted">${[i.spec, i.serial_no ? `Seri ${i.serial_no}` : ''].filter(Boolean).join(', ')}</div></td>
        <td class="small">${i.from_holder_name || i.from_dept_name || 'Kho'}${i.from_location_name ? html`<div class="muted">${i.from_location_name}</div>` : ''}<div>${i.before_label}</div></td><td class="small">${i.after_label}</td>
        <td class="num nowrap">${money(i.book_cost)}</td><td class="num nowrap">${money(i.book_remaining)}</td><td>${stBadge(m, i.current_status)}</td></tr>`)}</tbody></table></div></div>
    <div class="card card-body" data-comments></div>
  </div>
  <div class="stack">
    <div class="card card-body"><div class="detail-grid">
      <div class="k">Số biên bản</div><div class="bold">${x.code}</div>
      <div class="k">Ngày</div><div>${fmtDate(x.move_date)}</div>
      ${x.from_user_name ? html`<div class="k">${x.type === 'report' ? 'Người báo / sử dụng' : 'Từ người'}</div><div>${userCell(x.from_user_id)}</div>` : ''}
      ${x.to_user_id ? html`<div class="k">Người nhận</div><div>${userCell(x.to_user_id)}</div>` : ''}
      ${x.to_dept_name ? html`<div class="k">Phòng nhận</div><div>${x.to_dept_name}</div>` : ''}
      ${x.to_location_name ? html`<div class="k">${x.type === 'revoke' ? 'Thu hồi về' : 'Địa điểm'}</div><div>${x.to_location_name}</div>` : ''}
      ${x.giver_id ? html`<div class="k">Bên giao</div><div>${userCell(x.giver_id)}</div>` : ''}
      ${x.receiver_id && x.receiver_id !== x.to_user_id ? html`<div class="k">Bên nhận</div><div>${userCell(x.receiver_id)}</div>` : ''}
      ${x.type === 'repair' ? html`<div class="k">Loại</div><div>${x.repair_kind === 'maintenance' ? 'Bảo dưỡng' : 'Sửa chữa'}</div><div class="k">Đơn vị thực hiện</div><div>${x.vendor || '—'}</div>
        <div class="k">Chi phí</div><div>${x.cost !== null ? money(x.cost) : '—'}${x.status !== 'done' ? ' (dự kiến)' : ''}</div>
        ${x.finish_date ? html`<div class="k">Hoàn thành</div><div>${fmtDate(x.finish_date)} — ${x.outcome_label}</div>` : ''}${x.result ? html`<div class="k">Kết quả</div><div class="pre">${x.result}</div>` : ''}
        ${x.task_id ? html`<div class="k">Công việc</div><div><a href="#/tasks/${x.task_id}">Công việc #${x.task_id}</a></div>` : ''}` : ''}
      ${x.type === 'dispose' ? html`<div class="k">Quyết định</div><div>${x.decision_no}${x.decision_date ? ` ngày ${fmtDate(x.decision_date)}` : ''}</div><div class="k">Hình thức</div><div>${x.method || '—'}</div>
        <div class="k">Giá trị thu hồi</div><div>${x.recovery_value !== null ? money(x.recovery_value) : '—'}</div>${x.cost !== null ? html`<div class="k">Chi phí thanh lý</div><div>${money(x.cost)}</div>` : ''}` : ''}
      ${x.reason ? html`<div class="k">${x.type === 'report' ? 'Mô tả' : 'Nội dung, lý do'}</div><div class="pre">${x.reason}</div>` : ''}
      ${x.note ? html`<div class="k">Ghi chú</div><div class="pre">${x.note}</div>` : ''}
      ${x.confirmed_at ? html`<div class="k">${x.status === 'rejected' ? 'Từ chối' : 'Xác nhận'}</div><div>${x.confirmed_by_name}, ${fmtDateTime(x.confirmed_at)}${x.decided_note ? html`<div class="small">${x.decided_note}</div>` : ''}</div>` : ''}
      ${!x.confirmed_at && x.decided_note ? html`<div class="k">Ghi chú xử lý</div><div>${x.decided_note}</div>` : ''}
    </div></div>
    <div class="card card-body" data-files></div>
  </div></div>`);
  mountComments($('[data-comments]', el), { entity: 'asset_move', entityId: x.id });
  mountAttachments($('[data-files]', el), { entity: 'asset_move', entityId: x.id, canUpload: p.attach, title: 'Biên bản đã ký, quyết định, ảnh' });
  on(el, 'click', '[data-aid]', (e, t) => ctx.navigate(`/assets/${t.dataset.aid}`));
  on(el, 'click', '[data-act=confirm]', async () => {
    const onBehalf = isTransfer && x.to_user_id !== store.me.id;
    const r = await formModal({
      title: x.type === 'report' ? `Xác nhận báo ${x.report_kind === 'lost' ? 'mất' : 'hỏng'} tài sản` : (onBehalf ? `Xác nhận thay ${x.to_user_name}` : 'Xác nhận đã nhận bàn giao'),
      size: 'sm', submitText: 'Xác nhận',
      intro: x.type === 'report' && x.report_kind === 'lost' ? html`<div class="small text-danger">Tài sản sẽ được ghi giảm do mất.</div>` : onBehalf ? html`<div class="small muted">Chỉ xác nhận thay khi người nhận đã ký biên bản giấy.</div>` : '',
      fields: [{ name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2, value: onBehalf ? 'Đã ký biên bản giấy' : '' }],
      onSubmit: (v) => api.post(`/assets/moves/${x.id}/confirm`, v),
    });
    if (r) { toast('Đã xác nhận', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=reject]', async () => {
    const note = await promptDialog({ title: x.type === 'report' ? 'Không xác nhận báo cáo' : 'Từ chối nhận bàn giao', label: 'Lý do', multiline: true, required: true, okText: 'Gửi' });
    if (!note) return;
    try { await api.post(`/assets/moves/${x.id}/reject`, { note }); toast('Đã cập nhật', 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=complete]', async () => {
    const r = await formModal({
      title: 'Hoàn thành sửa chữa, bảo dưỡng', size: 'sm', values: { finish_date: todayStr(), cost: x.cost, outcome: x.repair_kind === 'maintenance' ? 'maintained' : 'fixed' },
      fields: [
        { name: 'outcome', label: 'Kết quả', type: 'radio', required: true, full: true, options: [{ value: 'fixed', label: 'Đã sửa xong' }, { value: 'maintained', label: 'Đã bảo dưỡng' }, { value: 'unfixable', label: 'Không sửa được' }] },
        { name: 'propose_disposal', label: 'Không sửa được', type: 'checkbox', checkLabel: 'Chuyển tình trạng "Chờ thanh lý"' },
        { name: 'finish_date', label: 'Ngày hoàn thành', type: 'date', required: true }, { name: 'cost', label: 'Chi phí thực tế (đồng)', type: 'number', min: 0 },
        { name: 'result', label: 'Nội dung đã thực hiện', type: 'textarea', rows: 3 },
      ],
      onChange: (v, form) => form.show('propose_disposal', v.outcome === 'unfixable'),
      onSubmit: (v) => api.post(`/assets/moves/${x.id}/complete`, v),
    });
    if (r) { toast('Đã hoàn thành', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    p.edit ? { label: 'Sửa thông tin biên bản', icon: 'edit', onClick: async () => {
      const fields = [
        { name: 'move_date', label: 'Ngày', type: 'date' }, { name: 'giver_id', label: 'Bên giao', type: 'user' }, { name: 'receiver_id', label: 'Bên nhận', type: 'user' },
        { name: 'reason', label: 'Nội dung, lý do', type: 'textarea', rows: 2 }, { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
        ...(x.type === 'repair' ? [{ name: 'vendor', label: 'Đơn vị thực hiện' }, { name: 'cost', label: 'Chi phí (đồng)', type: 'number', min: 0 }, { name: 'result', label: 'Kết quả', type: 'textarea', rows: 2 }] : []),
        ...(x.type === 'dispose' ? [{ name: 'decision_no', label: 'Số quyết định', required: true }, { name: 'decision_date', label: 'Ngày quyết định', type: 'date' }, { name: 'method', label: 'Hình thức' }, { name: 'recovery_value', label: 'Giá trị thu hồi (đồng)', type: 'number', min: 0 }, { name: 'cost', label: 'Chi phí thanh lý (đồng)', type: 'number', min: 0 }] : []),
      ];
      const r = await formModal({ title: `Sửa biên bản ${x.code}`, fields, values: x, onSubmit: (v) => { for (const k of Object.keys(v)) if (v[k] === '') v[k] = null; return api.put(`/assets/moves/${x.id}`, v); } });
      if (r) reload();
    } } : null,
    p.cancel ? { label: x.type === 'report' && x.created_by === store.me.id ? 'Rút báo cáo' : 'Hủy biên bản (hoàn nguyên)', icon: 'x', danger: true, onClick: async () => {
      const note = await promptDialog({ title: 'Hủy biên bản', label: 'Lý do hủy', multiline: true, okText: 'Hủy biên bản' });
      if (note === null) return;
      try { await api.post(`/assets/moves/${x.id}/cancel`, { note }); toast('Đã hủy', 'success'); reload(); } catch (err) { toastError(err); }
    } } : null,
  ]));
}

// ------------------------------------------------------------------ Mẫu in (.print-sheet)
function orgHeader(org) {
  return html`<div style="display:grid;grid-template-columns:44% 56%;text-align:center;line-height:1.35;font-size:12.5pt">
    <div>${String(org.parent || '').toUpperCase()}<br><b>${String(org.name || '').toUpperCase()}</b><div style="width:40%;margin:3px auto 0;border-top:1px solid #000"></div></div>
    <div><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><b>Độc lập - Tự do - Hạnh phúc</b><div style="width:50%;margin:3px auto 0;border-top:1px solid #000"></div></div></div>`;
}
const placeLine = (org, d) => html`<div style="text-align:right;font-style:italic;margin:6px 0 14px">${org.place ? `${org.place}, ` : ''}${longDate(d)}</div>`;
function signRow(cols) {
  return html`<div class="sign-row" style="grid-template-columns:repeat(${cols.length},1fr);page-break-inside:avoid">${cols.map((c) => html`<div><b>${c.title}</b><br><i>(Ký, ghi rõ họ tên)</i><div style="height:80px"></div><b>${c.name || ''}</b></div>`)}</div>`;
}
const personLine = (label, name, info, extra) => html`<div style="margin:2px 0 2px 18px">- ${label}: <b>${name || '……………………………'}</b>${info ? ` — ${[info.title || info.position_name, info.department_name].filter(Boolean).join(', ')}` : ''}${extra || ''}</div>`;

const PRINT_TITLE = {
  allocate: 'BIÊN BẢN BÀN GIAO TÀI SẢN', transfer: 'BIÊN BẢN BÀN GIAO TÀI SẢN (ĐIỀU CHUYỂN)', revoke: 'BIÊN BẢN THU HỒI TÀI SẢN',
  repair: 'BIÊN BẢN GIAO NHẬN TÀI SẢN SỬA CHỮA, BẢO DƯỠNG', dispose: 'BIÊN BẢN THANH LÝ TÀI SẢN', report: 'BIÊN BẢN GHI NHẬN TÀI SẢN',
};
async function printMovePage(el, ctx) {
  const x = await api.get(`/assets/moves/${ctx.params.mid}`);
  ctx.setTitle(`In ${x.code}`);
  const org = x.org;
  const title = x.type === 'report' ? `BIÊN BẢN GHI NHẬN TÀI SẢN ${x.report_kind === 'lost' ? 'BỊ MẤT' : 'HƯ HỎNG'}` : PRINT_TITLE[x.type];
  const totalCost = x.items.reduce((t, i) => t + (i.book_cost || 0), 0);
  const showRemain = ['dispose', 'revoke', 'report'].includes(x.type);
  let parties;
  let signs;
  const fromName = x.from_user_name || (x.items[0] && x.items[0].from_holder_name) || '';
  switch (x.type) {
    case 'allocate': case 'transfer':
      parties = html`<div><b>Bên giao:</b></div>${personLine('Ông/Bà', x.giver_name, x.giver_info)}
        <div><b>Bên nhận:</b></div>${personLine('Ông/Bà', x.receiver_name || x.to_user_name, x.receiver_info)}${x.to_dept_name ? html`<div style="margin-left:18px">- Phòng/bộ phận sử dụng: ${x.to_dept_name}${x.to_location_name ? `; địa điểm đặt: ${x.to_location_name}` : ''}</div>` : ''}`;
      signs = [{ title: 'BÊN GIAO', name: x.giver_name }, { title: 'BÊN NHẬN', name: x.receiver_name || x.to_user_name }];
      break;
    case 'revoke':
      parties = html`<div><b>Bên giao (người đang sử dụng):</b></div>${personLine('Ông/Bà', x.giver_name || fromName, x.giver_info || x.from_user_info)}
        <div><b>Bên nhận (Phòng Hành chính - Tổng hợp):</b></div>${personLine('Ông/Bà', x.receiver_name, x.receiver_info)}${x.to_location_name ? html`<div style="margin-left:18px">- Nơi nhận tài sản: ${x.to_location_name}</div>` : ''}`;
      signs = [{ title: 'BÊN GIAO', name: x.giver_name || fromName }, { title: 'BÊN NHẬN', name: x.receiver_name }];
      break;
    case 'repair':
      parties = html`<div><b>Bên giao (đơn vị sử dụng tài sản):</b></div>${personLine('Ông/Bà', x.giver_name, x.giver_info)}
        <div><b>Bên nhận sửa chữa, bảo dưỡng:</b> ${x.vendor || '……………………………………………'}</div>`;
      signs = [{ title: 'BÊN GIAO', name: x.giver_name }, { title: 'ĐẠI DIỆN ĐƠN VỊ SỬA CHỮA', name: '' }];
      break;
    case 'dispose':
      parties = html`<div>Căn cứ Quyết định số <b>${x.decision_no}</b>${x.decision_date ? ` ngày ${fmtDate(x.decision_date)}` : ''} về việc thanh lý tài sản; hình thức thanh lý: <b>${x.method || '……………'}</b>.</div>
        <div>Thành phần: ${personLine('Đại diện Phòng Hành chính - Tổng hợp', x.created_by_name, x.creator_info)}${personLine('Đại diện Phòng Kế hoạch - Tài chính', '', null)}</div>`;
      signs = [{ title: 'NGƯỜI LẬP', name: x.created_by_name }, { title: 'PHÒNG KẾ HOẠCH - TÀI CHÍNH', name: '' }, { title: 'THỦ TRƯỞNG ĐƠN VỊ', name: '' }];
      break;
    default:
      parties = html`<div><b>Người báo:</b></div>${personLine('Ông/Bà', x.created_by_name, x.creator_info)}
        <div><b>Đại diện Phòng Hành chính - Tổng hợp:</b></div>${personLine('Ông/Bà', x.confirmed_by_name, null)}`;
      signs = [{ title: 'NGƯỜI BÁO', name: x.created_by_name }, { title: 'PHÒNG HÀNH CHÍNH - TỔNG HỢP', name: x.confirmed_by_name }];
  }
  const intro = { allocate: 'Thống nhất bàn giao tài sản sau để quản lý, sử dụng:', transfer: 'Thống nhất bàn giao (điều chuyển) tài sản sau:', revoke: 'Thống nhất thu hồi tài sản sau:', repair: 'Thống nhất giao nhận tài sản sau để sửa chữa, bảo dưỡng:', dispose: 'Tiến hành thanh lý tài sản sau:', report: `Ghi nhận tài sản sau bị ${x.report_kind === 'lost' ? 'mất' : 'hư hỏng'}:` }[x.type];
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/assets/moves">Biến động tài sản</a> › <a href="#/assets/moves/${x.id}">${x.code}</a>`, title: `In ${x.type_label.toLowerCase()} ${x.code}`,
    sub: 'Xem trước bản in khổ A4 — in, ký, quét và đính kèm lại vào biên bản',
    actions: html`<a class="btn" href="#/assets/moves/${x.id}">${icon('arrow-left', 'sm')} Quay lại</a><button class="btn primary" data-act="print">${icon('printer', 'sm')} In</button>`,
  })}</div>
  <div class="print-sheet">${orgHeader(org)}
    ${placeLine(org, x.move_date)}
    <h3 style="margin:4px 0 2px">${title}</h3><div style="text-align:center;margin-bottom:12px">Số: ${x.code}</div>
    <p>Hôm nay, ${longDate(x.move_date)}, tại ${org.name || 'cơ quan'}, chúng tôi gồm:</p>
    ${parties}
    <p style="margin-top:8px">${intro}</p>
    <table><thead><tr><th>STT</th><th>Mã tài sản</th><th>Tên tài sản, quy cách</th><th>ĐVT</th><th>SL</th><th>Nguyên giá (đồng)</th>${showRemain ? html`<th>Giá trị còn lại (đồng)</th>` : ''}<th>Tình trạng</th></tr></thead><tbody>
      ${x.items.map((i, k) => html`<tr><td class="center">${k + 1}</td><td>${i.code}</td><td>${i.name}${i.spec ? html`<br><i>${i.spec}</i>` : ''}${i.serial_no ? html`<br>Số seri: ${i.serial_no}` : ''}</td>
        <td class="center">${i.unit || ''}</td><td class="center">${i.quantity || 1}</td><td class="right">${num(i.book_cost)}</td>${showRemain ? html`<td class="right">${num(i.book_remaining)}</td>` : ''}<td>${['allocate', 'transfer'].includes(x.type) && ['in_use', 'unused'].includes(i.before_status) ? 'Hoạt động bình thường' : i.before_label}</td></tr>`)}
      <tr><td colspan="5" class="center"><b>Cộng</b></td><td class="right"><b>${num(totalCost)}</b></td>${showRemain ? html`<td class="right"><b>${num(x.items.reduce((t, i) => t + (i.book_remaining || 0), 0))}</b></td>` : ''}<td></td></tr></tbody></table>
    ${x.reason ? html`<p style="margin-top:8px"><b>${x.type === 'report' ? 'Mô tả' : x.type === 'repair' ? 'Tình trạng, nội dung yêu cầu' : 'Nội dung, lý do'}:</b> ${x.reason}</p>` : ''}
    ${x.type === 'repair' ? html`<p>Chi phí ${x.status === 'done' ? 'thực tế' : 'dự kiến'}: <b>${x.cost !== null ? money(x.cost) : '……………'}</b>${x.status === 'done' ? html`. Kết quả: ${x.outcome_label}${x.result ? ` — ${x.result}` : ''} (hoàn thành ngày ${fmtDate(x.finish_date)}).` : ''}</p>` : ''}
    ${x.type === 'dispose' ? html`<p>Giá trị thu hồi: <b>${x.recovery_value !== null ? money(x.recovery_value) : '……………'}</b>${x.cost !== null ? html`; chi phí thanh lý: <b>${money(x.cost)}</b>` : ''}. Tài sản được ghi giảm trên sổ tài sản kể từ ngày ${fmtDate(x.move_date)}.</p>` : ''}
    ${x.note ? html`<p>Ghi chú: ${x.note}</p>` : ''}
    ${x.confirmed_at && x.status === 'done' ? html`<p><i>${x.type === 'report' ? 'Phòng HCTH xác nhận' : 'Người nhận đã xác nhận nhận bàn giao'} trên Hệ thống Quản trị – Điều hành lúc ${fmtDateTime(x.confirmed_at)}${x.decided_note ? ` (${x.decided_note})` : ''}.</i></p>` : ''}
    <p>${x.type === 'dispose' ? 'Biên bản được lập thành 03 bản: Phòng Hành chính - Tổng hợp, Phòng Kế hoạch - Tài chính mỗi phòng giữ 01 bản, 01 bản lưu hồ sơ tài sản.' : 'Biên bản được lập thành 02 bản, mỗi bên giữ 01 bản có giá trị như nhau.'}</p>
    ${signRow(signs)}
  </div>`);
  on(el, 'click', '[data-act=print]', () => window.print());
}

// ================================================================== Kiểm kê
async function auditsPage(el, ctx) {
  const m = await getMeta(true);
  ctx.setTitle('Kiểm kê tài sản');
  const rows = await api.get('/assets/audits');
  el.innerHTML = String(html`${pageHead({
    title: 'Kiểm kê tài sản', sub: 'Phòng HCTH phối hợp Phòng KH-TC kiểm kê: danh sách cần kiểm, quét mã QR, chênh lệch sổ sách – thực tế, biên bản',
    actions: m.perm.manage ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Tạo đợt kiểm kê</button>` : '',
  })}
  ${shell(m, 'audits')}
  ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Mã</th><th>Đợt kiểm kê</th><th>Ngày</th><th>Tổ trưởng</th><th>Tiến độ</th><th class="num">Không có</th><th class="num">Hỏng</th><th class="num">Thừa</th><th>Trạng thái</th></tr></thead><tbody>
    ${rows.map((x) => html`<tr class="clickable" data-auid="${x.id}"><td class="bold">${x.code}</td><td>${x.name}</td><td>${fmtDate(x.audit_date)}</td><td>${userCell(x.leader_id)}</td>
      <td style="min-width:140px">${progressBar(x.item_count ? (Math.min(x.checked_count, x.item_count) / x.item_count) * 100 : 0, x.status === 'closed' ? 'green' : '')}<div class="small muted">${x.checked_count}/${x.item_count} đã kiểm</div></td>
      <td class="num ${x.missing_count ? 'text-danger bold' : ''}">${x.missing_count}</td><td class="num">${x.broken_count}</td><td class="num">${x.surplus_count}</td>
      <td>${x.status === 'closed' ? badge('Đã chốt', 'green') : badge('Đang kiểm kê', 'blue')}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Chưa có đợt kiểm kê', 'clipboard')}</div>`}`);
  on(el, 'click', '[data-auid]', (e, t) => ctx.navigate(`/assets/audits/${t.dataset.auid}`));
  on(el, 'click', '[data-act=new]', async () => {
    const y = new Date().getFullYear();
    const r = await formModal({
      title: 'Tạo đợt kiểm kê', size: 'lg', values: { name: `Kiểm kê tài sản năm ${y}`, audit_date: todayStr(), leader_id: store.me.id, kind: '' },
      intro: html`<div class="small muted">Hệ thống lập danh sách cần kiểm từ sổ tài sản (tài sản còn trên sổ trong phạm vi chọn) và ghi lại số sổ sách tại thời điểm tạo. Để trống phạm vi = toàn bộ.</div>`,
      fields: [
        { name: 'name', label: 'Tên đợt kiểm kê', required: true, full: true }, { name: 'audit_date', label: 'Thời điểm kiểm kê', type: 'date', required: true },
        { name: 'kind', label: 'Phân loại', type: 'select', options: [{ value: '', label: 'Tài sản cố định và công cụ, dụng cụ' }, ...Object.entries(m.kind).map(([k, l]) => ({ value: k, label: l }))] },
        { name: 'leader_id', label: 'Tổ trưởng tổ kiểm kê', type: 'user', required: true },
        { name: 'team_ids', label: 'Thành viên tổ kiểm kê (gồm đại diện Phòng KH-TC)', type: 'users' },
        { name: 'dept_ids', label: 'Phạm vi: phòng sử dụng', type: 'checks', options: store.depts.map((x) => ({ value: x.id, label: x.name })) },
        { name: 'category_ids', label: 'Phạm vi: loại tài sản', type: 'checks', options: m.categories.map((c) => ({ value: c.id, label: c.name })) },
        { name: 'location_ids', label: 'Phạm vi: địa điểm', type: 'checks', options: m.locations.map((l) => ({ value: l.id, label: l.name })) },
        { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      ],
      onSubmit: (v) => api.post('/assets/audits', { ...v, dept_ids: (v.dept_ids || []).map(Number), category_ids: (v.category_ids || []).map(Number), location_ids: (v.location_ids || []).map(Number), kind: v.kind || '' }),
    });
    if (r && r.id) { toast(`Đã tạo ${r.code}: ${r.count} tài sản cần kiểm`, 'success'); ctx.navigate(`/assets/audits/${r.id}`); }
  });
}

async function auditDetailPage(el, ctx) {
  const m = await getMeta();
  let au = await api.get(`/assets/audits/${ctx.params.aid}`);
  ctx.setTitle(`${au.code} – ${au.name}`);
  let filterRes = ctx.query.result || '';
  const reload = () => ctx.navigate(`/assets/audits/${au.id}`);
  const statCard = (label, v, tone, ic, key) => html`<a class="card stat ${tone ? `tone-${tone}` : ''}" href="#" data-filter="${key}"><div class="ic">${icon(ic)}</div><div><div class="val">${v}</div><div class="lbl">${label}</div></div></a>`;
  const stats = () => {
    const s = au.stats;
    return html`<div class="grid c4 mb">
      ${statCard(`Sổ sách: ${s.total} tài sản (SL ${num(s.book_qty)})`, `${s.checked - s.surplus}/${s.total}`, '', 'clipboard', '')}
      ${statCard(`Có ${s.found}, Hỏng ${s.broken}`, num(s.actual_qty), 'green', 'check', 'found')}
      ${statCard(`Không có ${s.missing}, thiếu ${num(s.missing_qty)} đơn vị, ${money(s.missing_cost)}`, s.missing, 'red', 'alert', 'missing')}
      ${statCard(`Thừa: ${num(s.surplus_qty)} đơn vị`, s.surplus, 'violet', 'plus', 'surplus')}</div>`;
  };
  const resultBtns = (it) => html`<div class="btn-group">${(it.in_scope ? ['found', 'missing', 'broken'] : ['surplus']).map((r) => html`<button class="btn xs ${it.result === r ? 'active' : ''}" data-mark="${r}" data-iid="${it.id}" ${au.perm.work ? '' : raw('disabled')}>${m.auditResult[r]}</button>`)}</div>`;
  const itemsTable = () => {
    const list = au.items.filter((it) => !filterRes || it.result === filterRes || (filterRes === 'found' && it.result === 'broken'));
    if (!list.length) return html`<div class="card">${empty('Không có mục phù hợp', 'clipboard')}</div>`;
    return html`<div class="table-wrap"><table class="table"><thead><tr><th>Mã</th><th>Tên tài sản</th><th>Phòng / người (sổ sách)</th><th>Địa điểm</th><th class="num">SL sổ sách</th><th class="num">SL thực tế</th><th>Kết quả</th><th></th></tr></thead><tbody>
      ${list.map((it) => html`<tr ${it.result === 'pending' ? '' : raw(`style="background:${it.result === 'missing' ? 'var(--danger-50)' : it.result === 'surplus' ? 'var(--violet-50)' : it.result === 'broken' ? 'var(--warning-50)' : 'var(--success-50)'}"`)}>
        <td class="nowrap">${it.asset_id ? html`<a href="#/assets/${it.asset_id}">${it.code}</a>` : html`<span class="muted">—</span>`}</td>
        <td>${it.name || it.surplus_name}${!it.in_scope ? html` ${badge(it.asset_id ? 'Ngoài phạm vi' : 'Chưa có trên sổ', 'violet')}` : ''}<div class="small muted">${it.category_name || ''}${it.note ? `, ${it.note}` : ''}</div></td>
        <td class="small">${it.book_holder_name || ''}${it.book_dept_name ? html`<div class="muted">${it.book_dept_name}</div>` : ''}</td><td class="small">${it.book_location_name || ''}</td>
        <td class="num">${it.in_scope ? it.book_qty : 0}</td>
        <td class="num"><input type="number" min="0" value="${it.counted_qty ?? ''}" data-qty="${it.id}" style="width:72px" ${au.perm.work ? '' : raw('disabled')}></td>
        <td>${resultBtns(it)}${it.checked_by_name ? html`<div class="small muted">${it.checked_by_name}, ${fmtDateTime(it.checked_at)}</div>` : ''}</td>
        <td class="nowrap">${au.perm.work ? html`<button class="btn xs ghost" data-note="${it.id}" title="Ghi chú">${icon('message', 'sm')}</button>${!it.in_scope ? html`<button class="btn xs ghost" data-delitem="${it.id}" title="Xóa mục thừa">${icon('trash', 'sm')}</button>` : ''}` : ''}</td></tr>`)}</tbody></table></div>`;
  };
  const filters = () => html`<div class="btn-group mb">${[['', 'Tất cả'], ['pending', 'Chưa kiểm'], ['found', 'Có (kể cả hỏng)'], ['missing', 'Không có'], ['broken', 'Hỏng'], ['surplus', 'Thừa']].map(([k, l]) => html`<button class="btn sm ${filterRes === k ? 'active' : ''}" data-filter="${k}">${l} (${k === '' ? au.items.length : au.items.filter((it) => it.result === k || (k === 'found' && it.result === 'broken')).length})</button>`)}</div>`;
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/assets/audits">Kiểm kê tài sản</a>`, title: `${au.code}, ${au.name}`,
    sub: html`${au.status === 'closed' ? badge('Đã chốt', 'green') : badge('Đang kiểm kê', 'blue')}, Thời điểm ${fmtDate(au.audit_date)}, Tổ trưởng ${au.leader_name}
     , Phạm vi: ${[au.scope.depts.join(', '), au.scope.categories.join(', '), au.scope.locations.join(', '), au.scope.kind].filter(Boolean).join(' | ') || 'toàn bộ tài sản'}`,
    actions: html`${au.perm.work ? html`<button class="btn" data-act="surplus">${icon('plus', 'sm')} Thêm tài sản thừa</button>` : ''}
      <a class="btn" href="#/assets/audits/${au.id}/print">${icon('printer', 'sm')} Biên bản kiểm kê</a>
      <button class="btn" data-act="csv">${icon('download', 'sm')} CSV</button>
      ${au.status === 'open' && (au.perm.manage || au.leader_id === store.me.id) ? html`<button class="btn success" data-act="close">${icon('lock', 'sm')} Chốt đợt</button>` : ''}
      ${au.perm.manage ? html`<button class="btn ghost" data-act="more">${icon('more')}</button>` : ''}`,
  })}
  <div data-stats>${stats()}</div>
  ${au.perm.work ? html`<div class="card card-body mb"><div class="row wrap"><span style="flex:1;min-width:260px"><input data-scan placeholder="Quét mã QR bằng máy quét / nhập mã tài sản rồi nhấn Enter" autocomplete="off"></span>
    <select data-scanres style="width:auto"><option value="found">Ghi nhận: Có</option><option value="broken">Ghi nhận: Hỏng</option></select>
    <button class="btn primary" data-act="scan">${icon('check', 'sm')} Ghi nhận</button></div><div class="small mt" data-scanmsg></div></div>` : ''}
  <div data-filters>${filters()}</div>
  <div data-items>${itemsTable()}</div>
  ${au.conclusion ? html`<div class="card card-body mt"><b>Kết luận, kiến nghị:</b><div class="pre">${au.conclusion}</div></div>` : ''}
  <div class="grid c2 mt"><div class="card card-body" data-files></div><div class="card card-body" data-comments></div></div>`);
  mountAttachments($('[data-files]', el), { entity: 'asset_audit', entityId: au.id, canUpload: au.perm.work || au.perm.manage, title: 'Biên bản đã ký, tài liệu' });
  mountComments($('[data-comments]', el), { entity: 'asset_audit', entityId: au.id });
  const refresh = async () => {
    au = await api.get(`/assets/audits/${au.id}`);
    $('[data-stats]', el).innerHTML = String(stats());
    $('[data-filters]', el).innerHTML = String(filters());
    $('[data-items]', el).innerHTML = String(itemsTable());
  };
  const scanInput = $('[data-scan]', el);
  const doScan = async () => {
    const code = scanInput.value.trim(); if (!code) return;
    const msg = $('[data-scanmsg]', el);
    try {
      const r = await api.post(`/assets/audits/${au.id}/scan`, { code, result: $('[data-scanres]', el).value });
      const txt = { checked: 'Đã ghi nhận', already: 'Đã kiểm trước đó — cập nhật lại', surplus_added: 'Tài sản ngoài phạm vi đợt kiểm kê → ghi nhận THỪA', already_surplus: 'Đã ghi nhận thừa trước đó' }[r.state];
      msg.innerHTML = String(html`<span class="${r.state === 'surplus_added' ? 'text-warning' : 'text-success'} bold">${icon(r.state === 'surplus_added' ? 'alert' : 'check', 'sm')} ${r.asset.code} – ${r.asset.name}: ${txt} (${r.item.result_label})</span>`);
      await refresh();
    } catch (e) { msg.innerHTML = String(html`<span class="text-danger bold">${icon('x', 'sm')} ${e.message}</span>`); }
    scanInput.value = ''; scanInput.focus();
  };
  if (scanInput) { scanInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doScan(); } }); setTimeout(() => scanInput.focus(), 50); }
  on(el, 'click', '[data-act=scan]', doScan);
  on(el, 'click', '[data-filter]', (e, b) => { e.preventDefault(); filterRes = b.dataset.filter; $('[data-filters]', el).innerHTML = String(filters()); $('[data-items]', el).innerHTML = String(itemsTable()); });
  const putItem = async (iid, body) => { try { await api.put(`/assets/audits/${au.id}/items/${iid}`, body); await refresh(); } catch (err) { toastError(err); } };
  on(el, 'click', '[data-mark]', (e, b) => {
    const it = au.items.find((x) => x.id === Number(b.dataset.iid));
    const next = it.result === b.dataset.mark && it.in_scope ? 'pending' : b.dataset.mark;
    putItem(it.id, { result: next, counted_qty: next === 'missing' ? 0 : (it.result === 'missing' ? null : it.counted_qty ?? undefined) });
  });
  on(el, 'change', '[data-qty]', (e, t) => {
    const it = au.items.find((x) => x.id === Number(t.dataset.qty));
    const q = t.value === '' ? null : Number(t.value);
    const result = it.in_scope ? (q === 0 ? 'missing' : (it.result === 'pending' || it.result === 'missing' ? 'found' : it.result)) : 'surplus';
    putItem(it.id, { result, counted_qty: q });
  });
  on(el, 'click', '[data-note]', async (e, b) => {
    const it = au.items.find((x) => x.id === Number(b.dataset.note));
    const note = await promptDialog({ title: 'Ghi chú kiểm kê', label: `${it.code || it.surplus_name}`, value: it.note || '', multiline: true });
    if (note !== null) putItem(it.id, { result: it.result, counted_qty: it.counted_qty ?? undefined, note });
  });
  on(el, 'click', '[data-delitem]', async (e, b) => {
    if (!(await confirmDialog('Xóa mục thừa này?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/assets/audits/${au.id}/items/${b.dataset.delitem}`); await refresh(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=surplus]', async () => {
    const r = await formModal({
      title: 'Thêm tài sản thừa (chưa có trên sổ)', size: 'sm',
      fields: [{ name: 'name', label: 'Tên tài sản', required: true, full: true }, { name: 'quantity', label: 'Số lượng', type: 'number', min: 1, value: 1 }, { name: 'value', label: 'Giá trị ước tính (đồng)', type: 'number', min: 0 }, { name: 'note', label: 'Ghi chú (vị trí, tình trạng)', type: 'textarea', rows: 2 }],
      onSubmit: (v) => api.post(`/assets/audits/${au.id}/surplus`, v),
    });
    if (r) await refresh();
  });
  on(el, 'click', '[data-act=csv]', () => download(`/api/assets/audits/${au.id}?format=csv`));
  on(el, 'click', '[data-act=close]', async () => {
    const s = au.stats;
    const r = await formModal({
      title: 'Chốt đợt kiểm kê', size: 'sm', values: { conclusion: au.conclusion || '', apply_broken: true },
      intro: html`<div class="small">Có ${s.found}, Hỏng ${s.broken}, Không có ${s.missing}, Thừa ${s.surplus}${s.pending ? html`, <b class="text-danger">chưa kiểm ${s.pending}</b>` : ''}. Tài sản "Không có" cần xác minh và xử lý theo quy định (báo mất/ghi giảm).</div>`,
      fields: [{ name: 'conclusion', label: 'Kết luận, kiến nghị của tổ kiểm kê', type: 'textarea', rows: 4 },
        au.perm.manage ? { name: 'apply_broken', label: 'Cập nhật sổ', type: 'checkbox', checkLabel: 'Chuyển tình trạng "Hỏng" cho các tài sản ghi nhận hỏng' } : null].filter(Boolean),
      onSubmit: (v) => api.post(`/assets/audits/${au.id}/close`, { ...v, force: s.pending > 0 }),
    });
    if (r) { toast('Đã chốt đợt kiểm kê', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    au.status === 'open' ? { label: 'Sửa thông tin, tổ kiểm kê', icon: 'edit', onClick: async () => {
      const r = await formModal({
        title: 'Sửa đợt kiểm kê', values: { ...au, team_ids: au.team },
        fields: [{ name: 'name', label: 'Tên đợt', required: true, full: true }, { name: 'audit_date', label: 'Thời điểm', type: 'date' }, { name: 'leader_id', label: 'Tổ trưởng', type: 'user' }, { name: 'team_ids', label: 'Thành viên', type: 'users' }, { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }, { name: 'conclusion', label: 'Kết luận, kiến nghị', type: 'textarea', rows: 3 }],
        onSubmit: (v) => api.put(`/assets/audits/${au.id}`, v),
      });
      if (r) reload();
    } } : { label: 'Mở lại đợt kiểm kê', icon: 'unlock', onClick: async () => { try { await api.post(`/assets/audits/${au.id}/reopen`); reload(); } catch (err) { toastError(err); } } },
    au.status === 'open' ? { label: 'Xóa đợt kiểm kê', icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog(`Xóa đợt ${au.code}?`, { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/assets/audits/${au.id}`); ctx.navigate('/assets/audits'); } catch (err) { toastError(err); }
    } } : null,
  ]));
}

async function printAuditPage(el, ctx) {
  const m = await getMeta();
  const au = await api.get(`/assets/audits/${ctx.params.aid}`);
  ctx.setTitle(`Biên bản kiểm kê ${au.code}`);
  const s = au.stats; const org = au.org;
  const inScope = au.items.filter((it) => it.in_scope); const extra = au.items.filter((it) => !it.in_scope);
  const diffCell = (it) => {
    const counted = it.counted_qty ?? (it.result === 'missing' ? 0 : it.result === 'pending' ? null : it.book_qty);
    if (counted === null) return '';
    const d = counted - (it.in_scope ? it.book_qty : 0);
    return d > 0 ? `Thừa ${d}` : d < 0 ? `Thiếu ${-d}` : '';
  };
  const team = au.team.filter((u) => u !== au.leader_id);
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/assets/audits">Kiểm kê</a> › <a href="#/assets/audits/${au.id}">${au.code}</a>`, title: `Biên bản kiểm kê ${au.code}`,
    actions: html`<a class="btn" href="#/assets/audits/${au.id}">${icon('arrow-left', 'sm')} Quay lại</a><button class="btn primary" data-act="print">${icon('printer', 'sm')} In</button>`,
  })}${au.status !== 'closed' ? html`<div class="card card-body mb">${icon('alert', 'sm')} Đợt kiểm kê chưa chốt — số liệu có thể còn thay đổi.</div>` : ''}</div>
  <div class="print-sheet landscape">${orgHeader(org)}${placeLine(org, au.audit_date)}
    <h3 style="margin:4px 0 2px">BIÊN BẢN KIỂM KÊ TÀI SẢN</h3><div style="text-align:center;margin-bottom:10px">${au.name} (${au.code}) — thời điểm kiểm kê: ${fmtDate(au.audit_date)}</div>
    <p><b>Tổ kiểm kê gồm:</b></p>
    <div style="margin-left:18px">- Ông/Bà <b>${au.leader_name}</b> — Tổ trưởng${(store.user(au.leader_id) || {}).title ? `, ${(store.user(au.leader_id) || {}).title}` : ''}</div>
    ${team.map((u) => html`<div style="margin-left:18px">- Ông/Bà <b>${(store.user(u) || {}).full_name || ''}</b> — Thành viên${(store.user(u) || {}).department_name ? `, ${(store.user(u) || {}).department_name}` : ''}</div>`)}
    <p style="margin-top:6px">Phạm vi kiểm kê: ${[au.scope.depts.join(', '), au.scope.categories.join(', '), au.scope.locations.join(', '), au.scope.kind].filter(Boolean).join('; ') || 'toàn bộ tài sản còn trên sổ'}. Kết quả như sau:</p>
    <table><thead><tr><th rowspan="2">STT</th><th rowspan="2">Mã tài sản</th><th rowspan="2">Tên tài sản</th><th rowspan="2">Phòng / người sử dụng</th><th colspan="3">Theo sổ sách</th><th rowspan="2">SL thực tế</th><th rowspan="2">Chênh lệch</th><th rowspan="2">Kết quả</th><th rowspan="2">Ghi chú</th></tr>
      <tr><th>SL</th><th>Nguyên giá</th><th>GT còn lại</th></tr></thead><tbody>
      ${inScope.map((it, k) => html`<tr><td class="center">${k + 1}</td><td>${it.code}</td><td>${it.name}</td><td>${[it.book_holder_name, it.book_dept_name].filter(Boolean).join(' – ')}</td>
        <td class="center">${it.book_qty}</td><td class="right">${num(it.book_cost)}</td><td class="right">${num(it.book_remaining)}</td>
        <td class="center">${it.result === 'pending' ? '' : (it.counted_qty ?? (it.result === 'missing' ? 0 : it.book_qty))}</td><td>${diffCell(it)}</td><td>${m.auditResult[it.result]}</td><td>${it.note || ''}</td></tr>`)}
      ${extra.length ? html`<tr><td colspan="11"><b>Tài sản thừa (ngoài sổ sách / ngoài phạm vi)</b></td></tr>${extra.map((it, k) => html`<tr><td class="center">${inScope.length + k + 1}</td><td>${it.code || ''}</td><td>${it.name || it.surplus_name}</td><td>${[it.book_holder_name, it.book_dept_name].filter(Boolean).join(' – ')}</td>
        <td class="center">0</td><td class="right">${it.asset_id ? num(it.book_cost) : ''}</td><td class="right">${it.asset_id ? num(it.book_remaining) : ''}</td><td class="center">${it.counted_qty ?? 1}</td><td>Thừa ${it.counted_qty ?? 1}</td><td>Thừa</td><td>${it.note || ''}</td></tr>`)}` : ''}
      <tr><td colspan="4" class="center"><b>Cộng</b></td><td class="center"><b>${s.book_qty}</b></td><td class="right"><b>${num(s.book_cost)}</b></td><td class="right"><b>${num(s.book_remaining)}</b></td><td class="center"><b>${s.actual_qty}</b></td><td></td><td></td><td></td></tr>
    </tbody></table>
    <p style="margin-top:8px"><b>Tổng hợp:</b> theo sổ sách ${s.total} tài sản (số lượng ${num(s.book_qty)}, nguyên giá ${money(s.book_cost)}, giá trị còn lại ${money(s.book_remaining)});
      thực tế kiểm kê số lượng ${num(s.actual_qty)}; trong đó còn tốt ${s.found}, hỏng ${s.broken} tài sản.
      Thiếu so với sổ sách: ${num(s.missing_qty)} đơn vị (${s.missing} tài sản không có, nguyên giá ${money(s.missing_cost)}, giá trị còn lại ${money(s.missing_remaining)}).
      Thừa: ${num(s.surplus_qty)} đơn vị (${s.surplus} mục).${s.pending ? ` Chưa kiểm: ${s.pending} tài sản.` : ''}</p>
    <p><b>Kết luận, kiến nghị:</b> ${au.conclusion || '……………………………………………………………………………………………………'}</p>
    <p>Biên bản được lập thành 02 bản: Phòng Hành chính - Tổng hợp giữ 01 bản, Phòng Kế hoạch - Tài chính giữ 01 bản.</p>
    ${signRow([{ title: 'TỔ TRƯỞNG TỔ KIỂM KÊ', name: au.leader_name }, { title: 'THÀNH VIÊN TỔ KIỂM KÊ', name: '' }, { title: 'THỦ TRƯỞNG ĐƠN VỊ', name: '' }])}
  </div>`);
  on(el, 'click', '[data-act=print]', () => window.print());
}

// ================================================================== Tem tài sản (QR)
async function labelsPage(el, ctx) {
  ctx.setTitle('In tem tài sản');
  const q = ctx.query;
  const filterKeys = ['q', 'category_id', 'kind', 'status', 'department_id', 'location_id', 'source_id', 'maintenance_due', 'ids'];
  const filter = Object.fromEntries(filterKeys.filter((k) => q[k]).map((k) => [k, q[k]]));
  const items = await api.get('/assets/labels', filter);
  const cols = [2, 3, 4].includes(Number(q.cols)) ? Number(q.cols) : 3;
  const qr = cols === 4 ? 20 : cols === 3 ? 24 : 30;
  const showHolder = q.holder === '1';
  const org = store.meta.orgShort || '';
  const label = (x) => html`<div style="border:1px solid #000;padding:2.5mm;display:flex;gap:2.5mm;align-items:center;break-inside:avoid;page-break-inside:avoid;min-height:${qr + 5}mm">
    <img src="${x.qr}" alt="QR ${x.code}" style="width:${qr}mm;height:${qr}mm;flex:none">
    <div style="min-width:0;line-height:1.25;font-family:Arial,Helvetica,sans-serif">
      <div style="font-size:7pt;text-transform:uppercase">${org} — Tài sản công</div>
      <div style="font-size:${cols === 4 ? 9.5 : 11}pt;font-weight:bold;letter-spacing:.3px">${x.code}</div>
      <div style="font-size:${cols === 4 ? 7.5 : 8.5}pt">${x.name}</div>
      <div style="font-size:7pt">${[x.department_name, showHolder ? x.holder_name : '', x.in_use_year ? `SD ${x.in_use_year}` : ''].filter(Boolean).join(', ')}</div></div></div>`;
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/assets">Sổ tài sản</a>`, title: 'In tem tài sản (mã QR)', sub: `${items.length} tem — mã QR chứa mã tài sản và liên kết trang tài sản; dán tem lên tài sản để quét khi kiểm kê`,
    actions: html`<label>Số cột <select data-f="cols" style="width:auto">${[2, 3, 4].map((n) => html`<option value="${n}" ${n === cols ? raw('selected') : ''}>${n}</option>`)}</select></label>
      <label class="check"><input type="checkbox" data-f="holder" ${showHolder ? raw('checked') : ''}> In tên người sử dụng</label>
      <button class="btn primary" data-act="print">${icon('printer', 'sm')} In</button>`,
  })}${items.length >= 1000 ? html`<div class="card card-body mb">Hiển thị tối đa 1.000 tem — lọc bớt để in theo đợt.</div>` : ''}</div>
  ${items.length ? html`<div class="print-sheet" style="padding:10mm"><div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:3mm">${items.map(label)}</div></div>` : html`<div class="card">${empty('Không có tài sản để in tem', 'printer')}</div>`}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.type === 'checkbox' ? (i.checked ? '1' : '') : i.value }, { replace: true })));
  on(el, 'click', '[data-act=print]', () => window.print());
}

// ================================================================== Báo cáo
async function reportsPage(el, ctx) {
  const m = await getMeta(true);
  if (!m.perm.report) { el.innerHTML = String(html`${shell(m, 'reports')}<div class="card">${empty('Bạn không có quyền xem báo cáo tài sản', 'lock')}</div>`); return; }
  ctx.setTitle('Báo cáo tài sản');
  const q = ctx.query;
  const tab = q.tab || 'summary';
  const year = Number(q.year) || m.year;
  const depts = m.perm.all ? store.depts : store.depts.filter((x) => m.perm.deptIds.includes(x.id));
  const link = (patch) => `#/assets/reports${qs({ ...q, ...patch })}`;
  const yearSel = html`<label>Năm <select data-f="year" style="width:auto">${Array.from({ length: 12 }, (_, i) => m.year - i).map((y) => html`<option value="${y}" ${y === year ? raw('selected') : ''}>${y}</option>`)}</select></label>`;
  const deptSel = html`<select data-f="department_id"><option value="">${m.perm.all ? 'Toàn cơ quan' : 'Các phòng tôi quản lý'}</option>${opts(depts, q.department_id)}</select>`;
  const catSel = html`<select data-f="category_id">${opts(m.categories, q.category_id, 'Mọi loại tài sản')}</select>`;
  const base = { department_id: q.department_id, category_id: q.category_id };
  let body = ''; let csvUrl = ''; let filters = '';
  if (tab === 'summary') {
    const d = await api.get('/assets/reports/summary', { ...base, year, source_id: q.source_id });
    const part = q.part || 'by_category';
    const tbl = (rows) => html`<div class="table-wrap"><table class="table"><thead><tr><th>Nhóm</th><th class="num">Số tài sản</th><th class="num">Số lượng</th><th class="num">Nguyên giá</th><th class="num">Hao mòn lũy kế</th><th class="num">Giá trị còn lại</th><th style="width:160px">Tỷ trọng nguyên giá</th></tr></thead><tbody>
      ${rows.map((r) => html`<tr><td>${r.label}</td><td class="num">${num(r.count)}</td><td class="num">${num(r.quantity)}</td><td class="num nowrap">${money(r.original_cost)}</td><td class="num nowrap">${money(r.accumulated)}</td><td class="num nowrap">${money(r.remaining)}</td>
        <td>${progressBar(d.totals.original_cost ? (r.original_cost / d.totals.original_cost) * 100 : 0)}</td></tr>`)}
      <tr><td class="bold">Tổng cộng (còn trên sổ)</td><td class="num bold">${num(d.totals.count)}</td><td class="num bold">${num(d.totals.quantity)}</td><td class="num bold nowrap">${money(d.totals.original_cost)}</td><td class="num bold nowrap">${money(d.totals.accumulated)}</td><td class="num bold nowrap">${money(d.totals.remaining)}</td><td></td></tr></tbody></table></div>`;
    const parts = [['by_category', 'Theo loại'], ['by_kind', 'TSCĐ / CCDC'], ['by_source', 'Theo nguồn hình thành'], ['by_status', 'Theo tình trạng'], ['by_department', 'Theo phòng'], ['by_location', 'Theo địa điểm']];
    filters = html`${yearSel}${deptSel}<select data-f="source_id">${opts(m.sources, q.source_id, 'Mọi nguồn')}</select>`;
    csvUrl = `/api/assets/reports/summary${qs({ ...base, year, source_id: q.source_id, part, format: 'csv' })}`;
    body = html`<div class="grid c4 mb">
      <div class="card stat"><div class="ic">${icon('archive')}</div><div><div class="val">${num(d.totals.count)}</div><div class="lbl">Tài sản còn trên sổ</div></div></div>
      <div class="card stat tone-cyan"><div class="ic">${icon('bar-chart')}</div><div><div class="val">${money(d.totals.original_cost)}</div><div class="lbl">Tổng nguyên giá</div></div></div>
      <div class="card stat tone-orange"><div class="ic">${icon('activity')}</div><div><div class="val">${money(d.totals.accumulated)}</div><div class="lbl">Hao mòn lũy kế (31/12/${year})</div></div></div>
      <div class="card stat tone-green"><div class="ic">${icon('pie-chart')}</div><div><div class="val">${money(d.totals.remaining)}</div><div class="lbl">Giá trị còn lại (31/12/${year})</div></div></div></div>
      <div class="btn-group mb no-print">${parts.map(([k, l]) => html`<a class="btn sm ${part === k ? 'active' : ''}" href="${link({ part: k })}">${l}</a>`)}</div>
      ${tbl(d[part])}
      ${m.perm.all ? html`<p class="small muted mt">Báo hỏng/mất chờ xác nhận: ${d.pending_reports}, Tài sản đến hạn bảo dưỡng: ${d.maintenance_due}. Tình trạng "Đã thanh lý", "Mất" chỉ thống kê số lượng, nguyên giá — không tính vào tổng còn trên sổ.</p>` : ''}`;
  } else if (tab === 'fixed') {
    const d = await api.get('/assets/reports/fixed-register', { ...base, year });
    filters = html`${yearSel}${deptSel}${catSel}`;
    csvUrl = `/api/assets/reports/fixed-register${qs({ ...base, year, format: 'csv' })}`;
    const t = d.totals;
    body = html`<div class="small muted mb">Sổ tài sản cố định năm ${year} — tài sản cố định đang theo dõi trong năm (kể cả ghi giảm trong năm). ${d.closed ? badge(`Đã chốt hao mòn năm ${year}`, 'green') : badge('Số hao mòn tạm tính (chưa chốt)', 'orange')}</div>
      ${d.items.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>STT</th><th>Mã</th><th>Tên tài sản</th><th>Ngày sử dụng</th><th class="num">Nguyên giá</th><th class="num">Tỷ lệ</th><th class="num">Lũy kế đầu năm</th><th class="num">Hao mòn năm</th><th class="num">Lũy kế cuối năm</th><th class="num">Giá trị còn lại</th><th>Ghi giảm</th></tr></thead><tbody>
      ${d.items.map((a) => html`<tr class="clickable" data-aid="${a.id}"><td>${a.stt}</td><td class="nowrap">${a.code}</td><td>${a.name}<div class="small muted">${[a.category_name, a.department_name, a.source_name].filter(Boolean).join(', ')}</div></td><td>${fmtDate(a.in_use_date)}</td>
        <td class="num nowrap">${money(a.original_cost)}</td><td class="num nowrap">${a.rate ? `${a.rate}%` : '—'}</td><td class="num nowrap">${money(a.accumulated_begin)}</td><td class="num nowrap">${money(a.amount_year)}</td>
        <td class="num nowrap">${money(a.accumulated)}</td><td class="num nowrap bold">${money(a.remaining)}</td><td class="small">${a.decrease_date ? html`${fmtDate(a.decrease_date)}<div class="muted">${a.decrease_reason || ''}</div>` : ''}</td></tr>`)}
      <tr><td colspan="4" class="bold">Tổng cộng</td><td class="num bold nowrap">${money(t.original_cost)}</td><td></td><td class="num bold nowrap">${money(t.accumulated_begin)}</td><td class="num bold nowrap">${money(t.amount_year)}</td><td class="num bold nowrap">${money(t.accumulated)}</td><td class="num bold nowrap">${money(t.remaining)}</td><td></td></tr></tbody></table></div>`
    : html`<div class="card">${empty('Không có tài sản cố định', 'archive')}</div>`}`;
  } else if (tab === 'tools') {
    const d = await api.get('/assets/reports/tools', base);
    filters = html`${deptSel}${catSel}`;
    csvUrl = `/api/assets/reports/tools${qs({ ...base, format: 'csv' })}`;
    body = html`<div class="small muted mb">Sổ theo dõi công cụ, dụng cụ tại nơi sử dụng — ${num(d.totals.count)} mục, số lượng ${num(d.totals.quantity)}, giá trị ${money(d.totals.value)}.</div>
      ${d.groups.length ? d.groups.map((g) => html`<div class="card mb"><div class="card-head">${icon('layers', 'sm')}<h3>${g.department_name}</h3><span class="ml-auto small muted">SL ${num(g.quantity)}, ${money(g.value)}</span></div>
        <div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Mã</th><th>Tên công cụ, dụng cụ</th><th>ĐVT</th><th class="num">SL</th><th class="num">Đơn giá</th><th class="num">Thành tiền</th><th>Ngày sử dụng</th><th>Người sử dụng / địa điểm</th><th>Tình trạng</th></tr></thead><tbody>
        ${g.items.map((a) => html`<tr class="clickable" data-aid="${a.id}"><td class="nowrap">${a.code}</td><td>${a.name}${a.spec ? html`<div class="small muted">${a.spec}</div>` : ''}</td><td>${a.unit || ''}</td><td class="num">${num(a.quantity)}</td>
          <td class="num nowrap">${money(a.unit_price)}</td><td class="num nowrap">${money(a.original_cost)}</td><td>${fmtDate(a.in_use_date)}</td><td class="small">${[a.holder_name, a.location_name].filter(Boolean).join(', ')}</td><td>${stBadge(m, a.status)}</td></tr>`)}</tbody></table></div></div>`)
    : html`<div class="card">${empty('Không có công cụ, dụng cụ', 'archive')}</div>`}`;
  } else if (tab === 'movements') {
    const from = q.from || `${m.year}-01-01`; const to = q.to || todayStr();
    const d = await api.get('/assets/reports/movements', { ...base, from, to });
    filters = html`<label>Từ <input type="date" value="${from}" data-f="from"></label><label>Đến <input type="date" value="${to}" data-f="to"></label>${deptSel}${catSel}`;
    csvUrl = `/api/assets/reports/movements${qs({ ...base, from, to, format: 'csv' })}`;
    const t = d.totals;
    body = html`<div class="grid c4 mb">
      <div class="card stat tone-green"><div class="ic">${icon('arrow-up')}</div><div><div class="val">${t.inc_count}</div><div class="lbl">Tăng — nguyên giá ${money(t.inc_cost)}</div></div></div>
      <div class="card stat tone-red"><div class="ic">${icon('arrow-down')}</div><div><div class="val">${t.dec_count}</div><div class="lbl">Giảm — nguyên giá ${money(t.dec_cost)}</div></div></div>
      <div class="card stat tone-orange"><div class="ic">${icon('pie-chart')}</div><div><div class="val">${money(t.dec_remaining)}</div><div class="lbl">Giá trị còn lại của tài sản giảm</div></div></div>
      <div class="card stat tone-cyan"><div class="ic">${icon('download')}</div><div><div class="val">${money(t.dec_recovery)}</div><div class="lbl">Giá trị thu hồi khi thanh lý</div></div></div></div>
      <div class="card mb"><div class="card-head">${icon('arrow-up', 'sm')}<h3>Tài sản tăng trong kỳ (${d.increases.length})</h3></div>${d.increases.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Ngày</th><th>Mã</th><th>Tên tài sản</th><th>Phân loại</th><th class="num">SL</th><th class="num">Nguyên giá</th><th>Nguồn</th><th>Phòng</th></tr></thead><tbody>
        ${d.increases.map((a) => html`<tr class="clickable" data-aid="${a.id}"><td>${fmtDate(a.increase_date)}</td><td class="nowrap">${a.code}</td><td>${a.name}</td><td class="small">${a.kind_label}</td><td class="num">${num(a.quantity)}</td><td class="num nowrap">${money(a.original_cost)}</td><td class="small">${a.source_name || ''}</td><td class="small">${a.department_name || ''}</td></tr>`)}</tbody></table></div>` : html`<div class="card-body muted small">Không có</div>`}</div>
      <div class="card mb"><div class="card-head">${icon('arrow-down', 'sm')}<h3>Tài sản giảm trong kỳ (${d.decreases.length})</h3></div>${d.decreases.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Ngày</th><th>Mã</th><th>Tên tài sản</th><th class="num">Nguyên giá</th><th class="num">Hao mòn lũy kế</th><th class="num">Giá trị còn lại</th><th class="num">Thu hồi</th><th>Lý do</th></tr></thead><tbody>
        ${d.decreases.map((a) => html`<tr class="clickable" data-aid="${a.id}"><td>${fmtDate(a.decrease_date)}</td><td class="nowrap">${a.code}</td><td>${a.name}</td><td class="num nowrap">${money(a.original_cost)}</td><td class="num nowrap">${money(a.accumulated)}</td><td class="num nowrap">${money(a.remaining)}</td><td class="num nowrap">${a.recovery_value !== null ? money(a.recovery_value) : ''}</td><td class="small">${a.decrease_reason || ''}</td></tr>`)}</tbody></table></div>` : html`<div class="card-body muted small">Không có</div>`}</div>
      <div class="card"><div class="card-head">${icon('refresh', 'sm')}<h3>Biến động nội bộ trong kỳ</h3></div><div class="card-body">${d.moves.length ? d.moves.map((x) => html`<div class="bar-row"><span>${x.label}</span><span class="small muted">${x.count} biên bản, ${x.assets} lượt tài sản${x.cost ? `, chi phí ${money(x.cost)}` : ''}</span><a class="small" href="#/assets/moves${qs({ type: x.type, from, to })}">Xem</a></div>`) : html`<span class="muted small">Không có</span>`}</div></div>`;
  } else {
    const d = await api.get('/assets/depreciation', { ...base, year });
    const runs = await api.get('/assets/depreciation/runs');
    filters = html`${yearSel}${deptSel}${catSel}`;
    csvUrl = `/api/assets/depreciation${qs({ ...base, year, format: 'csv' })}`;
    const t = d.totals;
    const latestRun = runs[0];
    body = html`<div class="card card-body mb"><div class="row wrap">
      <div>${d.run ? html`${badge(`Đã chốt hao mòn năm ${year}`, 'green')} <span class="small muted">bởi ${d.run.run_by_name} lúc ${fmtDateTime(d.run.run_at)}, ${d.run.asset_count} tài sản, hao mòn năm ${money(d.run.total_amount)}</span>`
        : html`${badge(`Năm ${year} chưa chốt — số liệu tạm tính`, 'orange')}`}<div class="small muted mt">Phương pháp đường thẳng: mức hao mòn năm = nguyên giá × tỷ lệ hao mòn; quy tắc năm đầu: ${d.rule_label}. Hao mòn tính mỗi năm một lần vào cuối năm, lũy kế không vượt nguyên giá.</div></div>
      ${m.perm.manage ? html`<span class="ml-auto row">${d.run ? html`<button class="btn" data-dep="rerun">${icon('refresh', 'sm')} Chạy lại</button>${latestRun && latestRun.year === year ? html`<button class="btn" data-dep="reopen">${icon('unlock', 'sm')} Mở lại (hủy chốt)</button>` : ''}`
        : html`<button class="btn primary" data-dep="close" ${year > m.year ? raw('disabled') : ''}>${icon('lock', 'sm')} Chốt hao mòn năm ${year}</button>`}</span>` : ''}</div>
      ${!d.scope_all ? html`<div class="small text-warning mt">Bảng hao mòn đang lọc theo phòng bạn quản lý; chốt hao mòn áp dụng cho toàn cơ quan.</div>` : ''}</div>
      ${d.items.length ? html`<div class="table-wrap mb"><table class="table"><thead><tr><th>Mã</th><th>Tên tài sản</th><th>Ngày sử dụng</th><th class="num">Nguyên giá</th><th class="num">Tỷ lệ</th><th class="num">Lũy kế đầu năm</th><th class="num">Hao mòn năm ${year}</th><th class="num">Lũy kế cuối năm</th><th class="num">Còn lại</th><th></th></tr></thead><tbody>
        ${d.items.map((a) => html`<tr class="clickable" data-aid="${a.id}"><td class="nowrap">${a.code}</td><td>${a.name}<div class="small muted">${[a.category_name, a.department_name].filter(Boolean).join(', ')}</div></td><td>${fmtDate(a.in_use_date)}</td><td class="num nowrap">${money(a.original_cost)}</td><td class="num">${a.rate ? `${a.rate}%` : '—'}</td>
          <td class="num nowrap">${money(a.accumulated_begin)}</td><td class="num nowrap">${money(a.amount)}</td><td class="num nowrap">${money(a.accumulated)}</td><td class="num nowrap bold">${money(a.remaining)}</td><td>${a.closed ? badge('Đã chốt', 'green') : ''}</td></tr>`)}
        <tr><td colspan="3" class="bold">Tổng cộng</td><td class="num bold nowrap">${money(t.original_cost)}</td><td></td><td class="num bold nowrap">${money(t.accumulated_begin)}</td><td class="num bold nowrap">${money(t.amount)}</td><td class="num bold nowrap">${money(t.accumulated)}</td><td class="num bold nowrap">${money(t.remaining)}</td><td></td></tr></tbody></table></div>`
    : html`<div class="card mb">${empty('Không có tài sản tính hao mòn trong năm', 'bar-chart')}</div>`}
      ${runs.length ? html`<div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử chốt hao mòn</h3></div><div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Năm</th><th class="num">Số tài sản</th><th class="num">Nguyên giá</th><th class="num">Hao mòn năm</th><th class="num">Lũy kế</th><th class="num">Còn lại</th><th>Người chốt</th></tr></thead><tbody>
        ${runs.map((r) => html`<tr><td><a href="${link({ year: r.year })}">${r.year}</a></td><td class="num">${r.asset_count}</td><td class="num nowrap">${money(r.total_cost)}</td><td class="num nowrap">${money(r.total_amount)}</td><td class="num nowrap">${money(r.total_accumulated)}</td><td class="num nowrap">${money(r.total_remaining)}</td><td class="small">${r.run_by_name}, ${fmtDateTime(r.run_at)}</td></tr>`)}</tbody></table></div></div>` : ''}`;
  }
  const TABS = [{ key: 'summary', label: 'Tổng hợp' }, { key: 'fixed', label: 'Sổ tài sản cố định' }, { key: 'tools', label: 'Sổ công cụ, dụng cụ' }, { key: 'movements', label: 'Tăng / giảm trong kỳ' }, { key: 'depreciation', label: 'Hao mòn năm' }];
  el.innerHTML = String(html`${pageHead({
    title: 'Báo cáo tài sản', sub: m.perm.all ? 'Toàn cơ quan' : 'Các phòng bạn quản lý',
    actions: html`<button class="btn" data-act="csv">${icon('download', 'sm')} Xuất CSV</button><button class="btn" data-act="print">${icon('printer', 'sm')} In</button>`,
  })}
  ${shell(m, 'reports')}
  <div class="btn-group mb no-print">${TABS.map((t) => html`<a class="btn sm ${tab === t.key ? 'active' : ''}" href="${link({ tab: t.key, part: '' })}">${t.label}</a>`)}</div>
  <h2 class="print-only">${TABS.find((t) => t.key === tab).label}${['summary', 'fixed', 'depreciation'].includes(tab) ? ` năm ${year}` : ''}</h2>
  <div class="filters no-print">${filters}</div>
  ${body}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-aid]', (e, t) => ctx.navigate(`/assets/${t.dataset.aid}`));
  on(el, 'click', '[data-act=csv]', () => download(csvUrl));
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-dep]', async (e, b) => {
    const act = b.dataset.dep;
    try {
      if (act === 'reopen') {
        if (!(await confirmDialog(`Mở lại (hủy chốt) hao mòn năm ${year}? Số đã chốt của năm này sẽ bị xóa để tính lại.`, { danger: true, okText: 'Mở lại' }))) return;
        await api.del(`/assets/depreciation/runs/${year}`); toast('Đã mở lại', 'success');
      } else {
        const note = await promptDialog({ title: act === 'rerun' ? `Chạy lại chốt hao mòn năm ${year}` : `Chốt hao mòn năm ${year}`, label: 'Ghi chú (không bắt buộc)', okText: act === 'rerun' ? 'Chạy lại' : 'Chốt hao mòn' });
        if (note === null) return;
        const r = await api.post('/assets/depreciation/close', { year, note, rerun: act === 'rerun' });
        toast(`Đã chốt hao mòn năm ${year}: ${r.asset_count} tài sản, hao mòn năm ${money(r.total_amount)}`, 'success', 6000);
      }
      ctx.setQuery({}, { replace: true });
    } catch (err) { toastError(err); }
  });
}

// ================================================================== Danh mục & cấu hình
async function catalogPage(el, ctx) {
  const m = await getMeta(true);
  if (!m.perm.manage) { el.innerHTML = String(html`${shell(m, 'catalog')}<div class="card">${empty('Chỉ người quản lý tài sản được cấu hình danh mục', 'lock')}</div>`); return; }
  ctx.setTitle('Danh mục tài sản');
  const tab = ctx.query.tab || 'categories';
  const [cats, locs, srcs] = await Promise.all([api.get('/assets/categories', { all: '1' }), api.get('/assets/locations', { all: '1' }), api.get('/assets/sources', { all: '1' })]);
  const reload = async () => { await getMeta(true); ctx.setQuery({}, { replace: true }); };
  const activeBadge = (x) => (x.active ? '' : badge('Ngừng sử dụng', 'gray'));
  const sub = {
    categories: html`<div class="table-wrap"><table class="table"><thead><tr><th>Mã</th><th>Tên loại tài sản</th><th>Phân loại</th><th class="num">Thời gian sử dụng</th><th class="num">Tỷ lệ hao mòn</th><th class="num">Bảo dưỡng</th><th>Tiền tố mã</th><th class="num">Số tài sản</th><th></th></tr></thead><tbody>
      ${cats.map((c) => html`<tr><td class="bold">${c.code}</td><td>${c.name} ${activeBadge(c)}${c.description ? html`<div class="small muted">${c.description}</div>` : ''}</td><td>${badge(m.kind[c.kind], c.kind === 'fixed' ? 'blue' : 'cyan')}</td>
        <td class="num">${c.useful_life_years ? `${String(c.useful_life_years).replace('.', ',')} năm` : '—'}</td><td class="num">${rateText(c.depreciation_rate)}</td><td class="num">${c.maintenance_months ? `${c.maintenance_months} tháng` : '—'}</td>
        <td>${c.code_prefix || c.code}</td><td class="num">${c.asset_count}</td><td class="nowrap"><button class="btn xs" data-edit-cat="${c.id}">${icon('edit', 'sm')}</button> <button class="btn xs ghost" data-del-cat="${c.id}">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>
      <p class="small muted mt">Thời gian sử dụng, tỷ lệ hao mòn khởi tạo là giá trị tham khảo — Phòng HCTH phối hợp Phòng KH-TC rà soát theo Thông tư 23/2023/TT-BTC (danh mục, thời gian sử dụng và tỷ lệ hao mòn tài sản cố định). Chỉ nhập thời gian sử dụng → tỷ lệ tự tính = 100 / số năm.</p>`,
    locations: html`<div class="table-wrap"><table class="table"><thead><tr><th>Tên địa điểm / phòng</th><th>Mã</th><th>Thuộc phòng</th><th>Kho</th><th class="num">Số tài sản</th><th></th></tr></thead><tbody>
      ${locs.map((l) => html`<tr><td>${l.name} ${activeBadge(l)}</td><td>${l.code || ''}</td><td class="small">${l.department_name || ''}</td><td>${l.is_store ? badge(l.id === m.settings.store_location_id ? 'Kho mặc định' : 'Kho', 'violet') : ''}</td><td class="num">${l.asset_count}</td>
        <td class="nowrap"><button class="btn xs" data-edit-loc="${l.id}">${icon('edit', 'sm')}</button> <button class="btn xs ghost" data-del-loc="${l.id}">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>`,
    sources: html`<div class="table-wrap"><table class="table"><thead><tr><th>Mã</th><th>Nguồn hình thành</th><th class="num">Số tài sản</th><th></th></tr></thead><tbody>
      ${srcs.map((s) => html`<tr><td class="bold">${s.code}</td><td>${s.name} ${activeBadge(s)}${s.description ? html`<div class="small muted">${s.description}</div>` : ''}</td><td class="num">${s.asset_count}</td>
        <td class="nowrap"><button class="btn xs" data-edit-src="${s.id}">${icon('edit', 'sm')}</button> <button class="btn xs ghost" data-del-src="${s.id}">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>`,
    settings: html`<div class="card card-body"><div class="detail-grid">
      <div class="k">Mẫu mã tài sản</div><div><b>${m.settings.code_pattern}</b><div class="small muted">{prefix} tiền tố theo loại, {yyyy}/{yy} năm đưa vào sử dụng, {seq:4} số thứ tự 4 chữ số (đếm riêng theo tiền tố + năm)</div></div>
      <div class="k">Quy tắc hao mòn năm đầu</div><div>${m.firstYearRules[m.settings.first_year_rule]}</div>
      <div class="k">Ngưỡng nguyên giá TSCĐ</div><div>${money(m.settings.fixed_threshold)} <span class="small muted">(cảnh báo khi ghi tăng TSCĐ dưới ngưỡng)</span></div>
      <div class="k">Nhắc bảo dưỡng trước</div><div>${m.settings.maintenance_remind_days} ngày</div>
      <div class="k">Kho mặc định</div><div>${(m.locations.find((l) => l.id === m.settings.store_location_id) || {}).name || '—'}</div>
      <div class="k">Địa chỉ in trên mã QR</div><div>${m.settings.qr_base_url || html`<span class="muted">Tự động theo địa chỉ đang truy cập (${location.origin})</span>`}</div>
      <div class="k">Địa danh trên biên bản</div><div>${m.settings.place_name}</div></div>
      <div class="mt"><button class="btn primary" data-act="settings">${icon('edit', 'sm')} Sửa cấu hình</button></div></div>
      <div class="card card-body mt"><b>${icon('key', 'sm')} Phân quyền</b><div class="small mt">Quyền <b>assets.manage</b> (quản lý tài sản) thuộc vai trò <b>"Quản lý tài sản công"</b>. Quản trị hệ thống gán vai trò này cho đầu mối Phòng HCTH:
        ông Nguyễn Tuấn Kiệt (<b>kietnt</b> — theo dõi, cấp phát, bàn giao, thu hồi) và ông Lê Duy Khánh (<b>khanhld</b> — quản trị công sở, mua sắm) tại Quản trị hệ thống → Tài khoản.
        Quyền <b>assets.view_all</b>: Ban Giám đốc xem toàn bộ; Trưởng/Phó phòng chỉ xem tài sản phòng mình. Đại diện Phòng KH-TC tham gia kiểm kê được thêm vào tổ kiểm kê của từng đợt.</div></div>`,
  };
  el.innerHTML = String(html`${pageHead({
    title: 'Danh mục & cấu hình tài sản', sub: 'Loại tài sản (TSCĐ / CCDC, thời gian sử dụng, tỷ lệ hao mòn), địa điểm, nguồn hình thành, mẫu mã',
    actions: tab !== 'settings' ? html`<button class="btn primary" data-act="add">${icon('plus', 'sm')} Thêm</button>` : '',
  })}
  ${shell(m, 'catalog')}
  <div class="btn-group mb">${[['categories', 'Loại tài sản'], ['locations', 'Địa điểm / phòng'], ['sources', 'Nguồn hình thành'], ['settings', 'Cấu hình']].map(([k, l]) => html`<a class="btn sm ${tab === k ? 'active' : ''}" href="#/assets/catalog?tab=${k}">${l}</a>`)}</div>
  ${sub[tab] || sub.categories}`);

  const catForm = (c) => formModal({
    title: c ? `Sửa loại ${c.code}` : 'Thêm loại tài sản', values: c || { kind: 'fixed', active: true },
    fields: [
      { name: 'code', label: 'Mã loại', required: true, help: 'Chữ không dấu, số' }, { name: 'name', label: 'Tên loại tài sản', required: true },
      { name: 'kind', label: 'Phân loại', type: 'radio', required: true, options: Object.entries(m.kind).map(([value, label]) => ({ value, label })) },
      { name: 'code_prefix', label: 'Tiền tố mã tài sản', help: 'Để trống = mã loại' },
      { name: 'useful_life_years', label: 'Thời gian sử dụng (năm)', type: 'number', min: 0, step: 0.5 },
      { name: 'depreciation_rate', label: 'Tỷ lệ hao mòn (%/năm)', type: 'number', min: 0, max: 100, step: 0.01, help: 'Để trống → tự tính theo thời gian sử dụng' },
      { name: 'maintenance_months', label: 'Chu kỳ bảo dưỡng (tháng)', type: 'number', min: 0 }, { name: 'unit', label: 'Đơn vị tính mặc định' },
      { name: 'sort_order', label: 'Thứ tự', type: 'number' }, { name: 'active', label: 'Trạng thái', type: 'checkbox', checkLabel: 'Đang dùng' },
      { name: 'description', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ],
    onSubmit: (v) => { for (const k of Object.keys(v)) if (v[k] === '') v[k] = null; return c ? api.put(`/assets/categories/${c.id}`, v) : api.post('/assets/categories', v); },
  });
  const locForm = (l) => formModal({
    title: l ? 'Sửa địa điểm' : 'Thêm địa điểm', values: l || { active: true },
    fields: [{ name: 'name', label: 'Tên địa điểm / phòng', required: true, full: true }, { name: 'code', label: 'Mã' }, { name: 'department_id', label: 'Thuộc phòng', type: 'department' },
      { name: 'is_store', label: 'Kho', type: 'checkbox', checkLabel: 'Là kho tài sản' }, { name: 'sort_order', label: 'Thứ tự', type: 'number' },
      { name: 'active', label: 'Trạng thái', type: 'checkbox', checkLabel: 'Đang dùng' }, { name: 'description', label: 'Ghi chú', type: 'textarea', rows: 2 }],
    onSubmit: (v) => (l ? api.put(`/assets/locations/${l.id}`, v) : api.post('/assets/locations', v)),
  });
  const srcForm = (s) => formModal({
    title: s ? 'Sửa nguồn hình thành' : 'Thêm nguồn hình thành', size: 'sm', values: s || { active: true },
    fields: [{ name: 'code', label: 'Mã', required: true, full: true }, { name: 'name', label: 'Tên nguồn', required: true, full: true }, { name: 'sort_order', label: 'Thứ tự', type: 'number', full: true },
      { name: 'active', label: 'Trạng thái', type: 'checkbox', checkLabel: 'Đang dùng', full: true }, { name: 'description', label: 'Ghi chú', type: 'textarea', rows: 2 }],
    onSubmit: (v) => (s ? api.put(`/assets/sources/${s.id}`, v) : api.post('/assets/sources', v)),
  });
  const del = async (url, label) => {
    if (!(await confirmDialog(`Xóa ${label}?`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(url); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
  };
  on(el, 'click', '[data-act=add]', async () => { const r = await (tab === 'locations' ? locForm() : tab === 'sources' ? srcForm() : catForm()); if (r) reload(); });
  on(el, 'click', '[data-edit-cat]', async (e, b) => { if (await catForm(cats.find((x) => x.id === Number(b.dataset.editCat)))) reload(); });
  on(el, 'click', '[data-edit-loc]', async (e, b) => { if (await locForm(locs.find((x) => x.id === Number(b.dataset.editLoc)))) reload(); });
  on(el, 'click', '[data-edit-src]', async (e, b) => { if (await srcForm(srcs.find((x) => x.id === Number(b.dataset.editSrc)))) reload(); });
  on(el, 'click', '[data-del-cat]', (e, b) => del(`/assets/categories/${b.dataset.delCat}`, 'loại tài sản này'));
  on(el, 'click', '[data-del-loc]', (e, b) => del(`/assets/locations/${b.dataset.delLoc}`, 'địa điểm này'));
  on(el, 'click', '[data-del-src]', (e, b) => del(`/assets/sources/${b.dataset.delSrc}`, 'nguồn hình thành này'));
  on(el, 'click', '[data-act=settings]', async () => {
    const r = await formModal({
      title: 'Cấu hình tài sản', values: m.settings,
      fields: [
        { name: 'code_pattern', label: 'Mẫu mã tài sản', required: true, help: 'VD: {prefix}-{yyyy}-{seq:4} → CNTT-2026-0001; TS.{prefix}.{yy}.{seq:3}' },
        { name: 'first_year_rule', label: 'Quy tắc hao mòn năm đầu', type: 'select', required: true, options: Object.entries(m.firstYearRules).map(([value, label]) => ({ value, label })), help: 'Xác nhận với Phòng KH-TC theo Thông tư 23/2023/TT-BTC' },
        { name: 'fixed_threshold', label: 'Ngưỡng nguyên giá tài sản cố định (đồng)', type: 'number', min: 0 },
        { name: 'maintenance_remind_days', label: 'Nhắc bảo dưỡng trước (ngày)', type: 'number', min: 0, max: 90 },
        { name: 'store_location_id', label: 'Kho mặc định (nhận tài sản thu hồi, ghi tăng chưa giao)', type: 'select', numeric: true, options: m.locations.map((l) => ({ value: l.id, label: l.name })) },
        { name: 'place_name', label: 'Địa danh ghi trên biên bản', placeholder: 'Bình Quới' },
        { name: 'qr_base_url', label: 'Địa chỉ hệ thống in trên mã QR', full: true, placeholder: 'VD: http://192.168.1.10:8080 — để trống = theo địa chỉ đang truy cập', help: 'Đổi địa chỉ sau khi đã in tem → tem cũ vẫn quét được trong ô kiểm kê (theo mã), nhưng liên kết mở trang có thể sai' },
      ],
      onSubmit: (v) => api.put('/assets/settings', v),
    });
    if (r) { toast('Đã lưu cấu hình', 'success'); reload(); }
  });
}

export default {
  routes: [
    { path: '/assets', render: registerPage },
    { path: '/assets/mine', render: minePage },
    { path: '/assets/moves', render: movesPage },
    { path: '/assets/moves/:mid', render: moveDetailPage },
    { path: '/assets/moves/:mid/print', render: printMovePage },
    { path: '/assets/audits', render: auditsPage },
    { path: '/assets/audits/:aid', render: auditDetailPage },
    { path: '/assets/audits/:aid/print', render: printAuditPage },
    { path: '/assets/labels', render: labelsPage },
    { path: '/assets/reports', render: reportsPage },
    { path: '/assets/catalog', render: catalogPage },
    { path: '/assets/code/:code', render: codePage },
    { path: '/assets/:id', render: detailPage },
  ],
};
