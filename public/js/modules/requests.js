// Giao diện module ĐỀ XUẤT – PHÊ DUYỆT: danh sách theo thẻ (cần tôi duyệt, quá hạn, đã đánh dấu, nháp…) và theo danh mục,
// lập/gửi đề xuất theo biểu mẫu động (kèm chọn người duyệt cho bước "tự chọn", xem trước luồng), chi tiết + tiến trình duyệt
// (tuần tự/song song, SLA, bộ đếm), duyệt / từ chối / trả lại / chuyển tiếp / bổ sung người duyệt, in phiếu,
// quản lý loại đề xuất (thiết kế biểu mẫu + luồng duyệt, nạp mẫu theo Base), thống kê.
// Xuất các hàm thiết kế biểu mẫu động dùng chung cho module Quy trình: fieldDesigner, toFormFields, collectData, dataGrid, fmtValue.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, avatar, avatars, userCell, badge, statusBadge, fmtDate, fmtDateTime, relTime, pageHead, tabs, empty,
  modal, formModal, confirmDialog, promptDialog, toast, toastError, renderFields, userPicker, textToHtml, download, qs, fmtNum, unaccent,
  dropdownMenu, debounce, progressBar, todayStr, loading,
} from '../core/ui.js';
import { mountAttachments, mountComments, historyTimeline } from '../core/components.js';

export const STATUS = {
  draft: ['Nháp', 'gray'], pending: ['Chờ duyệt', 'violet'], approved: ['Đã duyệt', 'green'],
  rejected: ['Từ chối', 'red'], returned: ['Trả lại bổ sung', 'orange'], cancelled: ['Đã hủy', 'gray'], invalidated: ['Đã vô hiệu', 'red'],
};
const TASK_STATUS = { todo: ['Chưa thực hiện', 'gray'], doing: ['Đang thực hiện', 'blue'], review: ['Chờ duyệt', 'violet'], done: ['Hoàn thành', 'green'], cancelled: ['Đã hủy', 'gray'] };
const nameOfUser = (id) => (store.user(id) || {}).full_name || `#${id}`;
const STEP_STATUS = {
  waiting: ['Chưa đến lượt', 'gray'], pending: ['Đang chờ duyệt', 'violet'], approved: ['Đã duyệt', 'green'], rejected: ['Từ chối', 'red'],
  returned: ['Trả lại', 'orange'], skipped: ['Bỏ qua', 'gray'], cancelled: ['Không thực hiện', 'gray'],
};
const APPR_STATUS = {
  pending: ['Chờ duyệt', 'violet'], queued: ['Chờ đến lượt', 'gray'], approved: ['Đồng ý', 'green'], rejected: ['Từ chối', 'red'],
  returned: ['Trả lại', 'orange'], forwarded: ['Đã chuyển tiếp', 'blue'], skipped: ['Không cần duyệt', 'gray'],
};
const MODE_SHORT = { sequential: 'tuần tự', parallel: 'song song', any: 'một người bất kỳ' };
const FLEX = 'flex__';
// Ngôi sao tô màu (đã đánh dấu) — SVG tĩnh, không chứa dữ liệu người dùng
const STAR_ON = raw('<svg class="icon sm" viewBox="0 0 24 24" aria-hidden="true" style="fill:var(--gold);stroke:var(--warning)"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>');
const starIcon = (on) => (on ? STAR_ON : icon('star', 'sm'));
const fmtSla = (h) => `${fmtNum(h, 2)} giờ`;

// =====================================================================================================================
// Biểu mẫu động (dùng chung với module Quy trình)
// =====================================================================================================================
export const FIELD_TYPES = {
  text: 'Văn bản ngắn', textarea: 'Đoạn văn bản', number: 'Số', money: 'Số tiền (đồng)', date: 'Ngày', datetime: 'Ngày giờ',
  select: 'Danh sách chọn', checkbox: 'Ô đánh dấu (có/không)', user: 'Chọn một người', users: 'Chọn nhiều người',
};
export const COND_TYPES = ['number', 'money', 'select', 'checkbox'];
const OPS = { '>': 'lớn hơn', '>=': 'từ (≥)', '<': 'nhỏ hơn', '<=': 'không quá (≤)', '=': 'bằng', '!=': 'khác' };
const PREFIX = 'd__';

export function fmtMoney(n) { return n === null || n === undefined || n === '' ? '' : `${fmtNum(n)} đồng`; }
export function fmtHours(h) {
  if (h === null || h === undefined) return '—';
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} phút`;
  if (h < 24) return `${fmtNum(h, 1)} giờ`;
  return `${fmtNum(h / 24, 1)} ngày`;
}
/** Tạo mã trường từ tên: "Dự toán kinh phí" → du_toan_kinh_phi */
export function slugKey(label) {
  let k = unaccent(label).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  if (!k) k = 'truong';
  if (/^\d/.test(k)) k = `f_${k}`.slice(0, 40);
  return k;
}

/** Hiển thị giá trị một trường dữ liệu. */
export function fmtValue(f, v) {
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return html`<span class="muted">—</span>`;
  switch (f.type) {
    case 'money': return html`<b>${fmtMoney(v)}</b>`;
    case 'number': return fmtNum(v, 2);
    case 'date': return fmtDate(v);
    case 'datetime': return fmtDateTime(v);
    case 'checkbox': return v ? html`${icon('check', 'sm')} Có` : 'Không';
    case 'user': return userCell(v);
    case 'users': return html`${(Array.isArray(v) ? v : [v]).map((id) => html`<div>${userCell(id)}</div>`)}`;
    case 'textarea': return html`<div class="pre">${textToHtml(String(v))}</div>`;
    default: return String(v);
  }
}
/** Lưới hiển thị dữ liệu theo biểu mẫu. */
export function dataGrid(fields, data) {
  if (!fields || !fields.length) return html`<div class="muted small">Biểu mẫu không có trường dữ liệu</div>`;
  return html`<div class="detail-grid">${fields.map((f) => html`<div class="k">${f.label}</div><div>${fmtValue(f, (data || {})[f.key])}</div>`)}</div>`;
}
/** Chuyển định nghĩa trường động → trường của renderFields/formModal. */
export function toFormFields(fields) {
  return (fields || []).map((f) => {
    const base = { name: PREFIX + f.key, label: f.label, required: !!f.required, help: f.help || '' };
    switch (f.type) {
      case 'textarea': return { ...base, type: 'textarea', rows: 3 };
      case 'number': return { ...base, type: 'number', step: 'any' };
      case 'money': return { ...base, type: 'text', placeholder: 'VD: 50.000.000', help: f.help || 'Đơn vị: đồng', money: true };
      case 'date': return { ...base, type: 'date' };
      case 'datetime': return { ...base, type: 'datetime' };
      case 'select': return { ...base, type: 'select', options: (f.options || []).map((o) => ({ value: o, label: o })) };
      case 'checkbox': return { ...base, type: 'checkbox', checkLabel: f.help || 'Có', help: '' };
      case 'user': return { ...base, type: 'user' };
      case 'users': return { ...base, type: 'users' };
      default: return { ...base, type: 'text' };
    }
  });
}
/** Giá trị ban đầu cho biểu mẫu từ dữ liệu đã lưu. */
export function toFormValues(fields, data) {
  const out = {};
  for (const f of fields || []) {
    const v = (data || {})[f.key];
    out[PREFIX + f.key] = f.type === 'money' && v !== null && v !== undefined && v !== '' ? fmtNum(v) : v;
  }
  return out;
}
/** Lấy dữ liệu biểu mẫu từ giá trị form. */
export function collectData(vals, fields) {
  const out = {};
  for (const f of fields || []) {
    let v = vals[PREFIX + f.key];
    if (f.type === 'money') { const s = String(v ?? '').replace(/[^\d]/g, ''); v = s ? Number(s) : null; }
    out[f.key] = v;
  }
  return out;
}
/** Định dạng ô số tiền khi rời ô (50000000 → 50.000.000). */
export function bindMoneyInputs(container, fields) {
  for (const f of fields || []) {
    if (f.type !== 'money') continue;
    const inp = $(`[name="${PREFIX}${f.key}"]`, container);
    if (!inp) continue;
    inp.setAttribute('inputmode', 'numeric');
    inp.addEventListener('blur', () => { const s = inp.value.replace(/[^\d]/g, ''); inp.value = s ? fmtNum(Number(s)) : ''; });
  }
}

/**
 * Trình thiết kế biểu mẫu: thêm / xóa / sắp xếp trường, chọn kiểu, bắt buộc, lựa chọn (danh sách chọn).
 * Trả về { getFields(), validate() }.
 */
export function fieldDesigner(host, initial = [], { onChange } = {}) {
  const state = (initial || []).map((f) => ({ ...f, options: Array.isArray(f.options) ? f.options.join('\n') : (f.options || ''), _manual: true }));
  const changed = debounce(() => { if (onChange) onChange(); }, 300);
  const uniqueKey = (base, idx) => { let k = base; let n = 2; while (state.some((f, j) => j !== idx && f.key === k)) k = `${base.slice(0, 36)}_${n++}`; return k; };
  const rowHtml = (f, i) => html`<div class="card card-body mb" data-fi="${i}" style="padding:10px 12px">
    <div class="row wrap"><span class="badge gray">${i + 1}</span>
      <input data-k="label" value="${f.label || ''}" placeholder="Tên trường, VD: Dự toán kinh phí" style="flex:2;min-width:200px">
      <select data-k="type" style="width:auto">${Object.entries(FIELD_TYPES).map(([k, l]) => html`<option value="${k}" ${f.type === k ? raw('selected') : ''}>${l}</option>`)}</select>
      <label class="check"><input type="checkbox" data-k="required" ${f.required ? raw('checked') : ''}> Bắt buộc</label>
      <div class="ml-auto row"><button type="button" class="btn xs ghost" data-fd-mv="-1" title="Lên">↑</button><button type="button" class="btn xs ghost" data-fd-mv="1" title="Xuống">↓</button>
        <button type="button" class="btn xs ghost" data-fd-del title="Xóa trường">${icon('trash', 'sm')}</button></div></div>
    <div class="row wrap" style="margin-top:6px"><span class="small muted">Mã trường</span><input data-k="key" value="${f.key || ''}" style="width:170px" class="small" title="Chữ thường không dấu, số, gạch dưới">
      <input data-k="help" value="${f.help || ''}" placeholder="Hướng dẫn nhập (không bắt buộc)" style="flex:1;min-width:200px"></div>
    ${f.type === 'select' ? html`<div style="margin-top:6px"><textarea data-k="options" rows="3" placeholder="Các lựa chọn — mỗi dòng một lựa chọn">${f.options || ''}</textarea></div>` : ''}</div>`;
  function render() {
    host.innerHTML = String(html`${state.length ? state.map(rowHtml) : html`<div class="muted small mb">Chưa có trường dữ liệu nào. Bấm “Thêm trường” để thiết kế biểu mẫu.</div>`}
      <button type="button" class="btn sm" data-fd-add>${icon('plus', 'sm')} Thêm trường</button>`);
  }
  const idxOf = (t) => Number(t.closest('[data-fi]').dataset.fi);
  host.addEventListener('input', (e) => {
    const k = e.target.dataset.k; if (!k || !e.target.closest('[data-fi]')) return;
    const i = idxOf(e.target); const f = state[i];
    if (k === 'label') {
      f.label = e.target.value;
      if (!f._manual) { f.key = uniqueKey(slugKey(f.label), i); const kk = $('[data-k=key]', e.target.closest('[data-fi]')); if (kk) kk.value = f.key; }
    } else if (k === 'key') { f.key = e.target.value.trim().toLowerCase(); f._manual = true; }
    else if (k === 'help') f.help = e.target.value;
    else if (k === 'options') f.options = e.target.value;
    changed();
  });
  host.addEventListener('change', (e) => {
    const k = e.target.dataset.k; if (!k || !e.target.closest('[data-fi]')) return;
    const f = state[idxOf(e.target)];
    if (k === 'type') { f.type = e.target.value; render(); changed(); }
    if (k === 'required') f.required = e.target.checked;
  });
  on(host, 'click', '[data-fd-add]', () => {
    state.push({ key: uniqueKey(`truong_${state.length + 1}`, -1), label: '', type: 'text', required: false, options: '', _manual: false });
    render(); const ins = $$('[data-k=label]', host); if (ins.length) ins[ins.length - 1].focus(); changed();
  });
  on(host, 'click', '[data-fd-mv]', (e, b) => {
    const i = idxOf(b); const j = i + Number(b.dataset.fdMv);
    if (j < 0 || j >= state.length) return;
    [state[i], state[j]] = [state[j], state[i]]; render(); changed();
  });
  on(host, 'click', '[data-fd-del]', (e, b) => { state.splice(idxOf(b), 1); render(); changed(); });
  render();
  const getFields = () => state.map((f) => {
    const o = { key: f.key, label: String(f.label || '').trim(), type: f.type, required: !!f.required };
    if (f.help) o.help = String(f.help).trim();
    if (f.type === 'select') o.options = String(f.options || '').split('\n').map((s) => s.trim()).filter(Boolean);
    return o;
  });
  function validate() {
    const fs = getFields(); const keys = new Set();
    for (let i = 0; i < fs.length; i++) {
      const f = fs[i];
      if (!f.label) return `Trường thứ ${i + 1} chưa có tên`;
      if (!/^[a-z][a-z0-9_]{0,39}$/.test(f.key)) return `Mã trường của “${f.label}” không hợp lệ (chữ thường không dấu, số, gạch dưới; bắt đầu bằng chữ)`;
      if (keys.has(f.key)) return `Mã trường “${f.key}” bị trùng`;
      keys.add(f.key);
      if (f.type === 'select' && !f.options.length) return `Trường “${f.label}” cần ít nhất một lựa chọn`;
    }
    return null;
  }
  return { getFields, validate };
}

/** Xem trước biểu mẫu (không lưu). */
export function previewForm(title, fields) {
  return formModal({
    title: `Xem trước: ${title || 'biểu mẫu'}`, size: 'lg', submitText: 'Đóng',
    intro: html`<div class="small muted">Đây là giao diện người dùng sẽ nhập khi lập. Dữ liệu nhập thử không được lưu.</div>`,
    fields: toFormFields(fields).map((f) => ({ ...f, required: false })), onSubmit: () => true,
  });
}

// =====================================================================================================================
// Tiện ích chung của module
// =====================================================================================================================
let metaCache = null;
async function getMeta() { if (!metaCache) metaCache = await api.get('/requests/meta'); return metaCache; }
const reqLabel = (r) => r.code || 'Nháp';

/** Nhóm loại đề xuất theo danh mục (giữ thứ tự sắp xếp của loại). */
function categoriesOf(types) {
  const map = new Map();
  for (const t of types) { const c = t.group_name || 'Khác'; if (!map.has(c)) map.set(c, []); map.get(c).push(t); }
  return [...map.entries()].map(([name, list]) => ({ name, types: list }));
}

/** Luồng phê duyệt dự kiến (kết quả /requests/flow-preview). */
function flowSteps(plan) {
  if (!plan || !plan.length) return html`<div class="muted small">Không có bước duyệt</div>`;
  const fallback = plan.some((p) => p.note && !p.missing);
  return html`<div class="steps">${plan.map((p, i) => {
    const skipped = p.status === 'skipped';
    const many = (p.approvers || []).length > 1;
    const who = skipped ? p.skip_reason : p.missing ? p.note : (p.approver_names || []).join(p.mode === 'sequential' ? ' → ' : ', ');
    const extra = skipped ? [] : [many ? MODE_SHORT[p.mode] || '' : '', p.sla_hours ? `SLA ${fmtSla(p.sla_hours)}` : '', p.condition_text ? `điều kiện: ${p.condition_text}` : ''].filter(Boolean);
    return html`<div class="step ${p.missing ? 'rejected' : ''}" title="${p.skip_reason || p.note || p.condition_text || ''}">
      <span class="n">${i + 1}</span><div><div style="${skipped ? 'text-decoration:line-through;opacity:.7' : ''}">${p.name}</div>
      <div class="small ${p.missing ? 'text-danger' : 'muted'}">${who}${!p.missing && p.note ? ' *' : ''}</div>
      ${extra.length ? html`<div class="small muted">${extra.join(', ')}</div>` : ''}</div></div>`;
  })}</div>
    ${fallback ? html`<div class="small muted">* Không xác định được người duyệt theo cấu hình – chuyển Giám đốc.</div>` : ''}`;
}

/** Hộp thoại chọn loại đề xuất. */
async function chooseType() {
  // Chỉ các loại người dùng được sử dụng (giới hạn người / phòng / vai trò)
  const types = await api.get('/requests/types', { usable: '1' });
  if (!types.length) { toast('Chưa có loại đề xuất nào bạn được sử dụng', 'warning'); return null; }
  const cats = categoriesOf(types);
  return new Promise((resolve) => {
    let picked = null;
    const m = modal({
      title: 'Chọn loại đề xuất', size: 'lg', closeOnBackdrop: true,
      body: html`<input type="search" placeholder="Tìm loại đề xuất…" data-tq class="mb">
        <div data-tlist>${cats.map((c) => html`<div class="section-title mb" data-cat>${c.name}</div><div class="grid c2 mb">${c.types.map((t) => html`
          <a href="#" class="card card-body" data-type="${t.id}" data-name="${unaccent(`${t.name} ${t.description || ''} ${c.name}`)}" style="color:inherit;text-decoration:none">
            <div class="bold">${icon('send', 'sm')} ${t.name}</div><div class="small muted">${t.description || ''}</div>
            <div class="small muted mt0" style="margin-top:4px">${t.steps.map((s) => s.name).join(' › ')}</div>
            ${t.counter_enabled ? html`<div class="small muted">${icon('hash', 'sm')} Có bộ đếm số phiếu</div>` : ''}</a>`)}</div>`)}</div>`,
      footer: html`<button class="btn" data-close>Đóng</button>`,
      onClose: () => resolve(picked),
    });
    on(m.el, 'click', '[data-type]', (e, a) => { e.preventDefault(); picked = types.find((t) => t.id === Number(a.dataset.type)); m.close(); });
    const q = $('[data-tq]', m.el);
    q.focus();
    q.addEventListener('input', () => { const s = unaccent(q.value.trim()); $$('[data-type]', m.el).forEach((a) => { a.style.display = !s || a.dataset.name.includes(s) ? '' : 'none'; }); });
  });
}

/**
 * Biểu mẫu lập / sửa đề xuất: các trường động theo loại, chọn người duyệt cho các bước "người đề xuất tự chọn",
 * người theo dõi, tệp; xem trước luồng duyệt; Lưu nháp / Gửi duyệt.
 * Trả về { id, status } hoặc null nếu đóng.
 */
export async function openRequestForm({ type, request = null, copyFrom = null } = {}) {
  if (!type && request) {
    // Lấy cấu hình hiện hành của loại (luồng duyệt, bước tự chọn, tệp bắt buộc); loại đã ngừng → dùng thông tin trên đề xuất
    const cur = await api.get(`/requests/types/${request.type_id}`).catch(() => null);
    type = cur ? { ...cur, fields: request.fields }
      : { id: request.type_id, name: request.type_name, fields: request.fields, description: request.type_description, steps: [], attach_label: request.attach_label, attach_required: request.attach_required };
  }
  if (!type) { type = await chooseType(); if (!type) return null; }
  const src = request || copyFrom;
  const requesterId = request ? request.requester_id : store.me.id;
  // Các bước người đề xuất tự chọn người duyệt
  const flex = (type.steps || []).map((s, i) => ({ ...s, _key: s.key || `idx${i + 1}`, _max: Number(s.max) || 1 })).filter((s) => s.approver_type === 'flexible');
  const choices = (src && src.approver_choices) || {};
  const attachLabel = type.attach_label || 'Tài liệu đính kèm';
  const values = {
    title: request ? request.title : (copyFrom ? `${copyFrom.title} (bản sao)` : `${type.name} – ${store.me.full_name}`),
    urgent: src ? !!src.urgent : false,
    followers: src ? src.followers : (type.default_followers || []),
    ...toFormValues(type.fields, src ? src.data : {}),
  };
  for (const s of flex) {
    const v = (choices[s._key] || []).map(Number);
    values[FLEX + s._key] = s._max === 1 ? (v[0] || null) : v;
  }
  const collectChoices = (vals) => {
    const out = {};
    for (const s of flex) {
      const v = vals[FLEX + s._key];
      const arr = (Array.isArray(v) ? v : (v ? [v] : [])).map(Number).filter(Boolean);
      if (arr.length) out[s._key] = arr;
    }
    return out;
  };
  const flexFields = flex.length ? [
    { type: 'section', label: 'Người duyệt do bạn chọn' },
    ...flex.map((s) => ({
      name: FLEX + s._key, label: `${s.name}${s.required ? ' (bắt buộc)' : ' (không bắt buộc)'}`, type: s._max === 1 ? 'user' : 'users', full: true,
      placeholder: s.candidates_all ? 'Tìm người duyệt…' : 'Chọn trong danh sách được cấu hình…',
      help: `${s.candidates_all ? 'Chọn từ toàn bộ nhân sự' : `Chọn trong ${(s.candidates || []).length} người được cấu hình`}${s._max > 1 ? `, tối đa ${s._max} người${s.mode === 'parallel' ? ', cùng duyệt song song' : s.mode === 'any' ? ', một người đồng ý là đủ' : ', duyệt lần lượt theo thứ tự chọn'}` : ', chọn 1 người'}${s.required ? '' : ', để trống nếu không cần (bỏ qua bước)'}`,
      filter: (u) => u.id !== requesterId && (s.candidates_all || (s.candidates || []).includes(u.id)),
    })),
  ] : [];
  const isReturned = request && request.status === 'returned';
  return new Promise((resolve) => {
    let done = false;
    const m = modal({
      title: request ? `Sửa đề xuất ${request.code || '(nháp)'}` : `Lập đề xuất: ${type.name}`, size: 'lg',
      body: html`${type.description ? html`<div class="small muted mb">${type.description}</div>` : ''}
        ${isReturned && request.decided_note ? html`<div class="card card-body mb" style="border-left:4px solid var(--warning)"><b>Yêu cầu bổ sung:</b> ${request.decided_note}</div>` : ''}
        <form novalidate><div data-fields></div></form>
        <div class="mt"><div class="section-title mb">Luồng phê duyệt dự kiến</div><div data-flow>${loading()}</div></div>`,
      footer: html`<button class="btn" data-close type="button">Hủy</button>
        <button class="btn" data-save="0" type="button">${icon('file', 'sm')} ${request && request.status !== 'draft' ? 'Lưu' : 'Lưu nháp'}</button>
        <button class="btn primary" data-save="1" type="button">${icon('send', 'sm')} ${isReturned ? 'Gửi lại' : 'Gửi duyệt'}</button>`,
      onClose: () => { if (!done) resolve(null); },
    });
    const fields = [
      { name: 'title', label: 'Tiêu đề đề xuất', required: true, full: true, maxlength: 500 },
      { name: 'urgent', label: 'Mức độ', type: 'checkbox', checkLabel: 'Khẩn – đề nghị xử lý gấp' },
      { type: 'section', label: 'Nội dung đề xuất' },
      ...toFormFields(type.fields),
      ...flexFields,
      { type: 'section', label: 'Người theo dõi, tài liệu' },
      { name: 'followers', label: 'Người theo dõi (nhận thông báo kết quả)', type: 'users' },
      { name: 'file_ids', label: request ? `Bổ sung: ${attachLabel}` : attachLabel, type: 'files', help: type.attach_required ? 'Bắt buộc có tệp đính kèm khi gửi duyệt' : '' },
    ];
    const form = renderFields($('[data-fields]', m.el), fields, values);
    bindMoneyInputs(m.el, type.fields);
    const flowBox = $('[data-flow]', m.el);
    let lastPlan = [];
    const refreshFlow = debounce(async () => {
      try {
        const vals = form.getValues();
        const plan = await api.post('/requests/flow-preview', {
          type_id: type.id, request_id: request ? request.id : undefined, data: collectData(vals, type.fields), approver_choices: collectChoices(vals),
        });
        lastPlan = plan;
        // Bước tự chọn không áp dụng theo điều kiện → ẩn ô chọn người duyệt
        for (const s of flex) { const p = plan.find((x) => x.key === s._key); form.show(FLEX + s._key, !(p && p.cond_skipped)); }
        flowBox.innerHTML = String(flowSteps(plan));
      } catch (e) { flowBox.innerHTML = String(html`<div class="small text-danger">${e.message}</div>`); }
    }, 400);
    m.body.addEventListener('change', refreshFlow);
    m.body.addEventListener('input', refreshFlow);
    refreshFlow();
    const btns = $$('[data-save]', m.el);
    on(m.el, 'click', '[data-save]', async (e, b) => {
      const submit = b.dataset.save === '1';
      const vals = submit ? form.validate() : form.getValues();
      if (!vals) { toast('Vui lòng nhập đủ các trường bắt buộc', 'warning'); return; }
      if (!vals.title) { toast('Vui lòng nhập tiêu đề đề xuất', 'warning'); return; }
      for (const s of flex) {
        const v = vals[FLEX + s._key];
        const n = Array.isArray(v) ? v.length : (v ? 1 : 0);
        if (n > s._max) { toast(`Bước “${s.name}”: chỉ chọn tối đa ${s._max} người`, 'warning'); return; }
      }
      if (submit) {
        const miss = lastPlan.find((p) => p.missing);
        if (miss) { toast(`Bước “${miss.name}”: cần chọn người duyệt`, 'warning'); return; }
        if (type.attach_required && !request && !(vals.file_ids || []).length) { toast(`Cần đính kèm: ${attachLabel}`, 'warning'); return; }
      }
      if (submit && !(await confirmDialog(isReturned ? 'Gửi lại đề xuất đã bổ sung? Đề xuất sẽ được duyệt lại từ bước đầu.' : 'Gửi đề xuất để phê duyệt? Sau khi gửi không sửa được (trừ khi bị trả lại).', { okText: isReturned ? 'Gửi lại' : 'Gửi duyệt' }))) return;
      const body = {
        title: vals.title, urgent: !!vals.urgent, followers: vals.followers || [], file_ids: vals.file_ids || [], data: collectData(vals, type.fields),
        approver_choices: collectChoices(vals), submit,
      };
      btns.forEach((x) => { x.disabled = true; });
      try {
        const r = request ? await api.put(`/requests/${request.id}`, body) : await api.post('/requests', { ...body, type_id: type.id });
        done = true; m.close();
        toast(submit ? (r.status === 'approved' ? 'Đề xuất được duyệt tự động (không có bước duyệt áp dụng)'
          : `Đã gửi đề xuất ${r.code || ''}${r.counter_label ? ` — số ${r.counter_label}` : ''}`) : 'Đã lưu', 'success');
        resolve({ id: request ? request.id : r.id, status: r.status });
      } catch (err) { toastError(err); btns.forEach((x) => { x.disabled = false; }); }
    });
  });
}

// =====================================================================================================================
// Danh sách
// =====================================================================================================================
const starBtn = (x) => html`<button type="button" class="btn xs ghost" data-star="${x.id}" data-on="${x.starred ? '1' : ''}" title="${x.starred ? 'Bỏ đánh dấu' : 'Đánh dấu sao'}">${starIcon(x.starred)}</button>`;

function requestRow(x, { select = false } = {}) {
  const waiting = x.status === 'pending' && x.step_activated_at;
  const behalf = (x.on_behalf_ids || []).length ? x.on_behalf_ids.map(nameOfUser).join(', ') : '';
  return html`<tr class="clickable" data-rid="${x.id}">
    ${select ? html`<td style="width:30px">${x.can_act ? html`<input type="checkbox" data-sel="${x.id}" aria-label="Chọn đề xuất ${reqLabel(x)}">` : ''}</td>` : ''}
    <td style="width:34px">${starBtn(x)}</td>
    <td><div class="bold">${x.urgent ? html`<span class="text-danger">${icon('flag', 'sm')}</span> ` : ''}${x.title}</div>
      <div class="small muted">${reqLabel(x)}${x.counter_label ? html`, Bộ đếm: <b>${x.counter_label}</b>` : ''}, ${x.type_name || ''}${x.comment_count ? html`, ${icon('message', 'sm')} ${x.comment_count}` : ''}</div>
      ${behalf ? html`<div class="small" style="color:var(--violet)">${icon('user-check', 'sm')} Duyệt thay ${behalf} (ủy quyền)</div>` : ''}</td>
    <td>${userCell(x.requester_id, x.department_name || '')}</td>
    <td class="small">${x.status === 'pending' ? html`<div>Bước ${x.step_no}/${x.step_total}: ${x.step_name}</div><div class="mt0" style="margin-top:3px">${avatars(x.current_approver_ids, 4)}</div>
      ${x.step_due_at ? html`<div class="${x.overdue ? 'text-danger' : 'muted'}">${x.overdue ? 'Quá hạn từ' : 'Hạn xử lý'} ${fmtDateTime(x.step_due_at)}</div>` : ''}` : html`<span class="muted">—</span>`}</td>
    <td class="small nowrap">${x.submitted_at ? fmtDateTime(x.submitted_at) : html`<span class="muted">Chưa gửi</span>`}${waiting ? html`<div class="muted">chờ từ ${relTime(x.step_activated_at)}</div>` : ''}</td>
    <td>${statusBadge(STATUS, x.status)}${x.overdue ? html` ${badge('Quá hạn', 'red')}` : ''}</td></tr>`;
}

/** Bật/tắt đánh dấu sao trên nút (dùng ở danh sách và chi tiết). */
async function toggleStar(btn, { withText = false } = {}) {
  const want = btn.dataset.on !== '1';
  try {
    const r = await api.post(`/requests/${btn.dataset.star}/star`, { starred: want });
    btn.dataset.on = r.starred ? '1' : '';
    btn.title = r.starred ? 'Bỏ đánh dấu' : 'Đánh dấu sao';
    btn.innerHTML = String(html`${starIcon(r.starred)}${withText ? (r.starred ? ' Đã đánh dấu' : ' Đánh dấu') : ''}`);
    toast(r.starred ? 'Đã đánh dấu đề xuất' : 'Đã bỏ đánh dấu', 'success', 1800);
    return r.starred;
  } catch (e) { toastError(e); return null; }
}

async function listPage(el, ctx) {
  ctx.setTitle('Đề xuất – Phê duyệt');
  const q = ctx.query;
  const [counts, types, meta] = await Promise.all([api.get('/requests/counts'), api.get('/requests/types'), getMeta()]);
  const isManager = store.me.managedDeptIds.length > 0;
  const scope = q.scope || (counts.todo ? 'todo' : 'mine');
  const scopes = [
    { key: 'todo', label: 'Cần tôi duyệt', count: counts.todo },
    { key: 'overdue', label: 'Quá hạn', count: counts.overdue },
    { key: 'mine', label: 'Tôi tạo', count: counts.mine },
    { key: 'follow', label: 'Tôi theo dõi', count: counts.follow }, { key: 'done', label: 'Tôi đã xử lý' },
    { key: 'starred', label: 'Đã đánh dấu', count: counts.starred },
    { key: 'draft', label: 'Đã lưu nháp', count: counts.draft },
    isManager ? { key: 'dept', label: 'Phòng tôi', count: counts.dept } : null,
    meta.canViewAll ? { key: 'all', label: 'Tất cả' } : null,
  ].filter(Boolean);
  const cats = categoriesOf(types);
  const filter = { scope, category: q.category, type_id: q.type_id, status: q.status, from: q.from, to: q.to, q: q.q, urgent: q.urgent };
  const rows = await api.get('/requests', filter);
  // Duyệt hàng loạt: thẻ "Cần tôi duyệt" / "Quá hạn" khi có ít nhất một đề xuất mình được duyệt
  const bulk = ['todo', 'overdue'].includes(scope) && rows.some((x) => x.can_act);
  const link = (patch) => `#/requests${qs({ ...q, ...patch })}`;
  el.innerHTML = String(html`${pageHead({
    title: 'Đề xuất – Phê duyệt', sub: 'Lập đề xuất theo biểu mẫu, trình duyệt nhiều cấp, theo dõi kết quả',
    actions: html`<a class="btn" href="#/requests/report">${icon('bar-chart', 'sm')} Thống kê</a>
      <a class="btn" href="#/requests/types">${icon('settings', 'sm')} Loại đề xuất</a>
      <button class="btn primary" data-act="new">${icon('plus', 'sm')} Tạo đề xuất</button>`,
  })}
    ${tabs(scopes.map((s) => ({ ...s, href: link({ scope: s.key }) })), scope)}
    <div class="filters">
      <input type="search" placeholder="Tìm mã, bộ đếm, tiêu đề, nội dung…" value="${q.q || ''}" data-f="q">
      <select data-f="category"><option value="">Mọi danh mục</option>${cats.map((c) => html`<option value="${c.name}" ${c.name === q.category ? raw('selected') : ''}>${c.name}</option>`)}</select>
      <select data-f="type_id"><option value="">Mọi loại đề xuất</option>${cats.filter((c) => !q.category || c.name === q.category).map((c) => html`<optgroup label="${c.name}">
        ${c.types.map((t) => html`<option value="${t.id}" ${String(t.id) === q.type_id ? raw('selected') : ''}>${t.name}</option>`)}</optgroup>`)}</select>
      <select data-f="status"><option value="">Mọi trạng thái</option><option value="open" ${q.status === 'open' ? raw('selected') : ''}>Đang xử lý (nháp, chờ, trả lại)</option>
        ${Object.entries(STATUS).map(([k, [l]]) => html`<option value="${k}" ${q.status === k ? raw('selected') : ''}>${l}</option>`)}</select>
      <label class="small">Từ <input type="date" value="${q.from || ''}" data-f="from" style="min-width:0"></label>
      <label class="small">đến <input type="date" value="${q.to || ''}" data-f="to" style="min-width:0"></label>
      <label class="check"><input type="checkbox" data-f="urgent" ${q.urgent === '1' ? raw('checked') : ''}> Chỉ đề xuất khẩn</label>
      <div class="ml-auto row"><span class="small muted">${rows.length} đề xuất</span>
        <button class="btn sm" data-act="csv" title="Xuất Excel (CSV)">${icon('download', 'sm')} CSV</button></div></div>
    ${bulk ? html`<div class="row wrap mb" data-bulkbar><span class="small muted">Chọn nhiều đề xuất đang chờ bạn duyệt để duyệt cùng lúc; từng đề xuất được kiểm tra quyền riêng.</span>
      <button class="btn success sm ml-auto" data-act="bulk" disabled>${icon('check', 'sm')} Duyệt đề xuất đã chọn <span data-selcount>(0)</span></button></div>` : ''}
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr>${bulk ? html`<th style="width:30px"><input type="checkbox" data-selall aria-label="Chọn tất cả"></th>` : ''}<th></th><th>Đề xuất</th><th>Người đề xuất</th><th>Bước hiện tại / người duyệt</th><th>Ngày gửi</th><th>Trạng thái</th></tr></thead>
      <tbody>${rows.map((x) => requestRow(x, { select: bulk }))}</tbody></table></div>`
    : html`<div class="card">${empty({
      todo: 'Không có đề xuất nào chờ bạn duyệt', overdue: 'Không có đề xuất nào quá hạn', starred: 'Chưa đánh dấu đề xuất nào', draft: 'Không có đề xuất nháp',
    }[scope] || 'Không có đề xuất nào', 'send')}</div>`}`);
  const apply = (changed) => {
    const patch = {};
    $$('[data-f]', el).forEach((i) => { patch[i.dataset.f] = i.type === 'checkbox' ? (i.checked ? '1' : '') : i.value; });
    // Đổi danh mục → bỏ lọc loại không thuộc danh mục mới
    if (changed === 'category' && patch.type_id && !types.some((t) => String(t.id) === patch.type_id && (t.group_name || 'Khác') === patch.category)) patch.type_id = '';
    ctx.setQuery({ ...patch, scope }, { replace: true });
  };
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => apply(i.dataset.f)));
  on(el, 'click', '[data-star]', async (e, b) => {
    e.preventDefault();
    const on2 = await toggleStar(b);
    if (on2 === false && scope === 'starred') { const tr = b.closest('tr'); if (tr) tr.remove(); }
  });
  on(el, 'click', '[data-rid]', (e, t) => { if (e.target.closest('[data-star]') || e.target.closest('[data-sel]') || e.target.closest('td:first-child input')) return; ctx.navigate(`/requests/${t.dataset.rid}`); });
  on(el, 'click', '[data-act=csv]', () => download(`/api/requests${qs({ ...filter, format: 'csv' })}`));
  if (bulk) {
    const selected = () => $$('[data-sel]', el).filter((c) => c.checked).map((c) => Number(c.dataset.sel));
    const refreshBar = () => {
      const n = selected().length;
      $('[data-selcount]', el).textContent = `(${n})`;
      $('[data-act=bulk]', el).disabled = !n;
    };
    on(el, 'change', '[data-sel]', refreshBar);
    on(el, 'change', '[data-selall]', (e, c) => { $$('[data-sel]', el).forEach((x) => { x.checked = c.checked; }); refreshBar(); });
    on(el, 'click', '[data-act=bulk]', async () => {
      const ids = selected();
      if (!ids.length) return;
      const res = await formModal({
        title: `Duyệt ${ids.length} đề xuất`, size: 'sm', submitText: 'Đồng ý duyệt',
        intro: html`<div class="small muted">Mỗi đề xuất được duyệt ở bước hiện tại với cùng ý kiến dưới đây; đề xuất không còn chờ bạn sẽ báo lỗi riêng.</div>`,
        fields: [{ name: 'note', label: 'Ý kiến (không bắt buộc)', type: 'textarea', rows: 3, full: true }],
        onSubmit: (v) => api.post('/requests/bulk-approve', { ids, note: v.note || null }),
      });
      if (!res) return;
      await new Promise((resolve) => {
        modal({
          title: `Kết quả duyệt: ${res.approved} đạt, ${res.failed} không thực hiện được`, size: 'lg', onClose: resolve,
          body: html`<div class="table-wrap"><table class="table"><thead><tr><th>Đề xuất</th><th>Kết quả</th></tr></thead><tbody>
            ${res.results.map((x) => html`<tr><td><div class="bold">${x.title || `#${x.id}`}</div><div class="small muted">${x.code || ''}</div></td>
              <td>${x.ok ? html`${badge(x.final ? 'Đã phê duyệt' : 'Đã duyệt bước', 'green')}${x.on_behalf_name ? html` <span class="small muted">thay mặt ${x.on_behalf_name}</span>` : ''}`
    : html`${badge('Không thực hiện', 'red')} <span class="small">${x.error}</span>`}</td></tr>`)}</tbody></table></div>`,
          footer: html`<button class="btn primary" data-close>Đóng</button>`,
        });
      });
      ctx.setQuery({}, { replace: true });
    });
  }
  const openNew = async (typeId) => {
    let type = null;
    if (typeId) type = await api.get(`/requests/types/${typeId}`).catch(() => null);
    const r = await openRequestForm({ type });
    if (r && r.id) ctx.navigate(`/requests/${r.id}`);
  };
  on(el, 'click', '[data-act=new]', () => openNew());
  if (q.new === '1') { history.replaceState(null, '', link({ new: '', type: '' })); openNew(q.type); }
}

// =====================================================================================================================
// Chi tiết
// =====================================================================================================================
function stepClass(s) {
  return { approved: 'done', pending: 'current', rejected: 'rejected', returned: 'rejected' }[s.status] || '';
}
function progressSteps(steps) {
  return html`<div class="steps">${steps.map((s, i) => html`<div class="step ${stepClass(s)}" title="${STEP_STATUS[s.status] ? STEP_STATUS[s.status][0] : ''}${s.skip_reason ? ` – ${s.skip_reason}` : ''}">
    <span class="n">${s.status === 'approved' ? icon('check', 'sm') : i + 1}</span>
    <span style="${['skipped', 'cancelled'].includes(s.status) ? 'text-decoration:line-through;opacity:.7' : ''}">${s.name}</span></div>`)}</div>`;
}
function approverLine(a) {
  const extra = [
    a.kind === 'forwarded' ? `được ${a.added_by_name || ''} chuyển tiếp` : a.kind === 'added' ? `được ${a.added_by_name || ''} bổ sung` : '',
    a.replaced_from ? `thay ${a.replaced_from_name || ''}` : '',
  ].filter(Boolean).join(', ');
  const delegated = a.acted_by && a.acted_by !== a.user_id;
  return html`<div class="row wrap small" style="padding:3px 0 3px 30px">${avatar(a.user_id, 'sm')}<span class="bold">${a.user_name}</span>
    ${statusBadge(APPR_STATUS, a.status)}${extra ? html`<span class="muted">(${extra})</span>` : ''}
    ${delegated ? html`<span style="color:var(--violet)">${icon('user-check', 'sm')} ${a.acted_by_name} xử lý thay (ủy quyền)</span>` : ''}
    ${a.acted_at && a.status !== 'skipped' ? html`<span class="muted">${fmtDateTime(a.acted_at)}</span>` : ''}</div>
    ${a.note ? html`<div class="small pre" style="padding:0 0 4px 62px">“${a.note}”</div>` : ''}`;
}
/** Tên người duyệt trên phiếu in: “B (thay mặt A)” khi xử lý theo ủy quyền. */
const approverPrintName = (a) => (a.acted_by && a.acted_by !== a.user_id ? `${a.acted_by_name} (thay mặt ${a.user_name})` : a.user_name);
function stepBlock(s) {
  const many = s.approvers.filter((a) => a.kind === 'auto').length > 1;
  return html`<div class="mb"><div class="row wrap"><span class="badge ${s.status === 'pending' ? 'violet' : 'gray'}">${s.step_no}</span><b>${s.name}</b>${statusBadge(STEP_STATUS, s.status)}
      ${s.overdue ? badge('Quá hạn', 'red') : (s.overdue_at && s.status === 'approved' ? badge('Duyệt trễ hạn', 'orange') : '')}
      ${many && s.mode ? html`<span class="small muted">${MODE_SHORT[s.mode] ? `Duyệt ${MODE_SHORT[s.mode]}` : ''}</span>` : ''}
      ${s.condition_text ? html`<span class="small muted">Điều kiện: ${s.condition_text}</span>` : ''}
      ${s.sla_hours ? html`<span class="small ${s.overdue ? 'text-danger' : 'muted'}">· SLA ${fmtSla(s.sla_hours)}${s.due_at ? ` (hạn ${fmtDateTime(s.due_at)})` : ''}</span>` : ''}
      ${s.activated_at && s.status === 'pending' ? html`<span class="small muted">· chờ từ ${relTime(s.activated_at)}</span>` : ''}</div>
    ${s.skip_reason ? html`<div class="small muted" style="padding-left:30px">${s.skip_reason}</div>` : ''}
    ${s.approvers.map(approverLine)}</div>`;
}
function printSheet(x) {
  const meta = store.meta || {};
  const cur = x.steps.filter((s) => s.round === x.round && s.status !== 'skipped');
  const rows = [];
  for (const s of cur) for (const a of s.approvers.filter((y) => y.status !== 'skipped')) rows.push({ s, a });
  const lastApprover = [...rows].reverse().find((r) => r.a.status === 'approved');
  const cell = 'border:1px solid #444;padding:5px 7px;vertical-align:top';
  return html`<div class="print-only" style="color:#000">
    <table style="width:100%;border-collapse:collapse"><tr>
      <td style="text-align:center;width:45%;vertical-align:top">${String(meta.parentOrg || '').toUpperCase()}<br><b>${String(meta.orgName || '').toUpperCase()}</b></td>
      <td style="text-align:center;vertical-align:top"><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><b><u>Độc lập - Tự do - Hạnh phúc</u></b></td></tr></table>
    <h2 style="text-align:center;margin:22px 0 2px">PHIẾU ĐỀ XUẤT</h2>
    <div style="text-align:center;margin-bottom:14px">${x.type_name || ''} — Số: <b>${x.counter_label || x.code || '(chưa gửi)'}</b>${x.counter_label && x.code ? ` (mã ${x.code})` : ''}</div>
    <table style="width:100%;border-collapse:collapse;margin-bottom:12px">
      <tr><td style="${cell};width:32%">Người đề xuất</td><td style="${cell}">${x.requester_name}${x.department_name ? ` – ${x.department_name}` : ''}</td></tr>
      <tr><td style="${cell}">Ngày gửi</td><td style="${cell}">${fmtDateTime(x.submitted_at)}</td></tr>
      <tr><td style="${cell}">Tiêu đề</td><td style="${cell}"><b>${x.title}</b>${x.urgent ? ' (KHẨN)' : ''}</td></tr>
      ${x.fields.map((f) => html`<tr><td style="${cell}">${f.label}</td><td style="${cell}">${fmtValue(f, x.data[f.key])}</td></tr>`)}
    </table>
    <div class="bold" style="margin:10px 0 6px">Ý KIẾN XỬ LÝ, PHÊ DUYỆT</div>
    <table style="width:100%;border-collapse:collapse">
      <tr><th style="${cell}">Bước</th><th style="${cell}">Người duyệt</th><th style="${cell}">Kết quả</th><th style="${cell}">Ý kiến</th><th style="${cell}">Thời gian</th></tr>
      ${rows.length ? rows.map(({ s, a }) => html`<tr><td style="${cell}">${s.step_no}. ${s.name}</td><td style="${cell}">${approverPrintName(a)}</td>
        <td style="${cell}">${(APPR_STATUS[a.status] || [a.status])[0]}</td><td style="${cell}">${a.note || ''}</td><td style="${cell}">${fmtDateTime(a.acted_at)}</td></tr>`)
    : html`<tr><td style="${cell}" colspan="5">Không có bước duyệt</td></tr>`}
    </table>
    <div style="margin-top:8px">Kết quả: <b>${STATUS[x.status] ? STATUS[x.status][0] : x.status}</b>${x.decided_at ? ` lúc ${fmtDateTime(x.decided_at)}` : ''}${x.decided_note ? ` — ${x.decided_note}` : ''}</div>
    <table style="width:100%;margin-top:26px"><tr>
      <td style="text-align:center;width:50%;vertical-align:top"><b>NGƯỜI ĐỀ XUẤT</b><br><i>(Ký, ghi rõ họ tên)</i><br><br><br><br><br>${x.requester_name}</td>
      <td style="text-align:center;vertical-align:top"><b>NGƯỜI PHÊ DUYỆT</b><br><i>(Ký, ghi rõ họ tên)</i><br><br><br><br><br>${lastApprover ? approverPrintName(lastApprover.a) : ''}</td></tr></table>
    <div class="small" style="margin-top:18px">In từ Hệ thống Quản trị – Điều hành lúc ${fmtDateTime(new Date())}</div></div>`;
}

async function detailPage(el, ctx) {
  const x = await api.get(`/requests/${ctx.params.id}`);
  ctx.setTitle(`${reqLabel(x)} – ${x.title}`);
  const p = x.perm;
  const reload = () => ctx.navigate(`/requests/${x.id}`);
  const cur = x.steps.filter((s) => s.round === x.round);
  const old = x.steps.filter((s) => s.round !== x.round);
  const oldRounds = [...new Set(old.map((s) => s.round))];
  const curStep = cur.find((s) => s.id === x.current_step_id);
  const actions = [
    html`<button class="btn ghost" data-star="${x.id}" data-on="${x.starred ? '1' : ''}" title="${x.starred ? 'Bỏ đánh dấu' : 'Đánh dấu sao'}">${starIcon(x.starred)} ${x.starred ? 'Đã đánh dấu' : 'Đánh dấu'}</button>`,
    p.approve ? html`<button class="btn success" data-act="approve">${icon('check', 'sm')} Duyệt</button>
      <button class="btn warning" data-act="return">${icon('undo', 'sm')} Trả lại</button>
      <button class="btn danger" data-act="reject">${icon('x', 'sm')} Từ chối</button>` : '',
    p.edit ? html`<button class="btn" data-act="edit">${icon('edit', 'sm')} Sửa</button>` : '',
    p.submit ? html`<button class="btn primary" data-act="submit">${icon('send', 'sm')} ${x.status === 'returned' ? 'Gửi lại' : 'Gửi duyệt'}</button>` : '',
    x.status !== 'draft' ? html`<button class="btn" data-act="print" title="In phiếu đề xuất">${icon('printer', 'sm')} In phiếu</button>` : '',
    html`<button class="btn ghost" data-act="more">${icon('more')}</button>`,
  ];
  const banner = x.status === 'returned' && x.decided_note ? html`<div class="card card-body mb" style="border-left:4px solid var(--warning)">${icon('undo', 'sm')} <b>Đề xuất bị trả lại để bổ sung:</b> ${x.decided_note}
      ${p.edit ? html`<div class="small muted mt0" style="margin-top:4px">Hãy sửa nội dung rồi bấm “Gửi lại” — đề xuất sẽ được duyệt lại từ bước đầu.</div>` : ''}</div>`
    : x.status === 'rejected' ? html`<div class="card card-body mb" style="border-left:4px solid var(--danger)">${icon('x', 'sm')} <b>Đề xuất bị từ chối</b>${x.decided_note ? html`: ${x.decided_note}` : ''}</div>`
      : x.status === 'approved' ? html`<div class="card card-body mb" style="border-left:4px solid var(--success)">${icon('check', 'sm')} <b>Đề xuất đã được phê duyệt</b> lúc ${fmtDateTime(x.decided_at)}</div>`
        : x.status === 'cancelled' ? html`<div class="card card-body mb" style="border-left:4px solid var(--line-strong)"><b>Đề xuất đã hủy</b>${x.decided_note ? html`: ${x.decided_note}` : ''}</div>`
          : x.status === 'invalidated' ? html`<div class="card card-body mb" style="border-left:4px solid var(--danger)">${icon('x', 'sm')} <b>Đề xuất đã bị vô hiệu hóa</b>
              ${x.invalidated_by_name ? html` bởi ${x.invalidated_by_name}` : ''} lúc ${fmtDateTime(x.invalidated_at)}${x.invalidate_reason ? html`<div class="pre small" style="margin-top:4px">Lý do: ${x.invalidate_reason}</div>` : ''}</div>`
            : p.approve && p.on_behalf_name ? html`<div class="card card-body mb" style="border-left:4px solid var(--violet)">${icon('user-check', 'sm')} Đề xuất đang chờ <b>${p.on_behalf_name}</b> duyệt ở bước “${curStep ? curStep.name : ''}”;
                bạn được ủy quyền duyệt thay. Lịch sử sẽ ghi “${store.me.full_name} (thay mặt ${p.on_behalf_name})”.</div>`
              : p.approve ? html`<div class="card card-body mb" style="border-left:4px solid var(--violet)">${icon('user-check', 'sm')} Đề xuất đang chờ <b>bạn duyệt</b> ở bước “${curStep ? curStep.name : ''}”.</div>` : '';
  const overdueBanner = x.status === 'pending' && x.overdue && curStep ? html`<div class="card card-body mb" style="border-left:4px solid var(--danger)">${icon('alert', 'sm')}
      <b>Bước “${curStep.name}” đã quá hạn xử lý</b>${curStep.due_at ? ` — hạn ${fmtDateTime(curStep.due_at)}` : ''} (SLA ${fmtSla(curStep.sla_hours)}).</div>` : '';
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/requests">Đề xuất – Phê duyệt</a>`,
    title: html`${x.urgent ? html`<span class="text-danger">${icon('flag')}</span> ` : ''}${x.title}`,
    sub: html`${reqLabel(x)}${x.counter_label ? html`, Bộ đếm: <b>${x.counter_label}</b>` : ''}, ${x.type_name || ''}, ${statusBadge(STATUS, x.status)}${x.overdue ? html` ${badge('Quá hạn', 'red')}` : ''}, lập ${relTime(x.created_at)}`, actions,
  })}
  ${overdueBanner}${banner}
  ${cur.length ? html`<div class="card card-body mb">${progressSteps(cur)}</div>` : ''}
  <div class="grid side"><div class="stack">
    <div class="card"><div class="card-head">${icon('file-text', 'sm')}<h3>Nội dung đề xuất</h3></div><div class="card-body">${dataGrid(x.fields, x.data)}</div></div>
    <div class="card"><div class="card-head">${icon('git-merge', 'sm')}<h3>Luồng phê duyệt${x.round > 1 ? ` (vòng ${x.round})` : ''}</h3></div><div class="card-body">
      ${cur.length ? cur.map(stepBlock) : html`<div class="muted small">Đề xuất chưa gửi — luồng duyệt được xác định khi gửi.</div>`}
      ${oldRounds.length ? html`<details class="mt"><summary class="small muted" style="cursor:pointer">Các vòng duyệt trước (${oldRounds.length})</summary>
        ${oldRounds.map((rd) => html`<div class="section-title mb mt">Vòng ${rd}</div>${old.filter((s) => s.round === rd).map(stepBlock)}`)}</details>` : ''}</div></div>
    <div class="card card-body" data-comments></div>
  </div>
  <div class="stack">
    <div class="card card-body"><div class="detail-grid">
      <div class="k">Mã đề xuất</div><div class="bold">${reqLabel(x)}</div>
      <div class="k">Bộ đếm</div><div class="bold">${x.counter_label || html`<span class="muted">${x.counter_enabled ? 'Cấp số khi gửi' : '—'}</span>`}</div>
      <div class="k">Loại đề xuất</div><div>${x.type_name || ''}</div>
      <div class="k">Người đề xuất</div><div>${userCell(x.requester_id)}</div>
      <div class="k">Phòng</div><div>${x.department_name || '—'}</div>
      <div class="k">Ngày lập</div><div>${fmtDateTime(x.created_at)}</div>
      <div class="k">Ngày gửi</div><div>${x.submitted_at ? fmtDateTime(x.submitted_at) : '—'}</div>
      ${x.decided_at ? html`<div class="k">Kết thúc</div><div>${fmtDateTime(x.decided_at)}</div>` : ''}
      <div class="k">Mức độ</div><div>${x.urgent ? badge('Khẩn', 'red') : 'Bình thường'}</div>
      <div class="k">Người theo dõi</div><div>${x.followers.length ? avatars(x.followers, 8) : html`<span class="muted">—</span>`}
        ${p.followers ? html` <button class="btn xs ghost" data-act="followers">${icon('edit', 'sm')}</button>` : ''}</div>
    </div></div>
    <div class="card card-body" data-files></div>
    ${store.hasModule('tasks') && (p.task || (x.tasks || []).length) ? html`<div class="card"><div class="card-head">${icon('check-square', 'sm')}<h3>Công việc thực hiện đề xuất</h3>
      ${p.task ? html`<div class="actions"><button class="btn sm" data-act="task">${icon('plus', 'sm')} Tạo công việc</button></div>` : ''}</div>
      <div class="card-body tight">${(x.tasks || []).length ? html`<div class="list">${x.tasks.map((t) => (t.hidden ? html`<div class="list-item muted small">${t.title}</div>`
    : html`<a class="list-item" href="#/tasks/${t.id}">${avatar(t.assignee_id, 'sm')}<div class="grow"><div class="title">${t.title}</div>
        <div class="small muted">${t.assignee_name || ''}${t.due_date ? `, hạn ${fmtDateTime(t.due_date)}` : ''}</div></div>${statusBadge(TASK_STATUS, t.status)}</a>`))}</div>`
    : html`<div class="muted small" style="padding:8px 16px">Chưa có công việc nào tạo từ đề xuất này</div>`}</div></div>` : ''}
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử xử lý</h3></div><div class="card-body" style="max-height:420px;overflow:auto">${historyTimeline(x.history)}</div></div>
  </div></div></div>
  ${printSheet(x)}`);

  if (x.status !== 'draft') mountComments($('[data-comments]', el), { entity: 'request', entityId: x.id });
  else $('[data-comments]', el).innerHTML = String(html`<div class="small muted">${icon('message', 'sm')} Trao đổi được mở sau khi gửi đề xuất.</div>`);
  mountAttachments($('[data-files]', el), { entity: 'request', entityId: x.id, canUpload: p.attach });

  const act = async (fn, okMsg) => { try { const r = await fn(); if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg, 'success'); reload(); } catch (e) { toastError(e); } };
  on(el, 'click', '[data-star]', (e, b) => toggleStar(b, { withText: true }));
  on(el, 'click', '[data-act=approve]', async () => {
    const r = await formModal({
      title: 'Duyệt đề xuất', size: 'sm', submitText: 'Đồng ý duyệt',
      intro: html`<div class="small muted">Bước “${curStep ? curStep.name : ''}” — ${x.code}: ${x.title}</div>`,
      fields: [{ name: 'note', label: 'Ý kiến (không bắt buộc)', type: 'textarea', rows: 3, full: true }],
      onSubmit: (v) => api.post(`/requests/${x.id}/approve`, v),
    });
    if (r) {
      toast(r.final ? 'Đề xuất đã được phê duyệt' : r.stepDone ? 'Đã duyệt, chuyển bước tiếp theo'
        : r.nextApprover ? 'Đã duyệt — chuyển lượt cho người duyệt kế tiếp trong bước' : 'Đã duyệt — chờ người duyệt khác cùng bước', 'success');
      reload();
    }
  });
  on(el, 'click', '[data-act=reject]', async () => {
    const note = await promptDialog({ title: 'Từ chối đề xuất', label: 'Lý do từ chối', multiline: true, required: true, okText: 'Từ chối' });
    if (note) act(() => api.post(`/requests/${x.id}/reject`, { note }), 'Đã từ chối đề xuất');
  });
  on(el, 'click', '[data-act=return]', async () => {
    const note = await promptDialog({ title: 'Trả lại đề xuất để bổ sung', label: 'Nội dung yêu cầu bổ sung, chỉnh sửa', multiline: true, required: true, okText: 'Trả lại' });
    if (note) act(() => api.post(`/requests/${x.id}/return`, { note }), 'Đã trả lại người đề xuất');
  });
  const forward = async () => {
    const r = await formModal({
      title: 'Chuyển tiếp người duyệt', size: 'sm', submitText: 'Chuyển tiếp',
      intro: html`<div class="small muted">Người được chọn sẽ duyệt thay bạn ở bước “${curStep ? curStep.name : ''}”.</div>`,
      fields: [{ name: 'user_id', label: 'Chuyển cho', type: 'user', required: true, full: true, filter: (u) => u.id !== x.requester_id && u.id !== store.me.id },
        { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2, full: true }],
      onSubmit: (v) => api.post(`/requests/${x.id}/forward`, v),
    });
    if (r) { toast('Đã chuyển tiếp', 'success'); reload(); }
  };
  const addApprovers = async () => {
    const r = await formModal({
      title: 'Bổ sung người duyệt', size: 'sm', submitText: 'Bổ sung',
      intro: html`<div class="small muted">Người được bổ sung cùng duyệt bước “${curStep ? curStep.name : ''}”; bước chỉ hoàn thành khi tất cả đồng ý.</div>`,
      fields: [{ name: 'user_ids', label: 'Người duyệt bổ sung', type: 'users', required: true, filter: (u) => u.id !== x.requester_id },
        { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2, full: true }],
      onSubmit: (v) => api.post(`/requests/${x.id}/add-approvers`, v),
    });
    if (r) { toast('Đã bổ sung người duyệt', 'success'); reload(); }
  };
  const editFollowers = async () => {
    const r = await formModal({
      title: 'Người theo dõi đề xuất', size: 'sm', values: { user_ids: x.followers },
      fields: [{ name: 'user_ids', label: 'Người theo dõi', type: 'users', filter: (u) => u.id !== x.requester_id }],
      onSubmit: (v) => api.put(`/requests/${x.id}/followers`, { user_ids: v.user_ids || [] }),
    });
    if (r) { toast('Đã cập nhật người theo dõi', 'success'); reload(); }
  };
  on(el, 'click', '[data-act=followers]', editFollowers);
  // Tạo công việc từ đề xuất đã duyệt (liên kết hai chiều với module Công việc)
  const createTask = async () => {
    const r = await formModal({
      title: 'Tạo công việc từ đề xuất', size: 'lg', submitText: 'Tạo công việc',
      intro: html`<div class="small muted">Công việc được tạo trong module Công việc, liên kết với đề xuất ${reqLabel(x)}; mở công việc sẽ thấy nguồn là đề xuất này.</div>`,
      values: { title: `[${reqLabel(x)}] ${x.title}`, assignee_id: x.requester_id },
      fields: [
        { name: 'title', label: 'Tên công việc', required: true, full: true },
        { name: 'assignee_id', label: 'Người chủ trì thực hiện', type: 'user', required: true },
        { name: 'due_date', label: 'Hạn hoàn thành', type: 'datetime' },
        { name: 'collaborators', label: 'Người phối hợp', type: 'users' },
        { name: 'description', label: 'Yêu cầu, nội dung', type: 'textarea', rows: 3 },
      ],
      onSubmit: (v) => api.post(`/requests/${x.id}/tasks`, { ...v, collaborators: v.collaborators || [] }),
    });
    if (r) { toast('Đã tạo công việc', 'success'); reload(); }
  };
  on(el, 'click', '[data-act=task]', createTask);
  const invalidate = async () => {
    const reason = await promptDialog({ title: 'Vô hiệu hóa đề xuất đã duyệt', label: 'Lý do vô hiệu hóa (bắt buộc, thông báo cho người đề xuất và người đã duyệt)', multiline: true, required: true, okText: 'Vô hiệu hóa' });
    if (reason) act(() => api.post(`/requests/${x.id}/invalidate`, { reason }), 'Đã vô hiệu hóa đề xuất');
  };
  on(el, 'click', '[data-act=edit]', async () => { if (await openRequestForm({ request: x })) reload(); });
  on(el, 'click', '[data-act=submit]', async () => {
    if (!(await confirmDialog(x.status === 'returned' ? 'Gửi lại đề xuất? Đề xuất sẽ được duyệt lại từ bước đầu.' : 'Gửi đề xuất để phê duyệt?', { okText: 'Gửi' }))) return;
    act(() => api.post(`/requests/${x.id}/submit`), (r) => (r.status === 'approved' ? 'Đề xuất được duyệt tự động' : `Đã gửi đề xuất ${r.code}${r.counter_label ? ` — số ${r.counter_label}` : ''}`));
  });
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    p.approve ? { label: 'Chuyển tiếp người duyệt', icon: 'arrow-right', onClick: forward } : null,
    p.approve ? { label: 'Bổ sung người duyệt', icon: 'users', onClick: addApprovers } : null,
    p.followers ? { label: 'Người theo dõi', icon: 'eye', onClick: editFollowers } : null,
    p.task ? { label: 'Tạo công việc từ đề xuất', icon: 'check-square', onClick: createTask } : null,
    { label: 'Tạo đề xuất tương tự', icon: 'copy', onClick: async () => {
      const t = await api.get(`/requests/types/${x.type_id}`).catch(() => null);
      if (!t || !t.is_active) { toast('Loại đề xuất này đã ngừng sử dụng', 'warning'); return; }
      const r = await openRequestForm({ type: t, copyFrom: x });
      if (r) ctx.navigate(`/requests/${r.id}`);
    } },
    { label: 'Sao chép liên kết', icon: 'link', onClick: () => { navigator.clipboard.writeText(`${location.origin}/#/requests/${x.id}`); toast('Đã sao chép liên kết', 'success'); } },
    p.cancel || p.remove || p.invalidate ? { sep: true } : null,
    p.invalidate ? { label: 'Vô hiệu hóa đề xuất đã duyệt', icon: 'lock', danger: true, onClick: invalidate } : null,
    p.cancel ? { label: 'Hủy đề xuất', icon: 'x', danger: true, onClick: async () => {
      const reason = await promptDialog({ title: 'Hủy đề xuất', label: 'Lý do hủy (không bắt buộc)', multiline: true, okText: 'Hủy đề xuất' });
      if (reason !== null) act(() => api.post(`/requests/${x.id}/cancel`, { reason }), 'Đã hủy đề xuất');
    } } : null,
    p.remove ? { label: 'Xóa đề xuất nháp', icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog('Xóa đề xuất nháp này?', { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/requests/${x.id}`); toast('Đã xóa', 'success'); ctx.navigate('/requests?scope=mine'); } catch (err) { toastError(err); }
    } } : null,
  ]));
}

// =====================================================================================================================
// Quản lý loại đề xuất
// =====================================================================================================================
async function typesPage(el, ctx) {
  ctx.setTitle('Loại đề xuất');
  const meta = await getMeta();
  const manage = meta.canManageTypes;
  const rows = await api.get('/requests/types', { all: manage ? '1' : '' });
  const names = (ids) => (ids || []).map((id) => (store.user(id) || {}).full_name || `#${id}`).join(', ');
  const apprLabel = (s) => {
    switch (s.approver_type) {
      case 'user': return names([s.user_id]) || 'Người cụ thể';
      case 'users': return names(s.user_ids);
      case 'role': { const r = meta.roles.find((x) => x.code === s.role); return `Vai trò: ${r ? r.name : s.role}`; }
      case 'flexible': return `Người đề xuất tự chọn ${s.candidates_all ? 'trong toàn bộ nhân sự' : `trong ${(s.candidates || []).length} người`} (${s.required ? 'bắt buộc' : 'tùy chọn'}, tối đa ${s.max || 1})`;
      default: return meta.approverTypes[s.approver_type] || s.approver_type;
    }
  };
  const multi = (s) => ['users', 'role', 'flexible'].includes(s.approver_type);
  const cats = categoriesOf(rows);
  const cols = manage ? 6 : 5;
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/requests">Đề xuất – Phê duyệt</a>`, title: 'Loại đề xuất',
    sub: manage ? 'Thiết kế biểu mẫu và luồng duyệt cho từng loại đề xuất, nhóm theo danh mục' : 'Danh sách loại đề xuất đang sử dụng',
    actions: manage ? html`<button class="btn" data-act="load-base" title="Nạp 12 loại đề xuất theo cấu hình Base Request đang dùng">${icon('download', 'sm')} Nạp mẫu loại đề xuất theo Base</button>
      <button class="btn" data-act="sla" title="Đánh dấu bước quá hạn và nhắc người duyệt ngay">${icon('clock', 'sm')} Kiểm tra quá hạn</button>
      <button class="btn" data-act="replace" title="Chuyển các lượt duyệt đang chờ của một người (nghỉ việc, chuyển công tác) sang người khác">${icon('users', 'sm')} Thay thế người duyệt</button>
      <a class="btn primary" href="#/requests/types/new">${icon('plus', 'sm')} Thêm loại đề xuất</a>` : '',
  })}
  ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Loại đề xuất</th><th>Biểu mẫu</th><th>Luồng duyệt</th><th class="num">Đã gửi</th><th>Trạng thái</th>${manage ? html`<th></th>` : ''}</tr></thead><tbody>
    ${cats.map((c) => html`<tr><td colspan="${cols}" class="section-title" style="background:transparent">${icon('folder', 'sm')} ${c.name} <span class="muted small">(${c.types.length})</span></td></tr>
    ${c.types.map((t) => html`<tr><td><div class="bold">${t.name}</div><div class="small muted">${t.description || ''}</div>
      ${t.restricted ? html`<div class="small">${icon('lock', 'sm')} Phạm vi sử dụng: ${t.scope_text}${t.can_use ? '' : html` ${badge('Bạn không thuộc phạm vi', 'orange')}`}</div>` : ''}
      ${t.counter_enabled ? html`<div class="small">${badge(`Bộ đếm: ${t.counter_pattern || meta.counterDefault}`, 'blue')} <span class="muted">đã cấp ${t.counter_value || 0}</span></div>` : ''}</td>
      <td class="small">${t.fields.length} trường${t.fields.some((f) => f.required) ? html`<div class="muted">${t.fields.filter((f) => f.required).length} bắt buộc</div>` : ''}
        ${t.attach_label || t.attach_required ? html`<div class="muted">${icon('paperclip', 'sm')} ${t.attach_label || 'Tài liệu'}${t.attach_required ? ' (bắt buộc)' : ''}</div>` : ''}</td>
      <td class="small">${t.steps.map((s, i) => html`<div>${i + 1}. ${s.name} <span class="muted">— ${apprLabel(s)}${multi(s) ? `, ${MODE_SHORT[s.mode] || MODE_SHORT.sequential}` : ''}${s.sla_hours ? `, SLA ${fmtSla(s.sla_hours)}` : ''}${s.condition || s.dept_condition ? ' (có điều kiện)' : ''}</span>
        ${s.note ? html`<span class="text-danger" title="${s.note}">${icon('alert', 'sm')}</span>` : ''}</div>`)}</td>
      <td class="num">${t.request_count}</td><td>${t.is_active ? badge('Đang sử dụng', 'green') : badge('Ngừng sử dụng', 'gray')}</td>
      ${manage ? html`<td class="nowrap"><a class="btn sm" href="#/requests/types/${t.id}">${icon('edit', 'sm')} Thiết kế</a> <button class="btn sm ghost" data-more="${t.id}">${icon('more', 'sm')}</button></td>` : ''}</tr>`)}`)}
  </tbody></table></div>
  ${rows.some((t) => t.steps.some((s) => s.note)) ? html`<p class="small muted mt">${icon('alert', 'sm')} Bước có ghi chú cấu hình cần xác nhận — rê chuột lên biểu tượng để xem, sửa trong trang Thiết kế.</p>` : ''}`
    : html`<div class="card">${empty('Chưa có loại đề xuất', 'send')}</div>`}`);
  const reload = () => ctx.setQuery({}, { replace: true });
  on(el, 'click', '[data-act=load-base]', async () => {
    const r = await formModal({
      title: 'Nạp mẫu loại đề xuất theo Base', size: 'sm', submitText: 'Nạp mẫu',
      intro: html`<div class="small">Thêm 12 loại đề xuất theo cấu hình Base Request đang dùng (Quan trọng, Ban QLDA, Mua sắm VPP, P.BT&PTQĐ, P.HCTH):
        luồng duyệt Quản lý trực tiếp → người duyệt tự chọn → điều kiện theo phòng → Giám đốc, duyệt song song, SLA, bộ đếm số phiếu.
        <div class="muted" style="margin-top:6px">Loại đã có cùng tên được giữ nguyên (không tạo trùng, không ghi đè) — có thể bấm nhiều lần.</div></div>`,
      fields: [{ name: 'deactivate_old', label: 'Loại mẫu cũ', type: 'checkbox', checkLabel: 'Ngừng sử dụng các loại mẫu cũ của bản trước (không xóa; đề xuất đã lập vẫn xem, duyệt bình thường)' }],
      onSubmit: (v) => api.post('/requests/types/load-base', { deactivate_old: !!v.deactivate_old }),
    });
    if (!r) return;
    await new Promise((resolve) => {
      modal({
        title: 'Kết quả nạp mẫu', size: 'sm', onClose: resolve,
        body: html`<div class="detail-grid">
          <div class="k">Đã thêm</div><div>${r.created.length ? r.created.join(', ') : html`<span class="muted">Không có (đã nạp trước đó)</span>`}</div>
          <div class="k">Đã có, giữ nguyên</div><div>${r.skipped.length ? r.skipped.join(', ') : '—'}</div>
          ${r.deactivated.length ? html`<div class="k">Ngừng sử dụng</div><div>${r.deactivated.join(', ')}</div>` : ''}
          ${r.warnings.length ? html`<div class="k">Lưu ý</div><div class="text-danger">${r.warnings.map((w) => html`<div>${w}</div>`)}</div>` : ''}</div>`,
        footer: html`<button class="btn primary" data-close>Đóng</button>`,
      });
    });
    reload();
  });
  on(el, 'click', '[data-act=sla]', async () => {
    try {
      const r = await api.post('/requests/sla/check');
      toast(`Có ${r.overdue} bước đang quá hạn, đánh dấu mới ${r.marked}, đã nhắc ${r.reminded} lượt người duyệt`, 'success');
    } catch (e) { toastError(e); }
  });
  on(el, 'click', '[data-act=replace]', () => replaceApproverDialog());
  on(el, 'click', '[data-more]', (e, b) => {
    const t = rows.find((x) => x.id === Number(b.dataset.more));
    dropdownMenu(b, [
      { label: 'Nhân bản loại đề xuất', icon: 'copy', onClick: () => ctx.navigate(`/requests/types/new?copy=${t.id}`) },
      { label: t.is_active ? 'Ngừng sử dụng' : 'Sử dụng lại', icon: t.is_active ? 'lock' : 'unlock', onClick: async () => {
        try { await api.put(`/requests/types/${t.id}`, { is_active: !t.is_active }); toast('Đã cập nhật', 'success'); reload(); } catch (err) { toastError(err); }
      } },
      { label: 'Xem trước biểu mẫu', icon: 'eye', onClick: () => previewForm(t.name, t.fields) },
      { sep: true },
      { label: 'Xóa loại đề xuất', icon: 'trash', danger: true, onClick: async () => {
        if (!(await confirmDialog(`Xóa loại đề xuất “${t.name}”? Các đề xuất đã lập vẫn được lưu.`, { danger: true, okText: 'Xóa' }))) return;
        try { await api.del(`/requests/types/${t.id}`); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
      } },
    ]);
  });
}

/** Thay thế người duyệt hàng loạt (quản trị phân hệ): xem trước các đề xuất đang chờ, chuyển sang người khác. */
async function replaceApproverDialog() {
  let seq = 0; let lastFrom = null;
  const res = await formModal({
    title: 'Thay thế người duyệt hàng loạt', size: 'lg', submitText: 'Thay thế',
    intro: html`<div class="small muted">Dùng khi nhân sự nghỉ việc, chuyển công tác: mọi lượt duyệt đang chờ hoặc chưa đến lượt của người này trên các đề xuất
      đang chờ duyệt được chuyển cho người thay thế (giữ nguyên thứ tự, chế độ duyệt của bước). Người thay thế đã có trong bước thì bỏ lượt trùng.</div>`,
    fields: [
      { name: 'from_user_id', label: 'Người cần thay thế', type: 'user', required: true },
      { name: 'to_user_id', label: 'Người thay thế', type: 'user', required: true },
      { name: 'include_types', label: 'Cấu hình loại đề xuất', type: 'checkbox', checkLabel: 'Đồng thời thay trong luồng duyệt của các loại đề xuất (người duyệt cố định, danh sách người được chọn)' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      { name: '_preview', type: 'html', html: html`<div data-rpreview class="small muted">Chọn người cần thay thế để xem các đề xuất bị ảnh hưởng.</div>` },
    ],
    onChange: async (v, form) => {
      const box = $('[data-rpreview]', form.container);
      if (!box || !v.from_user_id || v.from_user_id === lastFrom) return;
      lastFrom = v.from_user_id;
      const my = ++seq;
      let p;
      try { p = await api.get('/requests/replace-approver/preview', { from_user_id: v.from_user_id }); } catch (e) { box.textContent = e.message; return; }
      if (my !== seq) return;
      box.innerHTML = String(html`<div class="card card-body"><div class="bold mb">${p.from_name}: ${p.requests.length} đề xuất đang chờ, ${p.rows} lượt duyệt</div>
        ${p.requests.length ? html`<div style="max-height:200px;overflow:auto">${p.requests.map((x) => html`<div>${x.code || ''} ${x.title} <span class="muted">(bước ${x.steps.join(', ')})</span>${x.current ? html` ${badge('Đang chờ', 'violet')}` : ''}</div>`)}</div>` : ''}
        ${p.types.length ? html`<div style="margin-top:6px">Loại đề xuất có cấu hình người này: ${p.types.map((t) => t.name).join(', ')}</div>` : ''}</div>`);
    },
    onSubmit: async (v) => {
      if (Number(v.from_user_id) === Number(v.to_user_id)) throw new Error('Người thay thế phải khác người cần thay thế');
      if (!(await confirmDialog(`Chuyển các lượt duyệt đang chờ của ${nameOfUser(v.from_user_id)} cho ${nameOfUser(v.to_user_id)}?`, { okText: 'Thay thế' }))) return false;
      return api.post('/requests/replace-approver', { from_user_id: v.from_user_id, to_user_id: v.to_user_id, include_types: !!v.include_types, note: v.note || null });
    },
  });
  if (!res) return;
  modal({
    title: 'Kết quả thay thế người duyệt', size: 'sm',
    body: html`<div class="detail-grid"><div class="k">Đề xuất đã chuyển</div><div>${res.requests.length ? res.requests.map((x) => html`<div><a href="#/requests/${x.id}">${x.code || ''} ${x.title}</a></div>`) : '—'}</div>
      ${res.skipped.length ? html`<div class="k">Bỏ qua</div><div>${res.skipped.map((x) => html`<div>${x.code || ''} ${x.title}: ${x.reason}</div>`)}</div>` : ''}
      ${res.types.length ? html`<div class="k">Loại đề xuất đã sửa</div><div>${res.types.join(', ')}</div>` : ''}</div>`,
    footer: html`<button class="btn primary" data-close>Đóng</button>`,
  });
}

/**
 * Trình thiết kế luồng duyệt: các bước, loại người duyệt (quản lý trực tiếp, cố định, vai trò, người đề xuất tự chọn…),
 * chế độ tuần tự/song song, SLA (giờ làm việc), điều kiện theo trường và theo phòng/tổ người đề xuất, ghi chú cấu hình.
 */
function stepsDesigner(host, initial, { getFields, meta }) {
  const MULTI = ['users', 'role', 'flexible'];
  const state = (initial || []).map((s) => ({
    ...s, condition: s.condition ? { ...s.condition } : null,
    dept_condition: s.dept_condition ? { op: s.dept_condition.op || 'in', ids: [...(s.dept_condition.ids || [])] } : null,
    user_ids: [...(s.user_ids || [])], candidates: [...(s.candidates || [])],
    mode: s.mode || (s.approver_type === 'role' ? 'any' : 'sequential'),
  }));
  let pickers = [];
  const sync = () => {
    state.forEach((s, i) => {
      const p = pickers[i];
      if (!p) return;
      if (s.approver_type === 'user') s.user_id = p.getValue();
      else if (s.approver_type === 'users') s.user_ids = p.getValue();
      else if (s.approver_type === 'flexible' && !s.candidates_all) s.candidates = p.getValue();
    });
  };
  const condValue = (s, f) => {
    const c = s.condition;
    if (f && f.type === 'select') return html`<select data-k="cond_value" style="width:auto"><option value="">— Chọn —</option>${(f.options || []).map((o) => html`<option value="${o}" ${String(c.value) === o ? raw('selected') : ''}>${o}</option>`)}</select>`;
    if (f && f.type === 'checkbox') return html`<select data-k="cond_value" style="width:auto"><option value="1" ${c.value === true || c.value === '1' ? raw('selected') : ''}>Có</option><option value="0" ${c.value === false || c.value === '0' ? raw('selected') : ''}>Không</option></select>`;
    const v = c.value === undefined || c.value === null || c.value === '' ? '' : (f && f.type === 'money' ? fmtNum(Number(String(c.value).replace(/[^\d]/g, '')) || 0) : c.value);
    return html`<input data-k="cond_value" value="${v}" placeholder="${f && f.type === 'money' ? 'VD: 50.000.000' : 'Giá trị'}" style="width:160px">`;
  };
  const deptBox = (s) => {
    const dc = s.dept_condition;
    return html`<div class="row wrap small" style="margin-top:6px"><span class="muted">${icon('users', 'sm')} Điều kiện theo phòng/tổ người đề xuất:</span>
        <select data-k="dept_op" style="width:auto"><option value="">Không áp dụng</option>
          ${Object.entries(meta.deptOps || { in: 'thuộc', not_in: 'không thuộc' }).map(([k, l]) => html`<option value="${k}" ${dc && dc.op === k ? raw('selected') : ''}>Người đề xuất ${l}</option>`)}</select>
        ${dc ? html`<span class="muted">(tính cả phòng/tổ trực thuộc)</span>` : ''}</div>
      ${dc ? html`<div class="checks" style="margin:4px 0 0 18px">${store.depts.map((d) => html`<label class="check"><input type="checkbox" data-k="dept_id" value="${d.id}" ${dc.ids.includes(d.id) ? raw('checked') : ''}> ${d.name}</label>`)}</div>` : ''}`;
  };
  function rowHtml(s, i, condFields) {
    const cf = s.condition ? condFields.find((f) => f.key === s.condition.field) : null;
    const ops = cf && (cf.type === 'select' || cf.type === 'checkbox') ? ['=', '!='] : Object.keys(OPS);
    const t = s.approver_type;
    return html`<div class="card card-body mb" data-si="${i}" style="padding:10px 12px">
      <div class="row wrap"><span class="badge blue">Bước ${i + 1}</span>
        <input data-k="name" value="${s.name || ''}" placeholder="Tên bước, VD: Quản lý trực tiếp" style="flex:2;min-width:220px">
        <select data-k="approver_type" style="width:auto">${Object.entries(meta.approverTypes).map(([k, l]) => html`<option value="${k}" ${t === k ? raw('selected') : ''}>${l}</option>`)}</select>
        <div class="ml-auto row"><button type="button" class="btn xs ghost" data-sd-mv="-1" title="Lên">↑</button><button type="button" class="btn xs ghost" data-sd-mv="1" title="Xuống">↓</button>
          <button type="button" class="btn xs ghost" data-sd-del title="Xóa bước">${icon('trash', 'sm')}</button></div></div>
      ${t === 'direct_manager' ? html`<div class="small muted" style="margin-top:6px">Quản lý trực tiếp khai báo ở tài khoản người đề xuất; chưa khai báo → trưởng phòng/tổ.</div>` : ''}
      ${t === 'user' ? html`<div style="margin-top:6px;max-width:460px" data-sp="${i}"></div>` : ''}
      ${t === 'users' ? html`<div class="small muted" style="margin-top:6px">Những người duyệt (thứ tự chọn = thứ tự duyệt khi tuần tự):</div><div data-sp="${i}"></div>` : ''}
      ${t === 'role' ? html`<div style="margin-top:6px"><select data-k="role" style="width:auto"><option value="">— Chọn vai trò —</option>${meta.roles.map((r) => html`<option value="${r.code}" ${s.role === r.code ? raw('selected') : ''}>${r.name}</option>`)}</select></div>` : ''}
      ${t === 'flexible' ? html`<div class="row wrap small" style="margin-top:6px">
          <label class="check"><input type="checkbox" data-k="candidates_all" ${s.candidates_all ? raw('checked') : ''}> Cho chọn trong toàn bộ nhân sự</label>
          <label class="check"><input type="checkbox" data-k="required" ${s.required ? raw('checked') : ''}> Bắt buộc chọn (bỏ chọn: tùy chọn — không chọn thì bỏ qua bước)</label>
          <label>Chọn tối đa <input type="number" data-k="max" min="1" max="20" value="${s.max || 1}" style="width:70px"> người</label></div>
        ${s.candidates_all ? '' : html`<div class="small muted" style="margin-top:4px">Danh sách người để người đề xuất lựa chọn:</div><div data-sp="${i}"></div>`}` : ''}
      <div class="row wrap small" style="margin-top:6px">
        ${MULTI.includes(t) ? html`<span class="muted">Khi có nhiều người duyệt:</span><select data-k="mode" style="width:auto">${Object.entries(meta.stepModes || {}).map(([k, l]) => html`<option value="${k}" ${s.mode === k ? raw('selected') : ''}>${l}</option>`)}</select>` : ''}
        <span class="muted">${icon('clock', 'sm')} SLA</span><input data-k="sla_hours" type="number" min="0" step="0.5" value="${s.sla_hours || ''}" placeholder="—" style="width:80px">
        <span class="muted">giờ làm việc (để trống: không giới hạn)</span></div>
      <div class="row wrap small" style="margin-top:6px"><span class="muted">${icon('filter', 'sm')} Điều kiện theo trường:</span>
        <select data-k="cond_field" style="width:auto"><option value="">Luôn áp dụng</option>
          ${condFields.map((f) => html`<option value="${f.key}" ${s.condition && s.condition.field === f.key ? raw('selected') : ''}>Khi “${f.label}”</option>`)}
          ${s.condition && s.condition.field && !cf ? html`<option value="${s.condition.field}" selected>${s.condition.field} (không còn trong biểu mẫu)</option>` : ''}</select>
        ${s.condition && s.condition.field ? html`<select data-k="cond_op" style="width:auto">${ops.map((o) => html`<option value="${o}" ${s.condition.op === o ? raw('selected') : ''}>${OPS[o]}</option>`)}</select>${condValue(s, cf)}` : ''}</div>
      ${deptBox(s)}
      <div class="row wrap small" style="margin-top:6px"><span class="muted">${icon('message', 'sm')} Ghi chú cấu hình:</span>
        <input data-k="note" value="${s.note || ''}" placeholder="VD: cần Phòng HCTH xác nhận" style="flex:1;min-width:220px"></div></div>`;
  }
  function render() {
    sync();
    const condFields = getFields().filter((f) => COND_TYPES.includes(f.type) && f.key && f.label);
    host.innerHTML = String(html`${state.length ? state.map((s, i) => rowHtml(s, i, condFields)) : html`<div class="muted small mb">Chưa có bước duyệt.</div>`}
      <button type="button" class="btn sm" data-sd-add>${icon('plus', 'sm')} Thêm bước duyệt</button>`);
    pickers = [];
    state.forEach((s, i) => {
      const h = $(`[data-sp="${i}"]`, host);
      if (!h) return;
      if (s.approver_type === 'user') pickers[i] = userPicker(h, { value: s.user_id, placeholder: 'Chọn người duyệt…' });
      else if (s.approver_type === 'users') pickers[i] = userPicker(h, { multi: true, value: s.user_ids, placeholder: 'Chọn những người duyệt…' });
      else if (s.approver_type === 'flexible') pickers[i] = userPicker(h, { multi: true, value: s.candidates, placeholder: 'Thêm người vào danh sách lựa chọn…' });
    });
  }
  const idxOf = (t) => Number(t.closest('[data-si]').dataset.si);
  host.addEventListener('input', (e) => {
    const k = e.target.dataset.k; if (!k || !e.target.closest('[data-si]')) return;
    const s = state[idxOf(e.target)];
    if (k === 'name') s.name = e.target.value;
    else if (k === 'note') s.note = e.target.value;
    else if (k === 'sla_hours') s.sla_hours = e.target.value;
    else if (k === 'max') s.max = e.target.value;
    else if (k === 'cond_value' && s.condition) s.condition.value = e.target.value;
  });
  host.addEventListener('change', (e) => {
    const k = e.target.dataset.k; if (!k || !e.target.closest('[data-si]')) return;
    const s = state[idxOf(e.target)];
    if (k === 'approver_type') {
      // Lưu giá trị ô chọn người theo loại cũ, rồi bỏ các ô cũ để không đọc nhầm sang loại mới
      sync(); pickers = [];
      s.approver_type = e.target.value;
      if (s.approver_type === 'role') s.mode = 'any';
      else if (s.mode === 'any' && s.approver_type !== 'flexible') s.mode = s.approver_type === 'users' ? 'parallel' : 'sequential';
      render();
    } else if (k === 'role') s.role = e.target.value;
    else if (k === 'mode') s.mode = e.target.value;
    else if (k === 'required') s.required = e.target.checked;
    else if (k === 'candidates_all') { sync(); pickers = []; s.candidates_all = e.target.checked; render(); }
    else if (k === 'max') s.max = e.target.value;
    else if (k === 'sla_hours') s.sla_hours = e.target.value;
    else if (k === 'dept_op') {
      s.dept_condition = e.target.value ? { op: e.target.value, ids: s.dept_condition ? s.dept_condition.ids : [] } : null;
      render();
    } else if (k === 'dept_id' && s.dept_condition) {
      const id = Number(e.target.value);
      s.dept_condition.ids = e.target.checked ? [...new Set([...s.dept_condition.ids, id])] : s.dept_condition.ids.filter((x) => x !== id);
    } else if (k === 'cond_field') {
      const f = getFields().find((x) => x.key === e.target.value);
      s.condition = e.target.value ? { field: e.target.value, op: f && (f.type === 'number' || f.type === 'money') ? '>' : '=', value: f && f.type === 'checkbox' ? '1' : '' } : null;
      render();
    } else if (k === 'cond_op' && s.condition) s.condition.op = e.target.value;
    else if (k === 'cond_value' && s.condition) s.condition.value = e.target.value;
  });
  on(host, 'click', '[data-sd-add]', () => {
    sync(); state.push({ name: '', approver_type: 'direct_manager', mode: 'sequential', condition: null, dept_condition: null, user_ids: [], candidates: [] });
    render(); const ins = $$('[data-k=name]', host); if (ins.length) ins[ins.length - 1].focus();
  });
  on(host, 'click', '[data-sd-mv]', (e, b) => {
    sync(); const i = idxOf(b); const j = i + Number(b.dataset.sdMv);
    if (j < 0 || j >= state.length) return;
    [state[i], state[j]] = [state[j], state[i]]; render();
  });
  on(host, 'click', '[data-sd-del]', (e, b) => { sync(); state.splice(idxOf(b), 1); render(); });
  render();
  return {
    refresh: render,
    getSteps: () => {
      sync();
      return state.map((s) => {
        const o = { name: String(s.name || '').trim(), approver_type: s.approver_type, mode: s.mode || 'sequential' };
        if (s.key) o.key = s.key;
        if (s.approver_type === 'user') o.user_id = s.user_id;
        if (s.approver_type === 'users') o.user_ids = s.user_ids || [];
        if (s.approver_type === 'role') o.role = s.role;
        if (s.approver_type === 'flexible') {
          o.candidates_all = !!s.candidates_all;
          if (!o.candidates_all) o.candidates = s.candidates || [];
          o.required = !!s.required;
          o.max = Number(s.max) || 1;
        }
        const sla = String(s.sla_hours ?? '').trim().replace(',', '.');
        if (sla !== '' && Number(sla) > 0) o.sla_hours = Number(sla);
        if (s.condition && s.condition.field) {
          const f = getFields().find((x) => x.key === s.condition.field);
          let v = s.condition.value;
          if (f && f.type === 'money') v = Number(String(v).replace(/[^\d]/g, ''));
          else if (f && f.type === 'number') v = Number(String(v).replace(',', '.'));
          else if (f && f.type === 'checkbox') v = v === true || v === '1';
          o.condition = { field: s.condition.field, op: s.condition.op, value: v };
        }
        if (s.dept_condition) o.dept_condition = { op: s.dept_condition.op, ids: [...s.dept_condition.ids] };
        if (s.note && String(s.note).trim()) o.note = String(s.note).trim();
        return o;
      });
    },
  };
}

/** Kiểm tra cấu hình bước trước khi lưu — trả về thông báo lỗi hoặc null. */
function checkSteps(st) {
  for (let i = 0; i < st.length; i++) {
    const s = st[i]; const n = `Bước ${i + 1}${s.name ? ` “${s.name}”` : ''}`;
    if (!s.name) return `${n}: cần nhập tên bước`;
    if (s.approver_type === 'user' && !s.user_id) return `${n}: cần chọn người duyệt`;
    if (s.approver_type === 'users' && !(s.user_ids || []).length) return `${n}: cần chọn ít nhất một người duyệt`;
    if (s.approver_type === 'role' && !s.role) return `${n}: cần chọn vai trò`;
    if (s.approver_type === 'flexible') {
      if (!s.candidates_all && !(s.candidates || []).length) return `${n}: cần chọn danh sách người để người đề xuất lựa chọn (hoặc chọn “toàn bộ nhân sự”)`;
      if (!(s.max >= 1 && s.max <= 20)) return `${n}: số người chọn tối đa từ 1 đến 20`;
    }
    if (s.dept_condition && !s.dept_condition.ids.length) return `${n}: điều kiện theo phòng/tổ cần chọn ít nhất một phòng/tổ`;
    if (s.sla_hours !== undefined && !(s.sla_hours > 0 && s.sla_hours <= 2000)) return `${n}: SLA phải từ 0 đến 2000 giờ`;
  }
  return null;
}

async function typeEditPage(el, ctx) {
  const meta = await getMeta();
  if (!meta.canManageTypes) { el.innerHTML = String(html`<div class="card">${empty('Bạn không có quyền quản lý loại đề xuất', 'lock')}</div>`); return; }
  const isNew = ctx.params.id === 'new';
  let t = {
    name: '', group_name: '', description: '', is_active: 1, fields: [], default_followers: [],
    steps: [{ name: 'Quản lý trực tiếp', approver_type: 'direct_manager' }, { name: 'Giám đốc phê duyệt', approver_type: 'director' }],
    counter_enabled: 0, counter_pattern: '', counter_start: 1, counter_value: 0, attach_label: '', attach_required: 0,
  };
  if (!isNew) t = await api.get(`/requests/types/${ctx.params.id}`);
  else if (ctx.query.copy) { const c = await api.get(`/requests/types/${ctx.query.copy}`); t = { ...c, id: undefined, name: `${c.name} (bản sao)`, counter_value: 0 }; }
  const all = await api.get('/requests/types', { all: '1' });
  const groups = [...new Set(all.map((x) => x.group_name).filter(Boolean))];
  ctx.setTitle(isNew ? 'Thêm loại đề xuất' : `Thiết kế: ${t.name}`);
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/requests">Đề xuất – Phê duyệt</a> › <a href="#/requests/types">Loại đề xuất</a>`,
    title: isNew ? 'Thêm loại đề xuất' : `Thiết kế loại đề xuất: ${t.name}`,
    sub: 'Thiết kế biểu mẫu nhập liệu, luồng phê duyệt nhiều bước, bộ đếm số phiếu',
    actions: html`<button class="btn" data-act="preview">${icon('eye', 'sm')} Xem trước biểu mẫu</button>
      <a class="btn" href="#/requests/types">Hủy</a><button class="btn primary" data-act="save">${icon('check', 'sm')} Lưu</button>`,
  })}
  <div class="stack">
    <div class="card"><div class="card-head">${icon('settings', 'sm')}<h3>Thông tin chung</h3></div><div class="card-body" data-general></div></div>
    <div class="card"><div class="card-head">${icon('file-text', 'sm')}<h3>Biểu mẫu nhập liệu</h3></div><div class="card-body">
      <div class="small muted mb">Ngoài các trường dưới đây, mọi đề xuất luôn có Tiêu đề, Mức độ khẩn, Người theo dõi và Tài liệu đính kèm.</div><div data-fields></div></div></div>
    <div class="card"><div class="card-head">${icon('git-merge', 'sm')}<h3>Luồng phê duyệt</h3></div><div class="card-body">
      <div class="small muted mb">Các bước thực hiện lần lượt. Khi gửi, hệ thống xác định người duyệt từng bước: bỏ bước có điều kiện không thỏa
        (theo giá trị trường hoặc theo phòng/tổ người đề xuất), bỏ người duyệt trùng người đề xuất, bỏ bước trùng người duyệt bước liền trước;
        bước “người đề xuất tự chọn” tùy chọn mà không chọn ai thì bỏ qua; bước tự động không xác định được người duyệt thì chuyển Giám đốc.
        Bước có nhiều người duyệt: tuần tự (lần lượt), song song (cùng nhận, phải đồng ý hết) hoặc một người bất kỳ. SLA tính theo giờ làm việc;
        quá SLA hệ thống đánh dấu quá hạn và nhắc người duyệt.</div>
      <div data-steps></div></div></div>
  </div>`);
  const general = renderFields($('[data-general]', el), [
    { name: 'name', label: 'Tên loại đề xuất', required: true, maxlength: 200 },
    { name: 'group_name', label: 'Danh mục', placeholder: 'VD: Ban QLDA, P.HCTH, Quan trọng' },
    { name: 'description', label: 'Mô tả, hướng dẫn', type: 'textarea', rows: 2 },
    { name: 'default_followers', label: 'Người theo dõi mặc định', type: 'users' },
    { name: 'is_active', label: 'Trạng thái', type: 'checkbox', checkLabel: 'Đang sử dụng (cho phép lập đề xuất)' },
    { type: 'section', label: 'Bộ đếm số phiếu' },
    { name: 'counter_enabled', label: 'Bộ đếm', type: 'checkbox', checkLabel: 'Cấp số phiếu khi gửi đề xuất' },
    { name: 'counter_pattern', label: 'Mẫu số phiếu', placeholder: meta.counterDefault, maxlength: 100,
      help: 'Dùng {counter} (số thứ tự), {day}, {month}, {year} (ngày gửi). VD: {counter}/{day}-{month}-{year} → 35/30-11-2026' },
    { name: 'counter_start', label: 'Số bắt đầu', type: 'number', min: 1,
      help: `Số cấp tiếp theo = số lớn hơn giữa (số đã cấp gần nhất + 1) và số bắt đầu. Đã cấp gần nhất: ${t.counter_value || 0}` },
    { type: 'section', label: 'Tài liệu đính kèm' },
    { name: 'attach_label', label: 'Nhãn mục tài liệu đính kèm', placeholder: 'VD: Văn bản, File danh sách VPP', maxlength: 200 },
    { name: 'attach_required', label: 'Bắt buộc', type: 'checkbox', checkLabel: 'Bắt buộc có tệp đính kèm khi gửi' },
    { type: 'section', label: 'Phạm vi sử dụng' },
    { type: 'html', html: html`<div class="small muted">Để trống cả ba mục: mọi người được lập đề xuất loại này. Chọn ít nhất một mục: chỉ người thuộc danh sách người,
      hoặc thuộc phòng/tổ đã chọn (kể cả phòng/tổ trực thuộc), hoặc có vai trò đã chọn mới được lập đề xuất.</div>` },
    { name: 'allow_users', label: 'Người được sử dụng', type: 'users' },
    { name: 'allow_depts', label: 'Phòng/tổ được sử dụng', type: 'checks', options: store.depts.map((d) => ({ value: d.id, label: d.name })) },
    { name: 'allow_roles', label: 'Vai trò được sử dụng', type: 'checks', options: (meta.roles || []).filter((r) => r.code !== 'admin').map((r) => ({ value: r.code, label: r.name })) },
  ], {
    ...t, is_active: !!t.is_active, counter_enabled: !!t.counter_enabled, attach_required: !!t.attach_required,
    counter_pattern: t.counter_pattern || '', counter_start: t.counter_start || 1, attach_label: t.attach_label || '',
    allow_users: t.allow_users || [], allow_depts: t.allow_depts || [], allow_roles: t.allow_roles || [],
  });
  const gi = $('[name=group_name]', el);
  if (gi) {
    gi.setAttribute('list', 'req-groups');
    gi.insertAdjacentHTML('afterend', String(html`<datalist id="req-groups">${groups.map((g) => html`<option value="${g}">`)}</datalist>`));
  }
  let steps = null;
  const fd = fieldDesigner($('[data-fields]', el), t.fields, { onChange: () => steps && steps.refresh() });
  steps = stepsDesigner($('[data-steps]', el), t.steps, { getFields: fd.getFields, meta });
  on(el, 'click', '[data-act=preview]', () => previewForm(general.getValues().name, fd.getFields()));
  on(el, 'click', '[data-act=save]', async (e, b) => {
    const g = general.validate();
    if (!g) { toast('Vui lòng nhập tên loại đề xuất', 'warning'); return; }
    const err = fd.validate();
    if (err) { toast(err, 'warning'); return; }
    const st = steps.getSteps();
    if (!st.length) { toast('Luồng duyệt cần ít nhất một bước', 'warning'); return; }
    const bad = checkSteps(st);
    if (bad) { toast(bad, 'warning'); return; }
    if (g.counter_pattern && !g.counter_pattern.includes('{counter}')) { toast('Mẫu số phiếu phải chứa {counter}', 'warning'); return; }
    const body = {
      ...g, is_active: !!g.is_active, counter_enabled: !!g.counter_enabled, attach_required: !!g.attach_required,
      counter_start: Number(g.counter_start) || 1, fields: fd.getFields(), steps: st,
      allow_users: g.allow_users || [], allow_depts: (g.allow_depts || []).map(Number), allow_roles: g.allow_roles || [],
    };
    b.disabled = true;
    try {
      if (isNew) await api.post('/requests/types', body); else await api.put(`/requests/types/${t.id}`, body);
      toast('Đã lưu loại đề xuất', 'success');
      ctx.navigate('/requests/types');
    } catch (err2) { toastError(err2); b.disabled = false; }
  });
}

// =====================================================================================================================
// Thống kê
// =====================================================================================================================
async function reportPage(el, ctx) {
  ctx.setTitle('Thống kê đề xuất');
  const meta = await getMeta();
  const from = ctx.query.from || `${todayStr().slice(0, 4)}-01-01`;
  const to = ctx.query.to || todayStr();
  const dept = ctx.query.department_id || '';
  const [d, sla] = await Promise.all([
    api.get('/requests/report', { from, to, department_id: dept }),
    api.get('/requests/report/sla', { from, to, department_id: dept }).catch(() => null),
  ]);
  const T = d.totals;
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const rateCell = (r) => (r === null || r === undefined ? html`<span class="muted">—</span>`
    : html`<div style="min-width:120px">${progressBar(r, r >= 90 ? 'green' : r >= 70 ? '' : 'red')}<div class="small ${r < 70 ? 'text-danger' : 'muted'}">${fmtNum(r, 1)}%</div></div>`);
  const slaHtml = sla ? html`<div class="card mt"><div class="card-head">${icon('clock', 'sm')}<h3>Tỷ lệ duyệt đúng hạn theo SLA</h3>
      <div class="actions"><button class="btn sm" data-act="sla-csv-type">${icon('download', 'sm')} CSV theo loại</button><button class="btn sm" data-act="sla-csv-appr">${icon('download', 'sm')} CSV theo người duyệt</button></div></div>
    <div class="card-body">
      <div class="small muted mb">Chỉ tính các bước có cấu hình SLA: bước đúng hạn khi có kết quả (duyệt, từ chối, trả lại) trước hạn xử lý.
        Toàn kỳ: ${sla.totals.on_time} đúng hạn, ${sla.totals.late} trễ hạn${sla.totals.rate !== null ? `, tỷ lệ ${fmtNum(sla.totals.rate, 1)}%` : ''}, ${sla.totals.pending_overdue} bước đang quá hạn.</div>
      ${sla.by_type.length ? html`<div class="table-wrap mb"><table class="table"><thead><tr><th>Loại đề xuất</th><th class="num">Bước có SLA</th><th class="num">Đúng hạn</th><th class="num">Trễ hạn</th>
        <th>Tỷ lệ đúng hạn</th><th class="num">Đang chờ</th><th class="num">Đang quá hạn</th></tr></thead><tbody>
        ${sla.by_type.map((r) => html`<tr><td class="bold">${r.type_name}</td><td class="num">${r.sla_steps}</td><td class="num">${r.on_time}</td><td class="num ${r.late ? 'text-danger' : ''}">${r.late}</td>
          <td>${rateCell(r.rate)}</td><td class="num">${r.pending}</td><td class="num ${r.pending_overdue ? 'text-danger bold' : ''}">${r.pending_overdue}</td></tr>`)}</tbody></table></div>`
    : html`<div class="muted small mb">Chưa có loại đề xuất nào cấu hình SLA trong kỳ.</div>`}
      ${sla.by_approver.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Người duyệt</th><th class="num">Lượt đã xử lý</th><th class="num">Có SLA</th>
        <th class="num">Đúng hạn</th><th class="num">Trễ hạn</th><th>Tỷ lệ đúng hạn</th><th class="num">Ủy quyền xử lý thay</th><th class="num">Phản hồi TB</th><th class="num">Đang chờ</th><th class="num">Đang quá hạn</th></tr></thead><tbody>
        ${sla.by_approver.map((r) => html`<tr><td>${userCell(r.user_id)}</td><td class="num">${r.actions}</td><td class="num">${r.sla_actions}</td><td class="num">${r.on_time}</td>
          <td class="num ${r.late ? 'text-danger' : ''}">${r.late}</td><td>${rateCell(r.rate)}</td><td class="num">${r.delegated || ''}</td>
          <td class="num nowrap">${fmtHours(r.avg_hours)}</td><td class="num">${r.pending}</td><td class="num ${r.pending_overdue ? 'text-danger bold' : ''}">${r.pending_overdue}</td></tr>`)}</tbody></table></div>` : ''}
      <p class="small muted mt">Theo người duyệt: tính cho người được giao lượt duyệt; lượt do người được ủy quyền xử lý thay vẫn tính cho người giao. Thời gian phản hồi tính từ khi bước bắt đầu đến khi xử lý.</p>
    </div></div>` : '';
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/requests">Đề xuất – Phê duyệt</a>`, title: 'Thống kê đề xuất',
    sub: meta.canViewAll ? 'Toàn cơ quan' : (store.me.managedDeptIds.length ? 'Các đề xuất của phòng bạn quản lý và đề xuất bạn liên quan' : 'Các đề xuất bạn liên quan'),
    actions: html`<button class="btn" data-act="csv">${icon('download', 'sm')} Xuất Excel (CSV)</button><button class="btn" data-act="print">${icon('printer', 'sm')} In</button>`,
  })}
  <div class="filters"><label>Từ <input type="date" value="${from}" data-f="from"></label><label>Đến <input type="date" value="${to}" data-f="to"></label>
    ${meta.canViewAll || store.me.managedDeptIds.length > 1 ? html`<select data-f="department_id"><option value="">Mọi phòng</option>${store.depts.map((x) => html`<option value="${x.id}" ${String(x.id) === dept ? raw('selected') : ''}>${x.name}</option>`)}</select>` : ''}</div>
  <div class="grid c4 mb">
    <div class="card stat"><div class="ic">${icon('send')}</div><div><div class="val">${T.total}</div><div class="lbl">Tổng số đề xuất đã gửi</div></div></div>
    <div class="card stat tone-violet"><div class="ic">${icon('clock')}</div><div><div class="val">${T.pending}</div><div class="lbl">Đang chờ duyệt</div></div></div>
    <div class="card stat tone-green"><div class="ic">${icon('check')}</div><div><div class="val">${T.approved}</div><div class="lbl">Đã duyệt (${pct(T.approved, T.total)}%)</div></div></div>
    <div class="card stat tone-red"><div class="ic">${icon('x')}</div><div><div class="val">${T.rejected + T.returned}</div><div class="lbl">Từ chối ${T.rejected}, Trả lại ${T.returned}</div></div></div></div>
  ${d.by_type.length ? html`<div class="table-wrap mb"><table class="table"><thead><tr><th>Loại đề xuất</th><th class="num">Tổng</th><th class="num">Chờ duyệt</th><th class="num">Đã duyệt</th><th class="num">Từ chối</th>
    <th class="num">Trả lại</th><th class="num">Đã hủy</th><th>Tỷ lệ duyệt</th><th class="num">TG xử lý TB</th></tr></thead><tbody>
    ${d.by_type.map((r) => html`<tr class="clickable" data-type="${r.type_id}"><td class="bold">${r.type_name}</td><td class="num">${r.total}</td><td class="num">${r.pending}</td><td class="num">${r.approved}</td>
      <td class="num">${r.rejected}</td><td class="num">${r.returned}</td><td class="num">${r.cancelled}</td>
      <td style="min-width:140px">${progressBar(pct(r.approved, r.total), 'green')}<div class="small muted">${pct(r.approved, r.total)}%</div></td><td class="num nowrap">${fmtHours(r.avg_hours)}</td></tr>`)}
  </tbody></table></div>
  <div class="card"><div class="card-head">${icon('pie-chart', 'sm')}<h3>Theo trạng thái</h3></div><div class="card-body">
    ${Object.entries(STATUS).filter(([k]) => k !== 'draft').map(([k, [l, c]]) => html`<div class="bar-row"><span>${badge(l, c)}</span>${progressBar(pct(T[k], T.total), c === 'red' ? 'red' : c === 'green' ? 'green' : '')}<span class="num">${T[k]}</span></div>`)}</div></div>`
    : html`<div class="card">${empty('Chưa có đề xuất nào trong kỳ', 'bar-chart')}</div>`}
  <p class="small muted mt">Thời gian xử lý trung bình tính từ lúc gửi đến khi có kết quả (đã duyệt / từ chối), gồm cả ngày nghỉ.</p>
  ${slaHtml}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-act=csv]', () => download(`/api/requests/report${qs({ from, to, department_id: dept, format: 'csv' })}`));
  on(el, 'click', '[data-act=sla-csv-type]', () => download(`/api/requests/report/sla${qs({ from, to, department_id: dept, format: 'csv' })}`));
  on(el, 'click', '[data-act=sla-csv-appr]', () => download(`/api/requests/report/sla${qs({ from, to, department_id: dept, format: 'csv', by: 'approver' })}`));
  on(el, 'click', '[data-act=print]', () => window.print());
  const listScope = meta.canViewAll ? 'all' : (store.me.managedDeptIds.length ? 'dept' : 'mine');
  on(el, 'click', '[data-type]', (e, t) => ctx.navigate(`/requests${qs({ scope: listScope, type_id: t.dataset.type, from, to })}`));
}

export default {
  routes: [
    { path: '/requests', render: listPage },
    { path: '/requests/report', render: reportPage },
    { path: '/requests/types', render: typesPage },
    { path: '/requests/types/:id', render: typeEditPage },
    { path: '/requests/:id', render: detailPage },
  ],
};
