// Giao diện module QUY TRÌNH (tương đương Base Workflow): danh sách phiếu theo thẻ Tất cả / Đang xử lý / Hoàn thành / Thất bại / Quá hạn,
// danh sách quy trình theo phòng, Kanban theo bước (kéo thả = chuyển bước / hoàn thành / thất bại), chi tiết phiếu (trường nhóm theo bước,
// chuyển bước có kiểm tra trường bắt buộc, trả về, giao lại, hoàn thành, hủy, thất bại, mở lại, chuyển tiếp), thống kê,
// thiết kế quy trình (trường theo bước đầu vào/đầu ra, lý do thất bại, chuyển tiếp, bộ đếm, theo dõi bước, phòng được tạo/xem),
// nhập phiếu hàng loạt từ CSV.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, avatar, avatars, userCell, badge, statusBadge, fmtDate, fmtDateTime, relTime, daysLeft, pageHead, tabs, empty,
  modal, formModal, confirmDialog, promptDialog, toast, toastError, renderFields, userPicker, textToHtml, download, qs,
  dropdownMenu, progressBar, fmtNum, unaccent,
} from '../core/ui.js';
import { mountAttachments, mountComments, historyTimeline, fileLink } from '../core/components.js';

export const JOB_STATUS = { active: ['Đang xử lý', 'blue'], done: ['Hoàn thành', 'green'], failed: ['Thất bại', 'red'], cancelled: ['Đã hủy', 'gray'] };
const VISIT_RESULT = {
  forward: ['Chuyển bước', 'blue'], back: ['Trả về', 'orange'], complete: ['Hoàn thành', 'green'], cancel: ['Hủy phiếu', 'gray'],
  reassign: ['Giao lại', 'violet'], fail: ['Thất bại', 'red'],
};
const OTHER = 'Khác';
const P = 'd__';
const MONEY = ['currency', 'money'];
const SELECTS = ['select', 'select_multi'];
const safeColor = (c) => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : '#1d64d8');
const uid = () => Math.random().toString(36).slice(2, 10);
/** Ngày hiện tại theo giờ máy (YYYY-MM-DD). */
const localYmd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

let metaCache = null;
async function getMeta() { if (!metaCache) metaCache = await api.get('/workflow/meta'); return metaCache; }

// =====================================================================================================================
// Trường dữ liệu: hiển thị, biểu mẫu, thu thập giá trị
// =====================================================================================================================
const fmtMoney = (n) => (n === null || n === undefined || n === '' ? '' : `${fmtNum(n)} đồng`);
function fmtHours(h) {
  if (h === null || h === undefined) return '—';
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} phút`;
  if (h < 24) return `${fmtNum(h, 1)} giờ`;
  return `${fmtNum(h / 24, 1)} ngày`;
}
function slugKey(label) {
  let k = unaccent(label).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  if (!k) k = 'truong';
  if (/^\d/.test(k)) k = `f_${k}`.slice(0, 40);
  if (['title', 'description', 'followers', 'file_ids', 'urgent'].includes(k)) k = `${k}_1`;
  return k;
}
/** Tên bước kèm số thứ tự — bỏ số thứ tự nếu tên bước đã có mã số (VD “7.1.1 Tổ Pháp chế…” theo Base). */
const stepTitle = (s) => (s ? (/^\d/.test(s.name || '') ? s.name : `${s.step_no}. ${s.name}`) : '');
const startStepOf = (t) => (t.start_step_key && (t.steps || []).find((s) => s.step_key === t.start_step_key)) || (t.steps || [])[0] || null;
const generalFields = (fields) => (fields || []).filter((f) => !f.stage_key);
const stepFields = (fields, key, io) => (fields || []).filter((f) => f.stage_key === key && (!io || f.io === io));
function isEmptyVal(f, v, fm) {
  if (f.type === 'file') { const ids = Array.isArray(v) ? v : []; return !ids.some((id) => (fm ? fm[id] : true)); }
  return v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) || (f.type === 'checkbox' && !v);
}

function fieldValue(f, v, fm = {}) {
  if (f.type === 'checkbox') return v ? html`${icon('check', 'sm')} Có` : html`<span class="muted">Không</span>`;
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return html`<span class="muted">—</span>`;
  switch (f.type) {
    case 'money': case 'currency': return html`<b>${fmtMoney(v)}</b>`;
    case 'int': case 'float': case 'number': return fmtNum(v, 4);
    case 'date': return fmtDate(v);
    case 'datetime': return fmtDateTime(v);
    case 'user': return userCell(v);
    case 'users': return html`${(Array.isArray(v) ? v : [v]).map((id) => html`<div>${userCell(id)}</div>`)}`;
    case 'select_multi': return html`${(Array.isArray(v) ? v : [v]).map((x) => html`<span class="badge gray" style="margin:0 4px 4px 0">${x}</span>`)}`;
    case 'file': {
      const list = (Array.isArray(v) ? v : []).map((id) => fm[id]).filter(Boolean);
      return list.length ? html`<div class="files-list">${list.map(fileLink)}</div>` : html`<span class="muted">— (tệp đã bị xóa)</span>`;
    }
    case 'textarea': case 'richtext': return html`<div class="pre">${textToHtml(String(v))}</div>`;
    default: return String(v);
  }
}
/** Lưới hiển thị (chỉ đọc) — trường tiêu đề nhóm thành dòng tiêu đề. */
function fieldsGrid(fields, data, fm, { highlight = new Set() } = {}) {
  if (!fields.length) return html`<div class="muted small">Không có trường dữ liệu</div>`;
  return html`<div class="detail-grid">${fields.map((f) => (f.type === 'title'
    ? html`<div class="section-title" style="grid-column:1/-1">${f.label}</div>`
    : html`<div class="k">${f.label}${f.required ? html` <span class="text-danger">*</span>` : ''}${f.io === 'input' ? html` <span class="badge cyan" title="Đầu vào: cần có khi phiếu vào bước">vào</span>` : ''}</div>
      <div class="${highlight.has(f.key) ? 'text-danger' : ''}">${highlight.has(f.key) ? html`${icon('alert', 'sm')} Chưa nhập` : fieldValue(f, (data || {})[f.key], fm)}</div>`))}</div>`;
}
/** Định nghĩa trường → trường của renderFields/formModal. */
function toForm(fields, data = {}, fm = {}) {
  return (fields || []).map((f) => {
    if (f.type === 'title') return { type: 'section', label: f.label };
    const base = { name: P + f.key, label: f.label, required: !!f.required, help: f.help || '' };
    switch (f.type) {
      case 'textarea': return { ...base, type: 'textarea', rows: 3, full: true };
      case 'richtext': return { ...base, type: 'textarea', rows: 8, full: true };
      case 'int': return { ...base, type: 'number', step: 1 };
      case 'float': case 'number': return { ...base, type: 'number', step: 'any' };
      case 'money': case 'currency': return { ...base, type: 'text', placeholder: 'VD: 50.000.000', help: f.help || 'Đơn vị: đồng' };
      case 'date': return { ...base, type: 'date' };
      case 'datetime': return { ...base, type: 'datetime' };
      case 'select': return { ...base, type: 'select', options: (f.options || []).map((o) => ({ value: o, label: o })) };
      case 'select_multi': return { ...base, type: 'checks', options: (f.options || []).map((o) => ({ value: o, label: o })) };
      case 'checkbox': return { ...base, type: 'checkbox', checkLabel: f.help || 'Có', help: '' };
      case 'user': return { ...base, type: 'user' };
      case 'users': return { ...base, type: 'users' };
      case 'file': return { ...base, type: 'files', initial: (Array.isArray(data[f.key]) ? data[f.key] : []).map((id) => fm[id]).filter(Boolean) };
      default: return { ...base, type: 'text' };
    }
  });
}
function toValues(fields, data = {}) {
  const out = {};
  for (const f of fields || []) {
    if (f.type === 'title' || f.type === 'file') continue;
    const v = data[f.key];
    out[P + f.key] = MONEY.includes(f.type) && v !== null && v !== undefined && v !== '' ? fmtNum(v) : v;
  }
  return out;
}
/** Lấy dữ liệu từ giá trị biểu mẫu (chỉ các trường có trên biểu mẫu). */
function collect(vals, fields) {
  const out = {};
  for (const f of fields || []) {
    if (f.type === 'title') continue;
    if (!Object.prototype.hasOwnProperty.call(vals, P + f.key)) continue;
    let v = vals[P + f.key];
    if (MONEY.includes(f.type)) { const s = String(v ?? '').replace(/[^\d]/g, ''); v = s ? Number(s) : null; }
    else if (['int', 'float', 'number'].includes(f.type)) v = v === null || v === undefined || v === '' ? null : Number(v);
    else if (f.type === 'select') v = v || null;
    out[f.key] = v;
  }
  return out;
}
function bindMoney(container, fields) {
  for (const f of fields || []) {
    if (!MONEY.includes(f.type)) continue;
    const inp = $(`[name="${P}${f.key}"]`, container);
    if (!inp || inp.dataset.money) continue;
    inp.dataset.money = '1';
    inp.setAttribute('inputmode', 'numeric');
    inp.addEventListener('blur', () => { const s = inp.value.replace(/[^\d]/g, ''); inp.value = s ? fmtNum(Number(s)) : ''; });
  }
}
/** Nhóm trường bắt buộc còn thiếu trước khi rời bước cur để vào target (giống kiểm tra phía máy chủ). */
function missingGroups(j, cur, target) {
  const groups = [];
  const req = (list) => list.filter((f) => f.type !== 'title' && f.required && isEmptyVal(f, j.data[f.key], j.files_meta));
  const push = (title, list) => { if (list.length) groups.push({ title, fields: list }); };
  push('Thông tin chung', req(generalFields(j.fields)));
  if (cur) push(`Bước “${cur.name}” — đầu ra`, req(stepFields(j.fields, cur.step_key, 'output')));
  if (target) push(`Bước “${target.name}” — đầu vào`, req(stepFields(j.fields, target.step_key, 'input')));
  return groups;
}
function missingBox(groups, title = 'Còn thiếu trường bắt buộc') {
  if (!groups.length) return '';
  return html`<div class="card card-body mb small" style="border-left:4px solid #d97706"><b>${icon('alert', 'sm')} ${title}</b>
    ${groups.map((g) => html`<div style="margin-top:4px"><span class="muted">${g.title}:</span> ${g.fields.map((f) => f.label).join(', ')}</div>`)}</div>`;
}

function dueText(j) {
  if (!j.step_due_at || j.status !== 'active') return html`<span class="muted">—</span>`;
  const dl = daysLeft(j.step_due_at);
  if (j.overdue) return html`<span class="text-danger bold">${icon('alert', 'sm')} ${fmtDate(j.step_due_at)} (quá ${-dl || 0} ngày)</span>`;
  if (dl !== null && dl <= 1) return html`<span class="text-warning bold">${fmtDate(j.step_due_at)}</span>`;
  return html`<span>${fmtDate(j.step_due_at)}</span>`;
}
function jobStatus(j) {
  if (j.overdue) return html`${statusBadge(JOB_STATUS, j.status)} ${badge('Quá hạn bước', 'red')}`;
  return statusBadge(JOB_STATUS, j.status);
}
const jobNo = (j) => `${j.counter_no ? `Số ${j.counter_no}, ` : ''}${j.code}`;

// =====================================================================================================================
// Tạo phiếu & các hộp thoại xử lý
// =====================================================================================================================
function groupByDept(list) {
  const groups = [];
  for (const t of list) {
    const name = t.department_name || 'Quy trình khác';
    let g = groups.find((x) => x.name === name);
    if (!g) { g = { name, items: [] }; groups.push(g); }
    g.items.push(t);
  }
  return groups;
}
async function chooseTemplate() {
  const list = (await api.get('/workflow/templates', { lite: '1' })).filter((t) => t.can_create);
  if (!list.length) { toast('Bạn chưa được tạo phiếu theo quy trình nào', 'warning'); return null; }
  return new Promise((resolve) => {
    let picked = null;
    const m = modal({
      title: 'Chọn quy trình để tạo phiếu', size: 'lg', closeOnBackdrop: true,
      body: html`${groupByDept(list).map((g) => html`<div class="section-title mb">${g.name}</div><div class="grid c2 mb">${g.items.map((t) => html`<a href="#" class="card card-body" data-tpl="${t.id}" style="color:inherit;text-decoration:none;border-left:4px solid ${safeColor(t.color)}">
        <div class="bold">${t.name}</div><div class="small muted">${t.steps.length} bước, ${t.field_count} trường</div></a>`)}</div>`)}`,
      footer: html`<button class="btn" data-close>Đóng</button>`,
      onClose: () => resolve(picked),
    });
    on(m.el, 'click', '[data-tpl]', (e, a) => { e.preventDefault(); picked = list.find((t) => t.id === Number(a.dataset.tpl)); m.close(); });
  });
}

/** Hộp thoại tạo phiếu theo quy trình. Trả về { id, code } hoặc null. */
export async function openJobForm({ template } = {}) {
  if (!template) { template = await chooseTemplate(); if (!template) return null; }
  if (!template.fields) template = await api.get(`/workflow/templates/${template.id}`);
  if (template.can_create === false) { toast('Bạn không thuộc phòng được tạo phiếu theo quy trình này', 'warning'); return null; }
  const start = startStepOf(template);
  const general = generalFields(template.fields);
  const inputs = start ? stepFields(template.fields, start.step_key, 'input') : [];
  const all = [...general, ...inputs];
  const r = await formModal({
    title: `Tạo phiếu: ${template.name}`, size: 'lg', submitText: 'Tạo phiếu',
    intro: html`<div class="small muted">${textToHtml(template.description || '')}</div>
      <div class="small" style="margin-top:4px">Bắt đầu tại bước <b>${start ? `${stepTitle(start)}` : ''}</b>, ${template.steps.length} bước${template.counter_enabled ? html`, ${badge('Có bộ đếm số phiếu', 'violet')}` : ''}</div>`,
    values: { followers: template.default_followers || [] },
    fields: [
      { name: 'title', label: 'Tiêu đề phiếu', required: true, full: true, placeholder: 'VD: Hộ ông Nguyễn Văn A – 12 Bình Quới (hoặc nội dung hồ sơ / việc cần xử lý)' },
      { name: 'urgent', label: 'Mức độ', type: 'checkbox', checkLabel: 'Khẩn' },
      ...(general.length ? [{ type: 'section', label: 'Thông tin chung' }, ...toForm(general)] : []),
      ...(inputs.length ? [{ type: 'section', label: `Đầu vào bước ${stepTitle(start)}` }, ...toForm(inputs)] : []),
      { name: 'description', label: 'Mô tả, ghi chú', type: 'textarea', rows: 3 },
      { type: 'section', label: 'Xử lý' },
      { name: 'assignee_id', label: `Người xử lý bước ${start ? `“${start.name}”` : ''}`, type: 'user', placeholder: 'Để trống = theo cấu hình quy trình', help: 'Không chọn: hệ thống giao theo người phụ trách mặc định của bước' },
      { name: 'followers', label: 'Người theo dõi', type: 'users' },
      { name: 'file_ids', label: 'Tài liệu đính kèm khác', type: 'files' },
    ],
    onChange: (v, form) => bindMoney(form.container, all),
    onSubmit: (v) => api.post('/workflow/jobs', {
      template_id: template.id, title: v.title, urgent: !!v.urgent, description: v.description, assignee_id: v.assignee_id || undefined,
      followers: v.followers || [], file_ids: v.file_ids || [], data: collect(v, all),
    }),
  });
  if (r) toast(`Đã tạo phiếu ${r.code}${r.counter_no ? ` (số ${r.counter_no})` : ''}`, 'success');
  return r;
}

async function forwardDialog(j, target = null) {
  target = target || j.next_step;
  if (!target) { toast('Phiếu đang ở bước cuối — hãy chọn “Hoàn thành”', 'warning'); return null; }
  const cur = j.current_step;
  const miss = missingGroups(j, cur, target);
  const missGeneral = generalFields(j.fields).filter((f) => f.type !== 'title' && f.required && isEmptyVal(f, j.data[f.key], j.files_meta));
  const missCur = cur ? stepFields(j.fields, cur.step_key, 'output').filter((f) => f.type !== 'title' && f.required && isEmptyVal(f, j.data[f.key], j.files_meta)) : [];
  const inputs = stepFields(j.fields, target.step_key, 'input');
  const shown = [...missGeneral, ...missCur, ...inputs];
  const jump = j.next_step && target.id !== j.next_step.id;
  return formModal({
    title: jump ? 'Chuyển vượt bước' : 'Chuyển bước tiếp theo', size: shown.length ? 'lg' : 'sm', submitText: 'Chuyển bước',
    intro: html`<div class="small">${cur ? cur.name : ''} ${icon('arrow-right', 'sm')} <b>${stepTitle(target)}</b>
      ${target.duration_days ? html`<span class="muted"> (thời hạn ${target.duration_days} ngày làm việc)</span>` : ''}</div>
      ${miss.length ? html`<div class="small text-warning" style="margin-top:6px">${icon('alert', 'sm')} Cần nhập đủ các trường bắt buộc dưới đây trước khi chuyển bước.</div>` : ''}`,
    values: { assignee_id: target.default_assignee_id, ...toValues(shown, j.data) },
    fields: [
      ...(missGeneral.length ? [{ type: 'section', label: 'Thông tin chung còn thiếu' }, ...toForm(missGeneral, j.data, j.files_meta)] : []),
      ...(missCur.length ? [{ type: 'section', label: `Đầu ra bước ${stepTitle(cur)} còn thiếu` }, ...toForm(missCur, j.data, j.files_meta)] : []),
      ...(inputs.length ? [{ type: 'section', label: `Đầu vào bước ${stepTitle(target)}` }, ...toForm(inputs, j.data, j.files_meta)] : []),
      ...(shown.length ? [{ type: 'section', label: 'Chuyển bước' }] : []),
      { name: 'assignee_id', label: 'Người xử lý bước tiếp theo', type: 'user', required: true, full: true, help: 'Mặc định theo cấu hình quy trình, có thể chọn người khác' },
      { name: 'note', label: 'Ghi chú / kết quả xử lý bước hiện tại', type: 'textarea', rows: 3, full: true },
    ],
    onChange: (v, form) => bindMoney(form.container, shown),
    onSubmit: (v) => api.post(`/workflow/jobs/${j.id}/forward`, {
      assignee_id: v.assignee_id, note: v.note, to_step_id: target.id, data: shown.length ? collect(v, shown) : undefined,
    }),
  });
}
async function jumpDialog(j) {
  const list = (j.later_steps || []).filter((s) => !j.next_step || s.id !== j.next_step.id);
  if (!list.length) { toast('Không có bước nào để chuyển vượt', 'warning'); return null; }
  const r = await formModal({
    title: 'Chuyển vượt bước', size: 'sm', submitText: 'Tiếp tục',
    intro: html`<div class="small muted">Dành cho quản lý quy trình (VD đưa hồ sơ vướng mắc về lại bước đang thực hiện). Các bước bị vượt qua không kiểm tra trường bắt buộc.</div>`,
    fields: [{ name: 'to', label: 'Chuyển đến bước', type: 'select', numeric: true, required: true, full: true, options: list.map((s) => ({ value: s.id, label: `${stepTitle(s)}` })) }],
  });
  if (!r) return null;
  const target = list.find((s) => s.id === Number(r.to));
  return forwardDialog(j, { ...target, duration_days: null });
}
async function backDialog(j, toStepId) {
  if (!j.prev_steps || !j.prev_steps.length) { toast('Phiếu đang ở bước đầu tiên', 'warning'); return null; }
  return formModal({
    title: 'Trả về bước trước', size: 'sm', submitText: 'Trả về',
    values: { to_step_id: toStepId || j.prev_steps[0].id },
    fields: [
      { name: 'to_step_id', label: 'Trả về bước', type: 'select', numeric: true, required: true, full: true,
        options: j.prev_steps.map((s) => ({ value: s.id, label: `${stepTitle(s)}${s.default_assignee_id ? ` — ${(store.user(s.default_assignee_id) || {}).full_name || ''}` : ''}` })) },
      { name: 'note', label: 'Lý do trả về, nội dung cần bổ sung', type: 'textarea', rows: 3, required: true, full: true },
    ],
    onSubmit: (v) => api.post(`/workflow/jobs/${j.id}/back`, v),
  });
}
async function completeDialog(j) {
  const cur = j.current_step;
  const missGeneral = generalFields(j.fields).filter((f) => f.type !== 'title' && f.required && isEmptyVal(f, j.data[f.key], j.files_meta));
  const missCur = cur ? stepFields(j.fields, cur.step_key).filter((f) => f.type !== 'title' && f.required && f.io === 'output' && isEmptyVal(f, j.data[f.key], j.files_meta)) : [];
  const shown = [...missGeneral, ...missCur];
  return formModal({
    title: 'Hoàn thành phiếu', size: shown.length ? 'lg' : 'sm', submitText: 'Hoàn thành',
    intro: html`<div class="small muted">Kết thúc phiếu ${j.code} tại bước “${cur ? cur.name : ''}”. Người tạo phiếu và người theo dõi sẽ nhận thông báo.</div>`,
    values: toValues(shown, j.data),
    fields: [
      ...(shown.length ? [{ type: 'section', label: 'Trường bắt buộc còn thiếu' }, ...toForm(shown, j.data, j.files_meta), { type: 'section', label: 'Kết quả' }] : []),
      { name: 'note', label: 'Kết quả xử lý (VD: số văn bản phát hành, số chứng từ chi…)', type: 'textarea', rows: 3, full: true },
    ],
    onChange: (v, form) => bindMoney(form.container, shown),
    onSubmit: (v) => api.post(`/workflow/jobs/${j.id}/complete`, { note: v.note, data: shown.length ? collect(v, shown) : undefined }),
  });
}
async function failDialog(j) {
  const reasons = j.template.fail_reasons || [];
  return formModal({
    title: 'Đánh dấu thất bại', size: 'sm', submitText: 'Đánh dấu thất bại',
    intro: html`<div class="small muted">Khác với Hủy: phiếu “Thất bại” được thống kê theo lý do và có thể mở lại khi có chỉ đạo xử lý tiếp.</div>`,
    fields: [
      reasons.length
        ? { name: 'reason', label: 'Lý do thất bại', type: 'select', required: true, full: true, options: [...reasons, OTHER].map((x) => ({ value: x, label: x })) }
        : { name: 'reason', label: 'Lý do thất bại', required: true, full: true, maxlength: 300 },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 3, full: true, validate: (v, vals) => (vals.reason === OTHER && !v ? 'Lý do “Khác”: cần ghi rõ nội dung' : '') },
    ],
    onSubmit: (v) => api.post(`/workflow/jobs/${j.id}/fail`, v),
  });
}
async function reopenDialog(j) {
  return formModal({
    title: 'Mở lại phiếu', size: 'sm', submitText: 'Mở lại',
    intro: html`<div class="small muted">Phiếu ${JOB_STATUS[j.status][0].toLowerCase()} sẽ tiếp tục xử lý tại bước “${j.current_step ? j.current_step.name : ''}”.</div>`,
    values: { assignee_id: j.assignee_id },
    fields: [
      { name: 'assignee_id', label: 'Người xử lý', type: 'user', required: true, full: true },
      { name: 'note', label: 'Lý do mở lại / chỉ đạo xử lý', type: 'textarea', rows: 3, full: true },
    ],
    onSubmit: (v) => api.post(`/workflow/jobs/${j.id}/reopen`, v),
  });
}
async function transferDialog(j) {
  const list = j.template.forwards || [];
  if (!list.length) { toast('Quy trình chưa cấu hình chuyển tiếp', 'warning'); return null; }
  return formModal({
    title: 'Chuyển tiếp sang quy trình khác', size: 'sm', submitText: 'Chuyển tiếp',
    intro: html`<div class="small muted">Tạo phiếu mới ở quy trình đích; các trường cùng mã hoặc cùng tên được sao chép sang (kể cả tệp). Hai phiếu được liên kết với nhau.</div>`,
    values: { template_id: list[0].id, title: j.title },
    fields: [
      { name: 'template_id', label: 'Quy trình đích', type: 'select', numeric: true, required: true, full: true, options: list.map((t) => ({ value: t.id, label: t.name })) },
      { name: 'title', label: 'Tiêu đề phiếu mới', required: true, full: true },
      { name: 'assignee_id', label: 'Người xử lý bước đầu', type: 'user', full: true, placeholder: 'Để trống = theo cấu hình quy trình đích' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2, full: true },
    ],
    onSubmit: (v) => api.post(`/workflow/jobs/${j.id}/transfer`, { ...v, assignee_id: v.assignee_id || undefined }),
  });
}

// =====================================================================================================================
// Trang chính: thẻ trạng thái + danh sách quy trình theo phòng
// =====================================================================================================================
function jobRow(j, showTemplate = true) {
  return html`<tr class="clickable" data-jid="${j.id}">
    <td><div class="bold">${j.urgent ? html`<span class="text-danger">${icon('flag', 'sm')}</span> ` : ''}${j.title}</div>
      <div class="small muted">${jobNo(j)}${showTemplate ? `, ${j.template_name}` : ''}${j.comment_count ? html`, ${icon('message', 'sm')} ${j.comment_count}` : ''}</div>
      ${(j.tags || []).length ? html`<div class="row wrap" style="gap:4px;margin-top:3px">${j.tags.map((t) => badge(t, 'cyan'))}</div>` : ''}</td>
    <td class="small">${j.status === 'active' ? html`${j.step_name} <span class="muted">(${j.step_no}/${j.step_total})</span><div class="muted">từ ${relTime(j.step_started_at)}</div>`
    : html`<span class="muted">${j.step_name || ''}</span>${j.status === 'failed' && j.fail_reason ? html`<div class="text-danger">${j.fail_reason}</div>` : ''}`}</td>
    <td>${j.status === 'active' ? userCell(j.assignee_id) : html`<span class="muted">—</span>`}${j.on_behalf_of ? html`<div class="small" style="color:var(--violet)">${icon('user-check', 'sm')} Bạn xử lý thay (ủy quyền)</div>` : ''}</td>
    <td class="small nowrap">${dueText(j)}</td>
    <td class="small">${userCell(j.created_by)}<div class="muted">${fmtDate(j.created_at)}</div></td>
    <td>${jobStatus(j)}${j.archived_at ? html` ${badge('Đã lưu trữ', 'gray')}` : ''}</td></tr>`;
}
function jobTable(rows, showTemplate = true) {
  if (!rows.length) return html`<div class="card">${empty('Không có phiếu nào', 'workflow')}</div>`;
  return html`<div class="table-wrap"><table class="table"><thead><tr><th>Phiếu</th><th>Bước hiện tại</th><th>Người xử lý</th><th>Hạn bước</th><th>Người tạo</th><th>Trạng thái</th></tr></thead>
    <tbody>${rows.map((j) => jobRow(j, showTemplate))}</tbody></table></div>`;
}
const TABS = [['all', 'Tất cả'], ['active', 'Đang xử lý'], ['done', 'Hoàn thành'], ['failed', 'Thất bại'], ['overdue', 'Quá hạn'], ['archived', 'Lưu trữ']];

async function seedBase(after) {
  if (!(await confirmDialog('Nạp 13 quy trình theo cấu hình Base Workflow (BT&PTQĐ, HCTH, KH-TC)?\nQuy trình đã có cùng tên sẽ được bỏ qua, không ghi đè.', { okText: 'Nạp mẫu' }))) return;
  try {
    const r = await api.post('/workflow/templates/seed-base');
    toast(`Đã nạp ${r.created.length} quy trình mới${r.skipped.length ? `, bỏ qua ${r.skipped.length} quy trình đã có` : ''}`, 'success', 6000);
    if (after) after();
  } catch (e) { toastError(e); }
}

async function homePage(el, ctx) {
  ctx.setTitle('Quy trình');
  const q = ctx.query;
  const meta = await getMeta();
  const scope = q.scope !== undefined ? q.scope : 'mine';
  const tab = q.tab || (q.overdue === '1' ? 'overdue' : (scope === 'mine' ? 'active' : 'all'));
  const filter = { scope, tab, template_id: q.template_id, q: q.q, tag: q.tag };
  const [counts, tpls, rows, tagList] = await Promise.all([
    api.get('/workflow/counts', { scope, template_id: q.template_id, q: q.q, tag: q.tag }),
    api.get('/workflow/templates', { all: meta.canManageTemplates ? '1' : '', lite: '1' }),
    api.get('/workflow/jobs', filter),
    api.get('/workflow/tags').catch(() => []),
  ]);
  const me = store.me;
  const hasTeam = (me.directReportIds || []).length || (me.managedDeptIds || []).length;
  const scopes = [
    ['mine', `Được giao cho tôi (${counts.mine} đang xử lý)`], ['created', 'Tôi tạo'], ['follow', 'Tôi theo dõi'], ['handled', 'Tôi đã xử lý'],
    hasTeam ? ['team', 'Nhân viên của tôi'] : null, ['visible', 'Tất cả phiếu tôi được xem'],
  ].filter(Boolean);
  const link = (patch) => `#/workflow${qs({ ...q, ...patch })}`;
  const canImport = tpls.some((t) => t.can_import);
  el.innerHTML = String(html`${pageHead({
    title: 'Quy trình', sub: 'Xử lý hồ sơ, công việc theo quy trình nhiều bước — rõ người, rõ bước, rõ thời hạn',
    actions: html`<a class="btn" href="#/workflow/stats">${icon('bar-chart', 'sm')} Thống kê người xử lý</a>
      ${meta.canManageTemplates || canImport ? html`<button class="btn" data-act="admin">${icon('settings', 'sm')} Quản trị quy trình</button>` : ''}
      <button class="btn primary" data-act="new">${icon('plus', 'sm')} Tạo phiếu</button>`,
  })}
  <details class="card mb" ${q.tpl === '0' ? '' : raw('open')} data-tpls><summary class="card-head" style="cursor:pointer">${icon('layers', 'sm')}<h3>Danh sách quy trình (${tpls.length})</h3></summary>
    <div class="card-body">${tpls.length ? groupByDept(tpls).map((g) => html`<div class="section-title mb">${g.name}</div><div class="grid c3 mb">${g.items.map((t) => html`<div class="card card-body" style="border-left:4px solid ${safeColor(t.color)};padding:10px 12px">
      <div class="row"><div style="min-width:0;flex:1"><a class="bold" href="#/workflow/templates/${t.id}">${t.name}</a>
        <div class="small muted">${t.steps.length} bước, ${t.field_count} trường${t.counter_enabled ? ', có bộ đếm' : ''}</div></div>${t.is_active ? '' : badge('Ngừng sử dụng', 'gray')}</div>
      <div class="row wrap small" style="margin:6px 0">${badge(`${t.active_count} đang xử lý`, 'blue')}${t.overdue_count ? badge(`${t.overdue_count} quá hạn`, 'red') : ''}
        ${t.failed_count ? badge(`${t.failed_count} thất bại`, 'orange') : ''}${t.my_count ? badge(`${t.my_count} chờ tôi`, 'violet') : ''}<span class="muted">${t.done_count} hoàn thành</span></div>
      <div class="row wrap"><a class="btn xs" href="#/workflow/templates/${t.id}">${icon('columns', 'sm')} Bảng theo bước</a>
        ${t.can_create ? html`<button class="btn xs" data-new="${t.id}">${icon('plus', 'sm')} Tạo phiếu</button>` : ''}
        ${meta.canManageTemplates ? html`<a class="btn xs ghost" href="#/workflow/design/${t.id}" title="Thiết kế">${icon('edit', 'sm')}</a>` : ''}</div></div>`)}</div>`)
    : html`${empty('Chưa có quy trình nào', 'workflow')}${meta.canManageTemplates ? html`<div class="row" style="justify-content:center"><button class="btn primary" data-act="seed">${icon('download', 'sm')} Nạp mẫu quy trình theo Base</button></div>` : ''}`}</div></details>
  ${tabs(TABS.map(([k, l]) => ({ key: k, label: l, count: counts.tabs[k], href: link({ tab: k }) })), tab)}
  <div class="filters">
    <select data-f="scope">${scopes.map(([k, l]) => html`<option value="${k}" ${scope === k ? raw('selected') : ''}>${l}</option>`)}</select>
    <input type="search" placeholder="Tìm mã phiếu, số phiếu, tiêu đề, nội dung…" value="${q.q || ''}" data-f="q">
    <select data-f="template_id"><option value="">Mọi quy trình</option>${tpls.map((t) => html`<option value="${t.id}" ${String(t.id) === q.template_id ? raw('selected') : ''}>${t.name}</option>`)}</select>
    ${tagList.length || q.tag ? html`<select data-f="tag"><option value="">Mọi nhãn</option>${tagList.map((t) => html`<option value="${t.tag}" ${t.tag === q.tag ? raw('selected') : ''}>${t.tag} (${t.count})</option>`)}</select>` : ''}
    <div class="ml-auto row"><span class="small muted">${rows.length} phiếu</span><button class="btn sm" data-act="csv">${icon('download', 'sm')} CSV</button></div></div>
  ${jobTable(rows)}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  $('[data-tpls]', el).addEventListener('toggle', (e) => history.replaceState(null, '', link({ tpl: e.target.open ? '' : '0' })));
  on(el, 'click', '[data-jid]', (e, t) => ctx.navigate(`/workflow/jobs/${t.dataset.jid}`));
  on(el, 'click', '[data-act=csv]', () => download(`/api/workflow/jobs${qs({ ...filter, format: 'csv' })}`));
  const refresh = () => ctx.setQuery({}, { replace: true });
  on(el, 'click', '[data-act=seed]', () => seedBase(refresh));
  on(el, 'click', '[data-act=admin]', (e, b) => dropdownMenu(b, [
    meta.canManageTemplates ? { label: 'Thiết kế quy trình mới', icon: 'plus', href: '#/workflow/design' } : null,
    meta.canManageTemplates ? { label: 'Nạp mẫu quy trình theo Base', icon: 'download', onClick: () => seedBase(refresh) } : null,
    canImport ? { label: 'Nhập phiếu hàng loạt từ CSV', icon: 'upload', href: '#/workflow/import' } : null,
  ]));
  const openNew = async (tid) => {
    const template = tid ? tpls.find((t) => t.id === Number(tid)) : null;
    const r = await openJobForm({ template });
    if (r && r.id) ctx.navigate(`/workflow/jobs/${r.id}`);
  };
  on(el, 'click', '[data-act=new]', () => openNew());
  on(el, 'click', '[data-new]', (e, b) => openNew(b.dataset.new));
  if (q.new === '1') { history.replaceState(null, '', link({ new: '', template: '' })); openNew(q.template); }
}

// =====================================================================================================================
// Bảng theo quy trình: Kanban / danh sách / thống kê
// =====================================================================================================================
function kcard(j, me, canManage) {
  const drag = j.status === 'active' && (j.assignee_id === me || canManage);
  return html`<div class="kcard ${j.overdue ? 'overdue' : ''}" ${drag ? raw('draggable="true"') : ''} data-jid="${j.id}" data-step="${j.current_step_id}">
    <div class="small muted">${jobNo(j)}${j.urgent ? html`, <span class="text-danger">Khẩn</span>` : ''}</div><div class="kt">${j.title}</div>
    ${j.status === 'failed' && j.fail_reason ? html`<div class="small text-danger">${j.fail_reason}</div>` : ''}
    <div class="km">${avatar(j.assignee_id, 'sm')}${j.status === 'active' && j.step_due_at ? html`<span class="${j.overdue ? 'text-danger bold' : ''}">${icon('clock', 'sm')} ${fmtDate(j.step_due_at)}</span>` : ''}
      ${j.status === 'done' ? html`<span>${icon('check', 'sm')} ${fmtDate(j.completed_at)}</span>` : ''}${j.status === 'failed' ? html`<span>${icon('x', 'sm')} ${fmtDate(j.failed_at)}</span>` : ''}
      ${j.comment_count ? html`<span>${icon('message', 'sm')} ${j.comment_count}</span>` : ''}</div></div>`;
}

async function boardPage(el, ctx) {
  const tid = ctx.params.id;
  const meta = await getMeta();
  const t = await api.get(`/workflow/templates/${tid}`);
  ctx.setTitle(t.name);
  const view = ctx.query.view || 'kanban';
  const me = store.me.id;
  const head = pageHead({
    crumbs: html`<a href="#/workflow">Quy trình</a>`, title: t.name,
    sub: html`${t.department_name || ''}${t.is_active ? '' : html`, ${badge('Ngừng sử dụng', 'gray')}`}, ${t.steps.length} bước, ${t.field_count} trường${t.counter_enabled ? `, bộ đếm: số tiếp theo ${t.counter_next}` : ''}`,
    actions: html`<div class="btn-group"><button class="btn sm ${view === 'kanban' ? 'active' : ''}" data-view="kanban">${icon('columns', 'sm')} Kanban</button>
      <button class="btn sm ${view === 'list' ? 'active' : ''}" data-view="list">${icon('list', 'sm')} Danh sách</button>
      <button class="btn sm ${view === 'stats' ? 'active' : ''}" data-view="stats">${icon('bar-chart', 'sm')} Thống kê</button></div>
      ${t.can_import ? html`<a class="btn" href="#/workflow/import?template_id=${t.id}">${icon('upload', 'sm')} Nhập CSV</a>` : ''}
      ${t.can_manage_jobs ? html`<button class="btn" data-act="archive-bulk" title="Lưu trữ các phiếu đã kết thúc trước một ngày">${icon('archive', 'sm')} Lưu trữ phiếu</button>` : ''}
      ${meta.canManageTemplates ? html`<a class="btn" href="#/workflow/design/${t.id}">${icon('edit', 'sm')} Thiết kế</a>` : ''}
      ${t.can_create ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Tạo phiếu</button>` : ''}`,
  });
  let body = '';
  if (view === 'kanban') {
    const [active, done, failed] = await Promise.all([
      api.get('/workflow/jobs', { template_id: t.id, tab: 'active' }),
      api.get('/workflow/jobs', { template_id: t.id, tab: 'done', sort: 'recent', limit: 20 }),
      api.get('/workflow/jobs', { template_id: t.id, tab: 'failed', sort: 'recent', limit: 20 }),
    ]);
    const cols = t.steps.map((s) => {
      const items = active.filter((j) => j.current_step_id === s.id);
      return { key: s.id, label: `${stepTitle(s)}`, sub: s.duration_days ? `${s.duration_days} ngày` : '', items, od: items.filter((j) => j.overdue).length };
    });
    body = html`<div class="small muted mb">${icon('help', 'sm')} Kéo thẻ sang cột kế tiếp để chuyển bước, kéo về cột trước để trả về, kéo vào “Hoàn thành” để kết thúc, vào “Thất bại” để đánh dấu thất bại
      (chỉ người đang xử lý hoặc quản lý quy trình). Thẻ viền đỏ: quá hạn bước.</div>
      <div class="kanban">${cols.map((c) => html`<div class="kanban-col"><div class="kanban-col-head" title="${c.label}"><span class="ellipsis">${c.label}</span><span class="count">${c.items.length}</span>
        ${c.od ? html`<span class="small text-danger">${c.od} Q.hạn</span>` : ''}${c.sub ? html`<span class="small muted ml-auto nowrap">${c.sub}</span>` : ''}</div>
        <div class="kanban-col-body" data-col="${c.key}">${c.items.map((j) => kcard(j, me, t.can_manage_jobs))}</div></div>`)}
        <div class="kanban-col"><div class="kanban-col-head">${icon('check', 'sm')} Hoàn thành (gần đây)<span class="count">${done.length}</span></div>
          <div class="kanban-col-body" data-col="done">${done.map((j) => kcard(j, me, false))}</div></div>
        <div class="kanban-col"><div class="kanban-col-head"><span class="text-danger">${icon('x', 'sm')}</span> Thất bại (gần đây)<span class="count">${failed.length}</span></div>
          <div class="kanban-col-body" data-col="failed">${failed.map((j) => kcard(j, me, false))}</div></div></div>`;
  } else if (view === 'list') {
    const tab = ctx.query.tab || 'all';
    const rows = await api.get('/workflow/jobs', { template_id: t.id, tab, q: ctx.query.q, scope: ctx.query.scope || '' });
    body = html`<div class="filters"><input type="search" placeholder="Tìm phiếu…" value="${ctx.query.q || ''}" data-f="q">
      <select data-f="tab">${TABS.map(([k, l]) => html`<option value="${k}" ${tab === k ? raw('selected') : ''}>${l}</option>`)}<option value="cancelled" ${tab === 'cancelled' ? raw('selected') : ''}>Đã hủy</option></select>
      <div class="ml-auto row"><span class="small muted">${rows.length} phiếu</span><button class="btn sm" data-act="csv">${icon('download', 'sm')} Xuất CSV kèm trường dữ liệu</button></div></div>
      ${jobTable(rows, false)}`;
  } else {
    const from = ctx.query.from || ''; const to = ctx.query.to || '';
    const s = await api.get(`/workflow/templates/${t.id}/stats`, { from, to });
    const maxH = Math.max(1, ...s.steps.map((x) => x.avg_hours || 0));
    const card = (ic, val, lbl, tone = '') => html`<div class="card stat ${tone}"><div class="ic">${icon(ic)}</div><div><div class="val">${val}</div><div class="lbl">${lbl}</div></div></div>`;
    body = html`<div class="filters"><label>Phiếu tạo từ <input type="date" value="${from}" data-f="from"></label><label>đến <input type="date" value="${to}" data-f="to"></label>
      <div class="ml-auto"><button class="btn sm" data-act="stats-csv">${icon('download', 'sm')} Xuất CSV</button></div></div>
      <div class="grid mb" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">
        ${card('workflow', s.totals.total, 'Tổng số phiếu')}${card('activity', s.totals.active, 'Đang xử lý', 'tone-cyan')}
        ${card('check', s.totals.done, `Hoàn thành, TB ${fmtHours(s.totals.avg_total_hours)}/phiếu`, 'tone-green')}
        ${card('x', s.totals.failed, 'Thất bại', 'tone-orange')}${card('alert', s.totals.overdue, 'Quá hạn bước', 'tone-red')}</div>
      ${s.totals.fail_reasons.length ? html`<div class="card card-body mb small"><b>Lý do thất bại:</b> ${s.totals.fail_reasons.map((x) => html`<span class="badge orange" style="margin:0 6px 4px 0">${x.reason}: ${x.count}</span>`)}</div>` : ''}
      <div class="table-wrap"><table class="table"><thead><tr><th>Bước</th><th class="num">Thời hạn</th><th class="num">Đang ở bước</th><th class="num">Quá hạn</th><th class="num">Thất bại</th><th class="num">Đã xử lý</th><th class="num">Xử lý trễ</th><th style="min-width:220px">Thời gian xử lý trung bình</th></tr></thead>
      <tbody>${s.steps.map((x) => html`<tr><td>${stepTitle(x)}${x.deleted ? html` ${badge('đã xóa', 'gray')}` : ''}</td><td class="num">${x.duration_days ? `${x.duration_days} ngày` : '—'}</td>
        <td class="num">${x.open}</td><td class="num ${x.overdue ? 'text-danger bold' : ''}">${x.overdue}</td><td class="num ${x.failed ? 'text-warning' : ''}">${x.failed}</td><td class="num">${x.processed}</td><td class="num ${x.late ? 'text-warning' : ''}">${x.late}</td>
        <td><div class="row">${progressBar(x.avg_hours ? (x.avg_hours / maxH) * 100 : 0, x.duration_days && x.avg_hours > x.duration_days * 24 ? 'red' : '')}<span class="small nowrap">${fmtHours(x.avg_hours)}</span></div></td></tr>`)}</tbody></table></div>
      <p class="small muted mt">Thời gian xử lý của một bước = tổng thời gian phiếu nằm ở bước đó (cộng các lần bị trả về), tính trên các phiếu đã rời bước; thanh màu đỏ: trung bình vượt thời hạn bước.</p>`;
  }
  el.innerHTML = String(html`${head}${t.description ? html`<div class="card card-body mb small">${textToHtml(t.description)}</div>` : ''}<div data-body>${body}</div>`);

  on(el, 'click', '[data-view]', (e, b) => ctx.setQuery({ view: b.dataset.view }, { replace: true }));
  on(el, 'click', '[data-jid]', (e, c) => ctx.navigate(`/workflow/jobs/${c.dataset.jid}`));
  on(el, 'click', '[data-act=new]', async () => { const r = await openJobForm({ template: t }); if (r) ctx.navigate(`/workflow/jobs/${r.id}`); });
  on(el, 'click', '[data-act=csv]', () => download(`/api/workflow/jobs${qs({ template_id: t.id, tab: ctx.query.tab || 'all', q: ctx.query.q, format: 'csv' })}`));
  on(el, 'click', '[data-act=stats-csv]', () => download(`/api/workflow/templates/${t.id}/stats${qs({ from: ctx.query.from, to: ctx.query.to, format: 'csv' })}`));
  on(el, 'click', '[data-act=archive-bulk]', async () => {
    const r = await formModal({
      title: `Lưu trữ phiếu đã kết thúc: ${t.name}`, size: 'sm', submitText: 'Lưu trữ',
      intro: html`<div class="small muted">Phiếu đã kết thúc trước ngày chọn được chuyển vào “Lưu trữ” (ẩn khỏi danh sách thường, không xóa; bỏ lưu trữ hoặc mở lại được).</div>`,
      values: { before: localYmd(), statuses: ['done', 'cancelled', 'failed'] },
      fields: [
        { name: 'before', label: 'Kết thúc trước ngày', type: 'date', required: true, full: true },
        { name: 'statuses', label: 'Trạng thái', type: 'checks', required: true, options: [{ value: 'done', label: 'Hoàn thành' }, { value: 'failed', label: 'Thất bại' }, { value: 'cancelled', label: 'Đã hủy' }] },
      ],
      onSubmit: (v) => api.post(`/workflow/templates/${t.id}/archive`, v),
    });
    if (r) { toast(`Đã lưu trữ ${r.count} phiếu`, 'success'); refresh(); }
  });
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));

  // Kéo thả trên Kanban = chuyển bước / trả về / hoàn thành / thất bại (máy chủ kiểm tra quyền)
  let drag = null;
  const refresh = () => ctx.setQuery({}, { replace: true });
  on(el, 'dragstart', '.kcard[draggable]', (e, c) => { drag = { id: c.dataset.jid, step: Number(c.dataset.step) }; e.dataTransfer.effectAllowed = 'move'; });
  on(el, 'dragover', '.kanban-col-body', (e, c) => { if (drag) { e.preventDefault(); c.classList.add('drag-over'); } });
  on(el, 'dragleave', '.kanban-col-body', (e, c) => c.classList.remove('drag-over'));
  on(el, 'drop', '.kanban-col-body', async (e, c) => {
    e.preventDefault(); c.classList.remove('drag-over');
    if (!drag) return;
    const d = drag; drag = null;
    const fromIdx = t.steps.findIndex((s) => s.id === d.step);
    const target = c.dataset.col;
    try {
      const j = await api.get(`/workflow/jobs/${d.id}`);
      if (!j.perm.handle) { toast('Chỉ người đang xử lý hoặc quản lý quy trình được chuyển phiếu', 'warning'); return; }
      let r = null;
      if (target === 'done') {
        if (!j.can_complete) { toast('Phiếu chỉ hoàn thành được ở bước kết thúc của quy trình', 'warning'); return; }
        r = await completeDialog(j);
      } else if (target === 'failed') {
        r = await failDialog(j);
      } else {
        const toIdx = t.steps.findIndex((s) => s.id === Number(target));
        if (toIdx === fromIdx) return;
        if (toIdx === fromIdx + 1) r = await forwardDialog(j);
        else if (toIdx < fromIdx) r = await backDialog(j, Number(target));
        else if (j.perm.manage) r = await forwardDialog(j, (j.later_steps || []).find((s) => s.id === Number(target)));
        else { toast('Chỉ chuyển sang bước kế tiếp (không nhảy bước)', 'warning'); return; }
      }
      if (r) { toast('Đã cập nhật phiếu', 'success'); refresh(); }
    } catch (err) { toastError(err); }
  });
}

// =====================================================================================================================
// Chi tiết phiếu
// =====================================================================================================================
async function jobPage(el, ctx) {
  const j = await api.get(`/workflow/jobs/${ctx.params.id}`);
  ctx.setTitle(`${j.code} – ${j.title}`);
  const p = j.perm;
  const fm = j.files_meta || {};
  const reload = () => ctx.navigate(`/workflow/jobs/${j.id}`);
  const cur = j.current_step;
  const curNo = cur ? cur.step_no : 0;
  const active = j.status === 'active';
  const pad = (n) => String(n).padStart(2, '0');
  const d0 = new Date();
  const nowS = `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())} ${pad(d0.getHours())}:${pad(d0.getMinutes())}:${pad(d0.getSeconds())}`;
  const mine = active && j.assignee_id === store.me.id;
  const stepCls = (s) => {
    if (j.status === 'done') return s.step_no <= curNo ? 'done' : '';
    if (s.id === j.current_step_id) return ['cancelled', 'failed'].includes(j.status) ? 'rejected' : 'current';
    return s.step_no < curNo ? 'done' : '';
  };
  const missNext = j.next_step ? missingGroups(j, cur, j.next_step) : (j.can_complete ? missingGroups(j, cur, null) : []);
  const actions = [
    active && p.handle && j.next_step ? html`<button class="btn primary" data-act="forward">${icon('arrow-right', 'sm')} Chuyển bước tiếp</button>` : '',
    active && p.handle && j.can_complete ? html`<button class="btn success" data-act="complete">${icon('check', 'sm')} Hoàn thành</button>` : '',
    active && p.handle && j.prev_steps.length ? html`<button class="btn warning" data-act="back">${icon('undo', 'sm')} Trả về</button>` : '',
    active && p.handle ? html`<button class="btn" data-act="reassign">${icon('users', 'sm')} Giao lại</button>` : '',
    p.transfer ? html`<button class="btn" data-act="transfer">${icon('git-merge', 'sm')} Chuyển tiếp</button>` : '',
    p.reopen ? html`<button class="btn primary" data-act="reopen">${icon('refresh', 'sm')} Mở lại</button>` : '',
    html`<a class="btn ghost" href="#/workflow/jobs/${j.id}/print" title="In phiếu quy trình">${icon('printer', 'sm')} In phiếu</a>`,
    html`<button class="btn ghost" data-act="more">${icon('more')}</button>`,
  ];
  const border = (c) => `border-left:4px solid ${c}`;
  const banner = j.status === 'done' ? html`<div class="card card-body mb" style="${border('#059669')}">${icon('check', 'sm')} <b>Phiếu đã hoàn thành</b> lúc ${fmtDateTime(j.completed_at)}</div>`
    : j.status === 'failed' ? html`<div class="card card-body mb" style="${border('#dc2626')}">${icon('x', 'sm')} <b>Phiếu thất bại</b> tại bước “${cur ? cur.name : ''}” — lý do: <b>${j.fail_reason || ''}</b>
        ${j.fail_note ? html`<div class="pre small" style="margin-top:4px">${j.fail_note}</div>` : ''}<div class="small muted">${j.failed_by_name || ''}, ${fmtDateTime(j.failed_at)}${p.reopen ? ', Có thể “Mở lại” khi có chỉ đạo xử lý tiếp.' : ''}</div></div>`
      : j.status === 'cancelled' ? html`<div class="card card-body mb" style="${border('#94a3b8')}"><b>Phiếu đã hủy</b> lúc ${fmtDateTime(j.cancelled_at)}${j.cancel_reason ? html`: ${j.cancel_reason}` : ''}</div>`
        : j.overdue ? html`<div class="card card-body mb" style="${border('#dc2626')}">${icon('alert', 'sm')} <b>Quá hạn bước “${cur.name}”</b> — hạn ${fmtDateTime(j.step_due_at)}${mine ? '. Đề nghị khẩn trương xử lý.' : ` (${j.assignee_name} đang xử lý)`}</div>`
          : mine ? html`<div class="card card-body mb" style="${border('#1d64d8')}">${icon('user-check', 'sm')} Phiếu đang chờ <b>bạn xử lý</b> ở bước “${cur.name}”${j.step_due_at ? html` — hạn ${fmtDateTime(j.step_due_at)}` : ''}.
            ${cur.description ? html`<div class="small muted" style="margin-top:4px">Hướng dẫn: ${cur.description}</div>` : ''}</div>` : '';

  // Ủy quyền, lưu trữ, nhãn
  const delegBanner = active && p.on_behalf_name ? html`<div class="card card-body mb" style="border-left:4px solid var(--violet)">${icon('user-check', 'sm')}
    Phiếu đang chờ <b>${p.on_behalf_name}</b> xử lý ở bước “${cur ? cur.name : ''}”; bạn được ủy quyền xử lý thay. Nhật ký sẽ ghi “${store.me.full_name} (thay mặt ${p.on_behalf_name})”.</div>` : '';
  const archBanner = j.archived_at ? html`<div class="card card-body mb small" style="border-left:4px solid var(--line-strong)">${icon('archive', 'sm')} Phiếu đã được lưu trữ
    ${j.archived_by_name ? `bởi ${j.archived_by_name} ` : ''}lúc ${fmtDateTime(j.archived_at)} (ẩn khỏi danh sách thường, xem ở thẻ “Lưu trữ”).</div>` : '';
  const tagsLine = html`<div class="row wrap mb" style="gap:6px">${icon('flag', 'sm')}${(j.tags || []).length ? j.tags.map((t) => badge(t, 'cyan')) : html`<span class="small muted">Chưa gắn nhãn</span>`}
    ${p.tags ? html`<button class="btn xs ghost" data-act="tags">${icon('edit', 'sm')} Nhãn</button>` : ''}</div>`;

  // Trường theo bước
  const general = generalFields(j.fields);
  const stepGroups = j.steps.map((s) => ({ s, fields: stepFields(j.fields, s.step_key) })).filter((x) => x.fields.length);
  const missKeys = new Set(missNext.flatMap((g) => g.fields.map((f) => f.key)));
  const stepState = (s) => {
    if (s.id === j.current_step_id) return active ? 'current' : (j.status === 'done' ? 'passed' : 'stopped');
    return s.step_no < curNo ? 'passed' : 'future';
  };
  const STATE_BADGE = { current: ['Bước hiện tại', 'blue'], stopped: ['Dừng tại bước này', 'red'], passed: ['Đã qua — chỉ đọc', 'green'], future: ['Chưa đến', 'gray'] };
  const filled = (fs) => fs.filter((f) => f.type !== 'title' && !isEmptyVal(f, j.data[f.key], fm)).length;
  const total = (fs) => fs.filter((f) => f.type !== 'title').length;
  const stepSection = ({ s, fields }) => {
    const st = stepState(s);
    const editable = st === 'current' && p.edit_step;
    const reqMiss = fields.filter((f) => f.type !== 'title' && f.required && isEmptyVal(f, j.data[f.key], fm)).length;
    return html`<details class="mb" data-stepsec="${s.id}" ${st === 'current' || st === 'stopped' ? raw('open') : ''} style="border:1px solid var(--border);border-radius:8px;${st === 'future' ? 'opacity:.75' : ''}">
      <summary style="cursor:pointer;padding:8px 12px" class="row wrap"><b>Bước ${stepTitle(s)}</b> ${statusBadge(STATE_BADGE, st)}
        <span class="small muted">${filled(fields)}/${total(fields)} trường</span>${reqMiss && st !== 'future' ? badge(`thiếu ${reqMiss} bắt buộc`, 'orange') : ''}</summary>
      <div style="padding:4px 12px 12px">${editable ? html`<div data-stepform="${s.id}"></div>
        <div class="row mt"><span class="small muted">Trường <span class="text-danger">*</span> đầu ra phải nhập trước khi chuyển bước; trường “vào” là đầu vào của bước.</span>
          <button class="btn primary sm ml-auto" data-savestep="${s.id}">${icon('check', 'sm')} Lưu dữ liệu bước</button></div>`
    : fieldsGrid(fields, j.data, fm, { highlight: st === 'current' ? new Set(fields.filter((f) => missKeys.has(f.key) && isEmptyVal(f, j.data[f.key], fm)).map((f) => f.key)) : new Set() })}</div></details>`;
  };
  const linkRow = (l) => html`<div class="list-item">${l.direction === 'to' ? html`<span class="badge blue">Chuyển tiếp đến</span>` : html`<span class="badge violet">Chuyển tiếp từ</span>`}
    <div class="grow" style="min-width:0">${l.job.hidden ? html`<span class="muted">${l.job.code}, ${l.job.template_name} (không có quyền xem)</span>`
    : html`<a href="#/workflow/jobs/${l.job.id}">${jobNo(l.job)}, ${l.job.title}</a><div class="small muted">${l.job.template_name}, ${statusBadge(JOB_STATUS, l.job.status)}</div>`}
    <div class="small muted">${l.created_by_name}, ${fmtDateTime(l.created_at)}${l.note ? `, ${l.note}` : ''}</div></div></div>`;

  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/workflow">Quy trình</a> › <a href="#/workflow/templates/${j.template.id}">${j.template.name}</a>`,
    title: html`${j.urgent ? html`<span class="text-danger">${icon('flag')}</span> ` : ''}${j.title}`,
    sub: html`${jobNo(j)}, ${jobStatus(j)}, tạo bởi ${j.creator_name} ${relTime(j.created_at)}`, actions,
  })}
  ${delegBanner}${archBanner}${banner}${tagsLine}
  <div class="card card-body mb"><div class="steps">${j.steps.map((s) => html`<div class="step ${stepCls(s)}" title="${s.duration_days ? `Thời hạn ${s.duration_days} ngày làm việc` : ''}">
    <span class="n">${stepCls(s) === 'done' ? icon('check', 'sm') : s.step_no}</span>${s.name}</div>`)}</div></div>
  ${active && p.handle ? missingBox(missNext, j.next_step ? `Cần nhập trước khi chuyển sang bước “${j.next_step.name}”` : 'Cần nhập trước khi hoàn thành phiếu') : ''}
  <div class="grid side"><div class="stack">
    <div class="card"><div class="card-head">${icon('file-text', 'sm')}<h3>Thông tin chung</h3>${p.edit ? html`<div class="actions"><button class="btn sm" data-act="edit">${icon('edit', 'sm')} Sửa</button></div>` : ''}</div><div class="card-body">
      ${general.length ? fieldsGrid(general, j.data, fm, { highlight: new Set(general.filter((f) => missKeys.has(f.key)).map((f) => f.key)) }) : html`<div class="muted small">Quy trình không có trường chung</div>`}
      ${j.description ? html`<div class="mt"><div class="small muted bold">MÔ TẢ, GHI CHÚ</div><div class="pre">${textToHtml(j.description)}</div></div>` : ''}</div></div>
    ${stepGroups.length ? html`<div class="card"><div class="card-head">${icon('layers', 'sm')}<h3>Dữ liệu theo bước</h3>
      <div class="actions"><button class="btn xs ghost" data-act="open-all">Mở tất cả</button><button class="btn xs ghost" data-act="close-all">Thu gọn</button></div></div>
      <div class="card-body">${stepGroups.map(stepSection)}</div></div>` : ''}
    ${j.links.length ? html`<div class="card"><div class="card-head">${icon('git-merge', 'sm')}<h3>Phiếu liên kết (chuyển tiếp)</h3></div><div class="card-body tight"><div class="list">${j.links.map(linkRow)}</div></div></div>` : ''}
    <div class="card"><div class="card-head">${icon('git-merge', 'sm')}<h3>Lịch sử chuyển bước</h3></div><div class="card-body tight">
      <div class="table-wrap" style="border:0;box-shadow:none"><table class="table"><thead><tr><th>Bước</th><th>Người xử lý</th><th>Nhận lúc</th><th>Thời gian</th><th>Kết quả</th></tr></thead><tbody>
      ${j.visits.map((v) => {
    const late = v.due_at && (v.ended_at || nowS) > v.due_at && v.result !== 'reassign';
    return html`<tr><td>${stepTitle({ step_no: v.step_no, name: v.step_name })}</td><td>${userCell(v.assignee_id)}</td><td class="small nowrap">${fmtDateTime(v.started_at)}${v.due_at ? html`<div class="muted">hạn ${fmtDate(v.due_at)}</div>` : ''}</td>
          <td class="small nowrap ${late ? 'text-danger' : ''}">${fmtHours(v.hours)}${late ? html`<div>trễ hạn</div>` : ''}${!v.ended_at ? html`<div class="muted">đang xử lý</div>` : ''}</td>
          <td class="small">${v.result ? statusBadge(VISIT_RESULT, v.result) : badge('Đang xử lý', 'blue')}${v.ended_by && v.ended_by !== v.assignee_id ? html`<div class="muted">bởi ${v.ended_by_name}</div>` : ''}${v.note ? html`<div class="pre">${v.note}</div>` : ''}</td></tr>`;
  })}</tbody></table></div></div></div>
    ${store.hasModule('tasks') ? html`<div class="card"><div class="card-head">${icon('check-square', 'sm')}<h3>Công việc giao từ phiếu</h3>
      ${p.task ? html`<div class="actions"><button class="btn sm" data-act="task">${icon('plus', 'sm')} Giao việc</button></div>` : ''}</div><div class="card-body tight" data-tasks></div></div>` : ''}
    <div class="card card-body" data-comments></div>
  </div>
  <div class="stack">
    <div class="card card-body"><div class="detail-grid">
      <div class="k">Mã phiếu</div><div class="bold">${j.code}</div>
      ${j.counter_no ? html`<div class="k">Số phiếu</div><div class="bold">${j.counter_no}</div>` : ''}
      <div class="k">Quy trình</div><div><a href="#/workflow/templates/${j.template.id}">${j.template.name}</a></div>
      <div class="k">Phòng phụ trách</div><div>${j.template.department_name || '—'}</div>
      <div class="k">Bước hiện tại</div><div>${cur ? `${stepTitle(cur)}` : '—'}</div>
      <div class="k">${active ? 'Người đang xử lý' : 'Người xử lý cuối'}</div><div>${userCell(j.assignee_id)}</div>
      ${active ? html`<div class="k">Hạn bước</div><div>${dueText(j)}</div>` : ''}
      <div class="k">Người tạo</div><div>${userCell(j.created_by)}</div>
      <div class="k">Ngày tạo</div><div>${fmtDateTime(j.created_at)}</div>
      ${j.completed_at ? html`<div class="k">Hoàn thành</div><div>${fmtDateTime(j.completed_at)}</div>` : ''}
      ${j.failed_at ? html`<div class="k">Thất bại</div><div>${fmtDateTime(j.failed_at)}<div class="small text-danger">${j.fail_reason || ''}</div></div>` : ''}
      <div class="k">Người theo dõi</div><div>${j.followers.length ? avatars(j.followers, 8) : html`<span class="muted">—</span>`}${p.followers ? html` <button class="btn xs ghost" data-act="followers">${icon('edit', 'sm')}</button>` : ''}</div>
    </div></div>
    <div class="card card-body" data-files></div>
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Nhật ký phiếu</h3></div><div class="card-body" style="max-height:420px;overflow:auto">${historyTimeline(j.history)}</div></div>
  </div></div>`);

  // Biểu mẫu nhập dữ liệu bước hiện tại
  const forms = {};
  for (const { s, fields } of stepGroups) {
    const host = $(`[data-stepform="${s.id}"]`, el);
    if (!host) continue;
    forms[s.id] = { form: renderFields(host, toForm(fields, j.data, fm), toValues(fields, j.data)), fields };
    bindMoney(host, fields);
  }
  on(el, 'click', '[data-savestep]', async (e, b) => {
    const f = forms[b.dataset.savestep];
    if (!f) return;
    b.disabled = true;
    try { await api.put(`/workflow/jobs/${j.id}`, { data: collect(f.form.getValues(), f.fields) }); toast('Đã lưu dữ liệu bước', 'success'); reload(); } catch (err) { toastError(err); b.disabled = false; }
  });
  on(el, 'click', '[data-act=open-all]', () => $$('[data-stepsec]', el).forEach((d) => { d.open = true; }));
  on(el, 'click', '[data-act=close-all]', () => $$('[data-stepsec]', el).forEach((d) => { d.open = false; }));

  mountComments($('[data-comments]', el), { entity: 'workflow_job', entityId: j.id });
  mountAttachments($('[data-files]', el), { entity: 'workflow_job', entityId: j.id, canUpload: p.attach, title: 'Hồ sơ, tài liệu' });
  const tbox = $('[data-tasks]', el);
  if (tbox) {
    api.get('/tasks', { source_type: 'workflow', source_id: j.id, status: '' }).then((list) => {
      tbox.innerHTML = String(list.length ? html`<div class="list">${list.map((x) => html`<a class="list-item" href="#/tasks/${x.id}">${avatar(x.assignee_id, 'sm')}
        <div class="grow"><div class="title">${x.title}</div><div class="small muted">${x.assignee_name || ''}${x.due_date ? `, hạn ${fmtDateTime(x.due_date)}` : ''}</div></div>
        ${x.overdue ? badge('Quá hạn', 'red') : badge({ todo: 'Chưa thực hiện', doing: 'Đang thực hiện', review: 'Chờ duyệt', done: 'Hoàn thành', cancelled: 'Đã hủy' }[x.status] || x.status, x.status === 'done' ? 'green' : 'blue')}</a>`)}</div>`
        : html`<div class="muted small" style="padding:8px 16px">Chưa có công việc nào giao từ phiếu này</div>`);
    }).catch((e) => { tbox.innerHTML = String(html`<div class="muted small" style="padding:8px 16px">${e.message}</div>`); });
  }

  const done = (r, msg) => { if (r) { toast(msg, 'success'); reload(); } };
  on(el, 'click', '[data-act=forward]', async () => done(await forwardDialog(j), 'Đã chuyển bước'));
  on(el, 'click', '[data-act=back]', async () => done(await backDialog(j), 'Đã trả về bước trước'));
  on(el, 'click', '[data-act=complete]', async () => done(await completeDialog(j), 'Phiếu đã hoàn thành'));
  on(el, 'click', '[data-act=reopen]', async () => done(await reopenDialog(j), 'Đã mở lại phiếu'));
  on(el, 'click', '[data-act=transfer]', async () => {
    const r = await transferDialog(j);
    if (r && r.id) { toast(`Đã chuyển tiếp — tạo phiếu ${r.code}${r.copied && r.copied.length ? `; sao chép ${r.copied.length} trường` : ''}`, 'success', 6000); ctx.navigate(`/workflow/jobs/${r.id}`); }
  });
  const reassign = async () => done(await formModal({
    title: 'Giao lại người xử lý', size: 'sm', submitText: 'Giao lại',
    intro: html`<div class="small muted">Bước “${cur ? cur.name : ''}” — đang giao: ${j.assignee_name}. Hạn bước giữ nguyên.</div>`,
    fields: [{ name: 'assignee_id', label: 'Người xử lý mới', type: 'user', required: true, full: true, filter: (u) => u.id !== j.assignee_id },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2, full: true }],
    onSubmit: (v) => api.post(`/workflow/jobs/${j.id}/reassign`, v),
  }), 'Đã giao lại người xử lý');
  on(el, 'click', '[data-act=reassign]', reassign);
  const editFollowers = async () => done(await formModal({
    title: 'Người theo dõi phiếu', size: 'sm', values: { user_ids: j.followers },
    fields: [{ name: 'user_ids', label: 'Người theo dõi', type: 'users' }],
    onSubmit: (v) => api.put(`/workflow/jobs/${j.id}/followers`, { user_ids: v.user_ids || [] }),
  }), 'Đã cập nhật người theo dõi');
  on(el, 'click', '[data-act=followers]', editFollowers);
  const editGeneral = async () => done(await formModal({
    title: `Sửa thông tin chung ${j.code}`, size: 'lg',
    values: { title: j.title, description: j.description, urgent: !!j.urgent, ...toValues(general, j.data) },
    fields: [{ name: 'title', label: 'Tiêu đề phiếu', required: true, full: true }, { name: 'urgent', label: 'Mức độ', type: 'checkbox', checkLabel: 'Khẩn' },
      ...(general.length ? [{ type: 'section', label: 'Thông tin chung' }, ...toForm(general, j.data, fm)] : []),
      { name: 'description', label: 'Mô tả, ghi chú', type: 'textarea', rows: 3 }],
    onChange: (v, form) => bindMoney(form.container, general),
    onSubmit: (v) => api.put(`/workflow/jobs/${j.id}`, { title: v.title, description: v.description, urgent: !!v.urgent, data: collect(v, general) }),
  }), 'Đã lưu');
  on(el, 'click', '[data-act=edit]', editGeneral);
  const giveTask = async () => {
    const r = await formModal({
      title: 'Giao việc từ phiếu', size: 'lg', submitText: 'Giao việc',
      intro: html`<div class="small muted">Công việc được tạo trong module Công việc, liên kết với phiếu ${j.code}.</div>`,
      values: { title: `[${j.code}] ${cur ? `${cur.name}: ` : ''}${j.title}`, due_date: j.step_due_at },
      fields: [
        { name: 'title', label: 'Tên công việc', required: true, full: true },
        { name: 'assignee_id', label: 'Người chủ trì thực hiện', type: 'user', required: true },
        { name: 'due_date', label: 'Hạn hoàn thành', type: 'datetime' },
        { name: 'description', label: 'Yêu cầu, nội dung', type: 'textarea', rows: 3 },
      ],
      onSubmit: (v) => api.post(`/workflow/jobs/${j.id}/tasks`, v),
    });
    if (r) { toast('Đã giao việc', 'success'); reload(); }
  };
  on(el, 'click', '[data-act=task]', giveTask);
  const editTags = async () => done(await formModal({
    title: `Nhãn phiếu ${j.code}`, size: 'sm', values: { tags: (j.tags || []).join(', ') },
    intro: html`<div class="small muted">Các nhãn cách nhau bởi dấu phẩy, tối đa 10 nhãn, mỗi nhãn tối đa 40 ký tự. Dùng để lọc phiếu ở danh sách.</div>`,
    fields: [{ name: 'tags', label: 'Nhãn', full: true, placeholder: 'VD: Dự án Bình Quới 2, Ưu tiên' }],
    onSubmit: (v) => api.put(`/workflow/jobs/${j.id}/tags`, { tags: String(v.tags || '').split(/[,;]/).map((x) => x.trim()).filter(Boolean) }),
  }), 'Đã cập nhật nhãn');
  on(el, 'click', '[data-act=tags]', editTags);
  const archive = async (want) => {
    if (want && !(await confirmDialog('Lưu trữ phiếu đã kết thúc? Phiếu được ẩn khỏi danh sách thường, vẫn xem được ở thẻ “Lưu trữ” và mở lại được khi cần.', { okText: 'Lưu trữ' }))) return;
    try { await api.post(`/workflow/jobs/${j.id}/archive`, { archived: want }); toast(want ? 'Đã lưu trữ phiếu' : 'Đã bỏ lưu trữ', 'success'); reload(); } catch (err) { toastError(err); }
  };
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    p.edit ? { label: 'Sửa thông tin chung', icon: 'edit', onClick: editGeneral } : null,
    active && p.manage && (j.later_steps || []).length > 1 ? { label: 'Chuyển vượt bước…', icon: 'arrow-right', onClick: async () => done(await jumpDialog(j), 'Đã chuyển bước') } : null,
    p.task ? { label: 'Giao việc từ phiếu', icon: 'check-square', onClick: giveTask } : null,
    p.followers ? { label: 'Người theo dõi', icon: 'eye', onClick: editFollowers } : null,
    p.tags ? { label: 'Gắn nhãn', icon: 'flag', onClick: editTags } : null,
    p.archive ? { label: 'Lưu trữ phiếu', icon: 'archive', onClick: () => archive(true) } : null,
    p.unarchive ? { label: 'Bỏ lưu trữ', icon: 'archive', onClick: () => archive(false) } : null,
    { label: 'In phiếu quy trình', icon: 'printer', href: `#/workflow/jobs/${j.id}/print` },
    { label: 'Sao chép liên kết', icon: 'link', onClick: () => { navigator.clipboard.writeText(`${location.origin}/#/workflow/jobs/${j.id}`); toast('Đã sao chép liên kết', 'success'); } },
    p.fail || p.cancel ? { sep: true } : null,
    p.fail ? { label: 'Đánh dấu thất bại…', icon: 'x', danger: true, onClick: async () => done(await failDialog(j), 'Đã đánh dấu phiếu thất bại') } : null,
    p.cancel ? { label: 'Hủy phiếu', icon: 'trash', danger: true, onClick: async () => {
      const reason = await promptDialog({ title: 'Hủy phiếu', label: 'Lý do hủy', required: true, multiline: true, okText: 'Hủy phiếu' });
      if (reason) { try { await api.post(`/workflow/jobs/${j.id}/cancel`, { reason }); toast('Đã hủy phiếu', 'success'); reload(); } catch (err) { toastError(err); } }
    } } : null,
  ]));
}

// =====================================================================================================================
// Thiết kế quy trình
// =====================================================================================================================
const ioLabel = { input: 'Đầu vào', output: 'Đầu ra' };

async function designPage(el, ctx) {
  const meta = await getMeta();
  if (!meta.canManageTemplates) { el.innerHTML = String(html`<div class="card">${empty('Bạn không có quyền thiết kế quy trình', 'lock')}</div>`); return; }
  const id = ctx.params.id;
  const isNew = !id;
  const allTpls = await api.get('/workflow/templates', { all: '1', lite: '1' });
  let t = {
    name: '', code: 'QT', description: '', department_id: store.me.department_id, color: '#2563eb', is_active: 1, fields: [], default_followers: [],
    managers: [], create_depts: [], view_depts: [], fail_reasons: [], forwards: [], counter_enabled: 0, counter_pattern: meta.defaultCounterPattern,
    counter_reset: 'none', counter_next: 1, start_step_key: null,
    steps: [{ name: 'Tiếp nhận, xử lý', assignee_type: 'creator', duration_days: 1, step_key: `n${uid()}` }, { name: 'Trưởng phòng duyệt', assignee_type: 'dept_head', duration_days: 1, step_key: `n${uid()}` }],
  };
  if (!isNew) t = await api.get(`/workflow/templates/${id}`);
  ctx.setTitle(isNew ? 'Thiết kế quy trình mới' : `Thiết kế: ${t.name}`);
  const S = {
    steps: t.steps.map((s) => ({ ...s, followers: s.followers || [], follower_depts: s.follower_depts || [], _u: uid() })),
    fields: t.fields.map((f) => ({ ...f, options: Array.isArray(f.options) ? f.options.join('\n') : (f.options || ''), _u: uid(), _manual: true })),
    start: t.start_step_key || '',
  };
  const openGroups = new Set(['']);
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/workflow">Quy trình</a>${isNew ? '' : html` › <a href="#/workflow/templates/${t.id}">${t.name}</a>`}`,
    title: isNew ? 'Thiết kế quy trình mới' : `Thiết kế quy trình: ${t.name}`,
    sub: 'Các bước xử lý, trường dữ liệu chung và theo bước (đầu vào / đầu ra), phân quyền theo phòng, bộ đếm, lý do thất bại, chuyển tiếp',
    actions: html`<button class="btn" data-act="preview">${icon('eye', 'sm')} Xem trước biểu mẫu tạo phiếu</button>
      ${isNew ? '' : html`<button class="btn ghost" data-act="more">${icon('more')}</button>`}
      <a class="btn" href="#${isNew ? '/workflow' : `/workflow/templates/${t.id}`}">Hủy</a><button class="btn primary" data-act="save">${icon('check', 'sm')} Lưu quy trình</button>`,
  })}
  <div class="stack">
    <div class="card"><div class="card-head">${icon('settings', 'sm')}<h3>Thông tin chung</h3></div><div class="card-body" data-general></div></div>
    <details class="card"><summary class="card-head" style="cursor:pointer">${icon('shield', 'sm')}<h3>Phân quyền, Bộ đếm số phiếu, Lý do thất bại, Chuyển tiếp</h3></summary><div class="card-body" data-adv></div></details>
    <div class="card"><div class="card-head">${icon('git-merge', 'sm')}<h3>Các bước xử lý</h3></div><div class="card-body">
      <div class="small muted mb">Phiếu đi tuần tự qua các bước. Khi chuyển bước, người xử lý được chọn mặc định theo cấu hình và có thể đổi.
        “Bước bắt đầu”: bước phiếu mới được đặt vào (các bước trước đó dùng khi trả về, VD bước “Hồ sơ vướng mắc”).
        Người theo dõi bước (người / phòng) được thêm vào phiếu khi phiếu vào bước.</div><div data-steps></div></div></div>
    <div class="card"><div class="card-head">${icon('file-text', 'sm')}<h3>Trường dữ liệu</h3>
      <div class="actions"><input type="search" placeholder="Lọc trường theo tên…" data-ffilter style="width:200px">
        <button class="btn xs ghost" data-act="fopen">Mở tất cả</button><button class="btn xs ghost" data-act="fclose">Thu gọn</button></div></div><div class="card-body">
      <div class="small muted mb">Mọi phiếu luôn có Tiêu đề, Mô tả, Mức độ khẩn, Người theo dõi và Tệp đính kèm. <b>Trường chung</b>: nhập khi tạo phiếu.
        <b>Trường theo bước</b> — <i>Đầu vào</i>: nhập khi chuyển phiếu đến bước (bước bắt đầu: nhập khi tạo phiếu); <i>Đầu ra</i>: người xử lý nhập trước khi chuyển khỏi bước.
        Trường bắt buộc kiểu Tệp: phải có ít nhất 1 tệp. Trường bước đã qua chỉ đọc.</div><div data-fields></div></div></div>
  </div>`);

  const general = renderFields($('[data-general]', el), [
    { name: 'name', label: 'Tên quy trình', required: true, maxlength: 200 },
    { name: 'code', label: 'Ký hiệu mã phiếu', required: true, maxlength: 10, help: 'VD: BTBQ → mã phiếu BTBQ-2026-0001', validate: (v) => (/^[A-Za-zĐđ0-9]{1,10}$/.test(v || '') ? '' : 'Chỉ gồm chữ và số, tối đa 10 ký tự') },
    { name: 'department_id', label: 'Phòng phụ trách quy trình', type: 'department', help: 'Trưởng phòng / lãnh đạo phụ trách phòng này là quản lý quy trình (nhóm hiển thị theo phòng)' },
    { name: 'color', label: 'Màu nhận diện', type: 'color' },
    { name: 'description', label: 'Mô tả quy trình', type: 'textarea', rows: 2 },
    { name: 'default_followers', label: 'Người theo dõi mặc định (mọi phiếu)', type: 'users' },
    { name: 'is_active', label: 'Trạng thái', type: 'checkbox', checkLabel: 'Đang áp dụng (cho phép tạo phiếu)' },
  ], { ...t, is_active: !!t.is_active, color: safeColor(t.color) });
  const deptOpts = store.depts.map((d) => ({ value: d.id, label: d.name }));
  const others = allTpls.filter((x) => x.id !== t.id);
  const adv = renderFields($('[data-adv]', el), [
    { type: 'section', label: 'Phân quyền' },
    { name: 'managers', label: 'Người quản lý quy trình (ngoài trưởng phòng phụ trách)', type: 'users', help: 'Được xem, xử lý, giao lại, chuyển vượt bước, mở lại mọi phiếu; nhập phiếu từ CSV' },
    { name: 'create_depts', label: 'Phòng được tạo phiếu (để trống = mọi phòng)', type: 'checks', options: deptOpts, help: 'Gồm cả phòng/tổ con' },
    { name: 'view_depts', label: 'Phòng được xem mọi phiếu của quy trình', type: 'checks', options: deptOpts, help: 'Ngoài ra: người tạo, người xử lý, người theo dõi luôn xem được phiếu' },
    { type: 'section', label: 'Bộ đếm số phiếu' },
    { name: 'counter_enabled', label: 'Bộ đếm', type: 'checkbox', checkLabel: 'Cấp số phiếu khi tạo phiếu' },
    { name: 'counter_pattern', label: 'Mẫu số phiếu', help: '{counter} = số thứ tự; {day} {month} {year} = ngày tạo. VD {counter}/{day}-{month}-{year} → 35/30-11-2026' },
    { name: 'counter_next', label: 'Số tiếp theo', type: 'number', min: 1, step: 1 },
    { name: 'counter_reset', label: 'Đánh số lại', type: 'select', required: true, options: Object.entries(meta.counterReset).map(([k, l]) => ({ value: k, label: l })) },
    { type: 'section', label: 'Thất bại và chuyển tiếp' },
    { name: 'fail_reasons', label: 'Lý do thất bại (mỗi dòng một lý do)', type: 'textarea', rows: 3, help: 'Luôn có thêm lựa chọn “Khác” (bắt buộc ghi chú). Để trống: nhập lý do tự do.' },
    { name: 'forwards', label: 'Được chuyển tiếp sang quy trình', type: 'checks', options: others.map((x) => ({ value: x.id, label: x.name })), help: 'Từ phiếu bấm “Chuyển tiếp” → tạo phiếu ở quy trình đích, sao chép trường cùng mã hoặc cùng tên' },
  ], {
    managers: t.managers || [], create_depts: (t.create_depts || []).map(String), view_depts: (t.view_depts || []).map(String),
    counter_enabled: !!t.counter_enabled, counter_pattern: t.counter_pattern || meta.defaultCounterPattern, counter_next: t.counter_next || 1, counter_reset: t.counter_reset || 'none',
    fail_reasons: (t.fail_reasons || []).join('\n'), forwards: (t.forwards || []).map(String),
  });

  // ---------------------------------------------------------------- Bước
  const stepsHost = $('[data-steps]', el);
  const fieldsHost = $('[data-fields]', el);
  let pickers = {};
  const syncSteps = () => {
    for (const s of S.steps) {
      const pk = pickers[s._u];
      if (!pk) continue;
      if (pk.assignee) s.assignee_user_id = pk.assignee.getValue();
      if (pk.followers) s.followers = pk.followers.getValue();
    }
  };
  const fieldCount = (key) => S.fields.filter((f) => f.stage_key === key).length;
  const stepRow = (s, i) => {
    const fc = fieldCount(s.step_key);
    const isStart = S.start ? S.start === s.step_key : i === 0;
    return html`<div class="card card-body mb" data-si="${i}" style="padding:10px 12px${isStart ? ';border-left:4px solid var(--primary)' : ''}">
    <div class="row wrap"><span class="badge blue">Bước ${i + 1}</span>
      <input data-k="name" value="${s.name || ''}" placeholder="Tên bước, VD: Trưởng phòng kiểm tra, ký nháy" style="flex:2;min-width:220px">
      <select data-k="assignee_type" style="width:auto" title="Người phụ trách mặc định">${Object.entries(meta.assigneeTypes).map(([k, l]) => html`<option value="${k}" ${s.assignee_type === k ? raw('selected') : ''}>${l}</option>`)}</select>
      <div class="ml-auto row"><button type="button" class="btn xs ghost" data-sd-mv="-1" title="Lên">↑</button><button type="button" class="btn xs ghost" data-sd-mv="1" title="Xuống">↓</button>
        <button type="button" class="btn xs ghost" data-sd-del title="Xóa bước">${icon('trash', 'sm')}</button></div></div>
    <div class="row wrap" style="margin-top:6px">
      ${s.assignee_type === 'user' ? html`<div style="min-width:260px;flex:1" data-sp="${s._u}"></div>` : ''}
      ${s.assignee_type === 'role' ? html`<select data-k="assignee_role" style="width:auto"><option value="">— Chọn vai trò —</option>${meta.roles.map((r) => html`<option value="${r.code}" ${s.assignee_role === r.code ? raw('selected') : ''}>${r.name}</option>`)}</select>` : ''}
      ${s.assignee_type === 'department' ? html`<select data-k="assignee_dept_id" style="width:auto"><option value="">— Chọn phòng —</option>${store.depts.map((d) => html`<option value="${d.id}" ${Number(s.assignee_dept_id) === d.id ? raw('selected') : ''}>${d.name}</option>`)}</select>` : ''}
      <label class="small row">Thời hạn <input type="number" min="0" max="365" data-k="duration_days" value="${s.duration_days ?? ''}" style="width:70px"> ngày LV</label>
      ${i === S.steps.length - 1 ? html`<span class="small muted">${icon('flag', 'sm')} Bước cuối</span>`
    : html`<label class="check small"><input type="checkbox" data-k="is_final" ${s.is_final ? raw('checked') : ''}> Kết thúc được tại bước này</label>`}
      <label class="check small"><input type="radio" name="wf_start" data-k="start" ${isStart ? raw('checked') : ''}> Bước bắt đầu</label>
      <span class="small muted">${fc} trường</span></div>
    <details style="margin-top:6px"><summary class="small" style="cursor:pointer">Hướng dẫn, người theo dõi bước (${(s.followers || []).length} người, ${(s.follower_depts || []).length} phòng)</summary>
      <div style="margin-top:6px"><input data-k="description" value="${s.description || ''}" placeholder="Hướng dẫn xử lý tại bước (không bắt buộc)"></div>
      <div class="small muted" style="margin-top:6px">Người theo dõi bước</div><div data-sf="${s._u}"></div>
      <div class="small muted" style="margin-top:6px">Phòng theo dõi bước (mọi thành viên)</div>
      <div class="checks">${store.depts.map((d) => html`<label class="check small"><input type="checkbox" data-k="follower_depts" value="${d.id}" ${(s.follower_depts || []).map(Number).includes(d.id) ? raw('checked') : ''}> ${d.name}</label>`)}</div></details></div>`;
  };
  function renderSteps() {
    syncSteps();
    stepsHost.innerHTML = String(html`${S.steps.length ? S.steps.map(stepRow) : html`<div class="muted small mb">Chưa có bước nào.</div>`}
      <button type="button" class="btn sm" data-sd-add>${icon('plus', 'sm')} Thêm bước</button>`);
    pickers = {};
    S.steps.forEach((s) => {
      const pk = {};
      const a = $(`[data-sp="${s._u}"]`, stepsHost);
      if (a) pk.assignee = userPicker(a, { value: s.assignee_user_id, placeholder: 'Chọn người phụ trách…' });
      const f = $(`[data-sf="${s._u}"]`, stepsHost);
      if (f) pk.followers = userPicker(f, { multi: true, value: s.followers || [], placeholder: 'Thêm người theo dõi…' });
      pickers[s._u] = pk;
    });
  }
  const sIdx = (node) => Number(node.closest('[data-si]').dataset.si);
  stepsHost.addEventListener('input', (e) => {
    const k = e.target.dataset.k; if (!k || !e.target.closest('[data-si]')) return;
    const s = S.steps[sIdx(e.target)];
    if (k === 'name' || k === 'description') s[k] = e.target.value;
    else if (k === 'duration_days') s.duration_days = e.target.value === '' ? null : Number(e.target.value);
  });
  stepsHost.addEventListener('change', (e) => {
    const k = e.target.dataset.k; if (!k || !e.target.closest('[data-si]')) return;
    const s = S.steps[sIdx(e.target)];
    if (k === 'is_final') s.is_final = e.target.checked ? 1 : 0;
    else if (k === 'start') { S.start = s.step_key; renderSteps(); }
    else if (k === 'follower_depts') {
      const set = new Set((s.follower_depts || []).map(Number));
      if (e.target.checked) set.add(Number(e.target.value)); else set.delete(Number(e.target.value));
      s.follower_depts = [...set];
    } else if (k === 'assignee_type') { s.assignee_type = e.target.value; renderSteps(); }
    else if (k === 'assignee_role' || k === 'assignee_dept_id') s[k] = e.target.value;
    else if (k === 'name') renderFieldsDesigner();
  });
  on(stepsHost, 'click', '[data-sd-add]', () => {
    syncSteps();
    S.steps.push({ name: '', assignee_type: 'creator', duration_days: 1, is_final: 0, step_key: `n${uid()}`, followers: [], follower_depts: [], _u: uid() });
    renderSteps(); renderFieldsDesigner();
    const ins = $$('[data-k=name]', stepsHost); if (ins.length) ins[ins.length - 1].focus();
  });
  on(stepsHost, 'click', '[data-sd-mv]', (e, b) => {
    syncSteps(); const i = sIdx(b); const k = i + Number(b.dataset.sdMv);
    if (k < 0 || k >= S.steps.length) return;
    [S.steps[i], S.steps[k]] = [S.steps[k], S.steps[i]]; renderSteps(); renderFieldsDesigner();
  });
  on(stepsHost, 'click', '[data-sd-del]', async (e, b) => {
    syncSteps();
    const i = sIdx(b); const s = S.steps[i];
    const fc = fieldCount(s.step_key);
    if (fc && !(await confirmDialog(`Bước “${s.name || i + 1}” có ${fc} trường dữ liệu. Xóa bước sẽ chuyển các trường này về “Trường chung”. Tiếp tục?`, { okText: 'Xóa bước', danger: true }))) return;
    S.fields.forEach((f) => { if (f.stage_key === s.step_key) { f.stage_key = ''; f.io = ''; } });
    if (S.start === s.step_key) S.start = '';
    S.steps.splice(i, 1); renderSteps(); renderFieldsDesigner();
  });

  // ---------------------------------------------------------------- Trường dữ liệu (nhóm theo bước, thu gọn / mở rộng)
  const groups = () => [{ key: '', title: 'Trường chung của phiếu' }, ...S.steps.map((s, i) => ({ key: s.step_key, title: `Bước ${i + 1}. ${s.name || '(chưa đặt tên)'}` }))];
  const uniqueKey = (base, self) => { let k = base; let n = 2; while (S.fields.some((f) => f !== self && f.key === k)) k = `${base.slice(0, 36)}_${n++}`; return k; };
  const fieldRow = (f) => html`<div data-fu="${f._u}" style="border:1px solid var(--border);border-radius:8px;padding:6px 8px;margin-bottom:6px;background:${f.type === 'title' ? 'var(--surface-2)' : 'transparent'}">
    <div class="row wrap">
      <input data-k="label" value="${f.label || ''}" placeholder="${f.type === 'title' ? 'Tiêu đề nhóm, VD: ĐỊA CHỈ GIẢI TỎA' : 'Tên trường, VD: Số tờ'}" style="flex:2;min-width:180px${f.type === 'title' ? ';font-weight:700' : ''}">
      <select data-k="type" style="width:auto">${Object.entries(meta.fieldTypes).filter(([k]) => k !== 'money' || f.type === 'money').filter(([k]) => k !== 'number' || f.type === 'number').map(([k, l]) => html`<option value="${k}" ${f.type === k ? raw('selected') : ''}>${l}</option>`)}</select>
      ${f.stage_key ? html`<select data-k="io" style="width:auto" title="Đầu vào: nhập khi phiếu vào bước; Đầu ra: nhập trước khi chuyển khỏi bước">${Object.entries(ioLabel).map(([k, l]) => html`<option value="${k}" ${(f.io || 'output') === k ? raw('selected') : ''}>${l}</option>`)}</select>` : ''}
      ${f.type !== 'title' ? html`<label class="check small"><input type="checkbox" data-k="required" ${f.required ? raw('checked') : ''}> Bắt buộc</label>` : ''}
      <div class="ml-auto row"><button type="button" class="btn xs ghost" data-fd-more title="Mã trường, hướng dẫn, chuyển nhóm">${icon('settings', 'sm')}</button>
        <button type="button" class="btn xs ghost" data-fd-mv="-1" title="Lên">↑</button><button type="button" class="btn xs ghost" data-fd-mv="1" title="Xuống">↓</button>
        <button type="button" class="btn xs ghost" data-fd-del title="Xóa trường">${icon('trash', 'sm')}</button></div></div>
    <div class="row wrap" style="margin-top:6px;${f._x ? '' : 'display:none'}" data-more>
      <span class="small muted">Mã</span><input data-k="key" value="${f.key || ''}" style="width:170px" class="small" title="Chữ thường không dấu, số, gạch dưới — dùng khi chuyển tiếp (sao chép trường cùng mã) và nhập CSV">
      <input data-k="help" value="${f.help || ''}" placeholder="Hướng dẫn nhập (không bắt buộc)" style="flex:1;min-width:180px">
      <span class="small muted">Nhóm</span><select data-k="stage_key" style="width:auto">${groups().map((g) => html`<option value="${g.key}" ${(f.stage_key || '') === g.key ? raw('selected') : ''}>${g.title}</option>`)}</select></div>
    ${SELECTS.includes(f.type) ? html`<div style="margin-top:6px"><textarea data-k="options" rows="3" placeholder="Các lựa chọn — mỗi dòng một lựa chọn">${f.options || ''}</textarea></div>` : ''}</div>`;
  function renderFieldsDesigner() {
    fieldsHost.innerHTML = String(html`${groups().map((g) => {
      const list = S.fields.filter((f) => (f.stage_key || '') === g.key);
      const req = list.filter((f) => f.required && f.type !== 'title').length;
      const inp = list.filter((f) => f.io === 'input').length;
      return html`<details class="mb" data-g="${g.key}" ${openGroups.has(g.key) ? raw('open') : ''} style="border:1px solid var(--border);border-radius:8px">
        <summary style="cursor:pointer;padding:8px 12px" class="row wrap"><b>${g.title}</b><span class="small muted">${list.filter((f) => f.type !== 'title').length} trường${req ? `, ${req} bắt buộc` : ''}${inp ? `, ${inp} đầu vào` : ''}</span></summary>
        <div style="padding:4px 12px 10px">${list.map(fieldRow)}
          <div class="row"><button type="button" class="btn xs" data-fd-add="${g.key}">${icon('plus', 'sm')} Thêm trường</button>
            <button type="button" class="btn xs ghost" data-fd-add="${g.key}" data-title="1">${icon('plus', 'sm')} Tiêu đề nhóm</button></div></div></details>`;
    })}`);
    applyFilter();
  }
  const fOf = (node) => S.fields.find((f) => f._u === node.closest('[data-fu]').dataset.fu);
  fieldsHost.addEventListener('toggle', (e) => { const d = e.target; if (d.dataset && d.dataset.g !== undefined) { if (d.open) openGroups.add(d.dataset.g); else openGroups.delete(d.dataset.g); } }, true);
  fieldsHost.addEventListener('input', (e) => {
    const k = e.target.dataset.k; if (!k || !e.target.closest('[data-fu]')) return;
    const f = fOf(e.target);
    if (k === 'label') {
      f.label = e.target.value;
      if (!f._manual) { f.key = uniqueKey(slugKey(f.label), f); const ki = $('[data-k=key]', e.target.closest('[data-fu]')); if (ki) ki.value = f.key; }
    } else if (k === 'key') { f.key = e.target.value.trim().toLowerCase(); f._manual = true; }
    else if (k === 'help' || k === 'options') f[k] = e.target.value;
  });
  fieldsHost.addEventListener('change', (e) => {
    const k = e.target.dataset.k; if (!k || !e.target.closest('[data-fu]')) return;
    const f = fOf(e.target);
    if (k === 'required') f.required = e.target.checked;
    else if (k === 'io') f.io = e.target.value;
    else if (k === 'type') { f.type = e.target.value; if (f.type === 'title') f.required = false; renderFieldsDesigner(); }
    else if (k === 'stage_key') {
      f.stage_key = e.target.value; f.io = f.stage_key ? (f.io || 'output') : '';
      openGroups.add(f.stage_key); renderFieldsDesigner(); renderSteps();
    }
  });
  on(fieldsHost, 'click', '[data-fd-add]', (e, b) => {
    const g = b.dataset.fdAdd;
    const isTitle = !!b.dataset.title;
    const f = { label: '', key: '', type: isTitle ? 'title' : 'text', required: false, stage_key: g, io: g ? 'output' : '', options: '', _u: uid(), _manual: false };
    const lastIdx = S.fields.map((x) => x.stage_key || '').lastIndexOf(g);
    S.fields.splice(lastIdx + 1, 0, f);
    openGroups.add(g); renderFieldsDesigner(); renderSteps();
    const row = $(`[data-fu="${f._u}"] [data-k=label]`, fieldsHost); if (row) row.focus();
  });
  on(fieldsHost, 'click', '[data-fd-more]', (e, b) => { const f = fOf(b); f._x = !f._x; const m = $('[data-more]', b.closest('[data-fu]')); if (m) m.style.display = f._x ? '' : 'none'; });
  on(fieldsHost, 'click', '[data-fd-mv]', (e, b) => {
    const f = fOf(b); const dir = Number(b.dataset.fdMv);
    const i = S.fields.indexOf(f);
    let k = i + dir;
    while (k >= 0 && k < S.fields.length && (S.fields[k].stage_key || '') !== (f.stage_key || '')) k += dir;
    if (k < 0 || k >= S.fields.length) return;
    [S.fields[i], S.fields[k]] = [S.fields[k], S.fields[i]]; renderFieldsDesigner();
  });
  on(fieldsHost, 'click', '[data-fd-del]', (e, b) => { const f = fOf(b); S.fields.splice(S.fields.indexOf(f), 1); renderFieldsDesigner(); renderSteps(); });
  const filterInput = $('[data-ffilter]', el);
  function applyFilter() {
    const q = unaccent(filterInput.value.trim());
    $$('[data-fu]', fieldsHost).forEach((row) => {
      const f = S.fields.find((x) => x._u === row.dataset.fu);
      row.style.display = !q || unaccent(`${f.label} ${f.key}`).includes(q) ? '' : 'none';
    });
    if (q) $$('[data-g]', fieldsHost).forEach((d) => { d.open = $$('[data-fu]', d).some((r) => r.style.display !== 'none'); });
  }
  filterInput.addEventListener('input', applyFilter);
  on(el, 'click', '[data-act=fopen]', () => { groups().forEach((g) => openGroups.add(g.key)); renderFieldsDesigner(); });
  on(el, 'click', '[data-act=fclose]', () => { openGroups.clear(); renderFieldsDesigner(); });
  renderSteps();
  renderFieldsDesigner();

  // ---------------------------------------------------------------- Kiểm tra, lưu
  const cleanFields = () => S.fields.map((f) => ({
    key: f.key || (f.type === 'title' ? uniqueKey(`tieu_de_${slugKey(f.label || 'nhom')}`.slice(0, 40), f) : ''), label: String(f.label || '').trim(), type: f.type,
    required: f.type === 'title' ? false : !!f.required, help: f.help || undefined, stage_key: f.stage_key || '', io: f.stage_key ? (f.io || 'output') : '',
    options: SELECTS.includes(f.type) ? String(f.options || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean) : undefined,
  }));
  function validateFields(list) {
    const keys = new Set();
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      if (!f.label) return `Trường thứ ${i + 1} chưa có tên`;
      if (!/^[a-z][a-z0-9_]{0,39}$/.test(f.key)) return `Mã trường của “${f.label}” không hợp lệ (chữ thường không dấu, số, gạch dưới; bắt đầu bằng chữ)`;
      if (keys.has(f.key)) return `Mã trường “${f.key}” bị trùng`;
      keys.add(f.key);
      if (SELECTS.includes(f.type) && !f.options.length) return `Trường “${f.label}” cần ít nhất một lựa chọn`;
    }
    return '';
  }
  on(el, 'click', '[data-act=preview]', () => {
    syncSteps();
    const fields = cleanFields();
    const start = S.steps.find((s) => s.step_key === S.start) || S.steps[0];
    const gen = fields.filter((f) => !f.stage_key);
    const inp = start ? fields.filter((f) => f.stage_key === start.step_key && f.io === 'input') : [];
    const m = modal({ title: `Xem trước biểu mẫu tạo phiếu: ${general.getValues().name || ''}`, size: 'lg', body: html`<div data-pv></div>`, footer: html`<button class="btn" data-close>Đóng</button>` });
    renderFields($('[data-pv]', m.el), [
      { name: 'title', label: 'Tiêu đề phiếu', required: true, full: true },
      ...(gen.length ? [{ type: 'section', label: 'Thông tin chung' }, ...toForm(gen)] : []),
      ...(inp.length ? [{ type: 'section', label: `Đầu vào bước bắt đầu: ${start.name}` }, ...toForm(inp)] : []),
      { name: 'description', label: 'Mô tả, ghi chú', type: 'textarea', rows: 2 },
    ]);
  });
  on(el, 'click', '[data-act=save]', async (e, b) => {
    const g = general.validate();
    if (!g) { toast('Vui lòng kiểm tra thông tin chung', 'warning'); return; }
    const a = adv.validate();
    if (!a) { toast('Vui lòng kiểm tra phần phân quyền, bộ đếm', 'warning'); return; }
    syncSteps();
    if (!S.steps.length) { toast('Quy trình cần ít nhất một bước', 'warning'); return; }
    const bad = S.steps.findIndex((s) => !String(s.name || '').trim() || (s.assignee_type === 'user' && !s.assignee_user_id) || (s.assignee_type === 'role' && !s.assignee_role) || (s.assignee_type === 'department' && !s.assignee_dept_id));
    if (bad >= 0) { toast(`Bước ${bad + 1}: cần nhập tên bước và chọn người phụ trách / vai trò / phòng`, 'warning'); return; }
    const fields = cleanFields();
    const err = validateFields(fields);
    if (err) { toast(err, 'warning'); return; }
    const body = {
      ...g, is_active: !!g.is_active, default_followers: g.default_followers || [],
      managers: a.managers || [], create_depts: (a.create_depts || []).map(Number), view_depts: (a.view_depts || []).map(Number),
      counter_enabled: !!a.counter_enabled, counter_pattern: a.counter_pattern || meta.defaultCounterPattern, counter_next: a.counter_next || 1, counter_reset: a.counter_reset || 'none',
      fail_reasons: a.fail_reasons || '', forwards: (a.forwards || []).map(Number), start_step_key: S.start || null,
      steps: S.steps.map((s) => ({
        id: s.id, step_key: s.step_key, name: String(s.name || '').trim(), description: s.description, assignee_type: s.assignee_type, assignee_user_id: s.assignee_user_id,
        assignee_role: s.assignee_role, assignee_dept_id: s.assignee_dept_id, duration_days: s.duration_days, is_final: s.is_final, followers: s.followers || [], follower_depts: s.follower_depts || [],
      })),
      fields,
    };
    b.disabled = true;
    try {
      let tid = t.id;
      if (isNew) tid = (await api.post('/workflow/templates', body)).id; else await api.put(`/workflow/templates/${t.id}`, body);
      toast('Đã lưu quy trình', 'success');
      ctx.navigate(`/workflow/templates/${tid}`);
    } catch (err2) { toastError(err2); b.disabled = false; }
  });
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    { label: t.is_active ? 'Ngừng sử dụng quy trình' : 'Áp dụng lại quy trình', icon: t.is_active ? 'lock' : 'unlock', onClick: async () => {
      try { await api.post(`/workflow/templates/${t.id}/status`, { is_active: !t.is_active }); toast('Đã cập nhật', 'success'); ctx.navigate(`/workflow/design/${t.id}`); } catch (err) { toastError(err); }
    } },
    { sep: true },
    { label: 'Xóa quy trình', icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog(`Xóa quy trình “${t.name}”? Chỉ xóa được khi chưa có phiếu nào.`, { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/workflow/templates/${t.id}`); toast('Đã xóa quy trình', 'success'); ctx.navigate('/workflow'); } catch (err) { toastError(err); }
    } },
  ]));
}

// =====================================================================================================================
// Nhập phiếu hàng loạt từ CSV
// =====================================================================================================================
function csvCell(v) { const s = String(v ?? ''); return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }
function saveText(name, text) {
  const url = URL.createObjectURL(new Blob([`﻿${text}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function importPage(el, ctx) {
  ctx.setTitle('Nhập phiếu từ CSV');
  const tpls = (await api.get('/workflow/templates', { lite: '1' })).filter((t) => t.can_import && t.is_active);
  const head = pageHead({ crumbs: html`<a href="#/workflow">Quy trình</a>`, title: 'Nhập phiếu hàng loạt từ CSV', sub: 'Chuyển hồ sơ từ Base hoặc bảng tính: chọn quy trình → chọn tệp → ghép cột với trường → kiểm tra thử → nhập' });
  if (!tpls.length) { el.innerHTML = String(html`${head}<div class="card">${empty('Bạn không quản lý quy trình nào để nhập phiếu', 'lock')}</div>`); return; }
  const st = { tid: Number(ctx.query.template_id) || tpls[0].id, csv: '', fileName: '', preview: null, mapping: [], result: null, start: null, allowMissing: false };
  if (!tpls.some((t) => t.id === st.tid)) st.tid = tpls[0].id;

  function render() {
    const pv = st.preview;
    const groupsOf = (targets) => {
      const gs = [];
      for (const x of targets) { let g = gs.find((y) => y.name === x.group); if (!g) { g = { name: x.group, items: [] }; gs.push(g); } g.items.push(x); }
      return gs;
    };
    el.innerHTML = String(html`${head}
    <div class="card mb"><div class="card-head">${icon('upload', 'sm')}<h3>1. Chọn quy trình và tệp CSV</h3></div><div class="card-body">
      <div class="row wrap"><select data-tpl style="width:auto;min-width:320px">${tpls.map((t) => html`<option value="${t.id}" ${t.id === st.tid ? raw('selected') : ''}>${t.name}</option>`)}</select>
        <label class="btn">${icon('paperclip', 'sm')} Chọn tệp CSV<input type="file" accept=".csv,text/csv" hidden data-file></label>
        <span class="small">${st.fileName ? html`<b>${st.fileName}</b>${pv ? ` — ${pv.total} dòng dữ liệu, ${pv.headers.length} cột, phân cách “${pv.delimiter}”` : ''}` : html`<span class="muted">Chưa chọn tệp</span>`}</span>
        <button class="btn sm ghost ml-auto" data-act="sample">${icon('download', 'sm')} Tải tệp CSV mẫu</button></div>
      <div class="small muted mt">Tệp CSV mã hóa UTF-8, dòng đầu là tiêu đề cột; phân cách bằng dấu phẩy, chấm phẩy hoặc tab. Ngày dạng dd/mm/yyyy; số tiền 1.234.567;
        chọn nhiều cách nhau bởi dấu “;”; người dùng ghi tên đăng nhập hoặc họ tên. Tệp xuất CSV của quy trình (nút “Xuất CSV kèm trường dữ liệu”) nhập lại được. Trường kiểu Tệp không nhập từ CSV.</div></div></div>
    ${pv ? html`<div class="card mb"><div class="card-head">${icon('columns', 'sm')}<h3>2. Ghép cột với trường dữ liệu</h3></div><div class="card-body">
      <div class="table-wrap"><table class="table"><thead><tr><th>Cột trong tệp</th><th>Dữ liệu mẫu</th><th style="min-width:300px">Ghép với</th></tr></thead><tbody>
      ${pv.headers.map((h, i) => html`<tr><td class="bold">${h || html`<span class="muted">(cột ${i + 1})</span>`}</td>
        <td class="small">${pv.sample.slice(0, 2).map((r) => html`<div class="ellipsis" style="max-width:320px">${r[i] || '—'}</div>`)}</td>
        <td><select data-map="${i}"><option value="">— Bỏ qua —</option>${groupsOf(pv.targets).map((g) => html`<optgroup label="${g.name}">${g.items.map((x) => html`<option value="${x.value}" ${st.mapping[i] === x.value ? raw('selected') : ''}>${x.label}${x.required ? ' *' : ''}</option>`)}</optgroup>`)}</select></td></tr>`)}
      </tbody></table></div>
      <div class="row wrap mt"><label class="small">Bước bắt đầu của phiếu <select data-start style="width:auto">${pv.steps.map((s) => html`<option value="${s.id}" ${s.id === st.start ? raw('selected') : ''}>${stepTitle(s)}</option>`)}</select></label>
        <label class="check small"><input type="checkbox" data-missing ${st.allowMissing ? raw('checked') : ''}> Cho phép thiếu trường bắt buộc (bổ sung sau — bị chặn khi chuyển bước)</label>
        <div class="ml-auto row"><button class="btn" data-act="dry">${icon('eye', 'sm')} Kiểm tra thử</button><button class="btn primary" data-act="run">${icon('upload', 'sm')} Nhập ${pv.total} phiếu</button></div></div>
    </div></div>` : ''}
    ${st.result ? html`<div class="card"><div class="card-head">${icon('list', 'sm')}<h3>3. Kết quả ${st.result.dry_run ? '(kiểm tra thử — chưa ghi dữ liệu)' : ''}</h3></div><div class="card-body">
      <div class="row wrap mb">${badge(`${st.result.created} dòng ${st.result.dry_run ? 'hợp lệ' : 'đã tạo phiếu'}`, 'green')}${st.result.failed ? badge(`${st.result.failed} dòng lỗi`, 'red') : ''}
        <span class="small muted">Bắt đầu tại bước ${stepTitle(st.result.start_step)}</span>
        ${st.result.failed ? html`<button class="btn sm ml-auto" data-act="errcsv">${icon('download', 'sm')} Tải danh sách dòng lỗi</button>` : ''}</div>
      <div class="table-wrap" style="max-height:480px;overflow:auto"><table class="table"><thead><tr><th class="num">Dòng</th><th>Tiêu đề</th><th>Kết quả</th></tr></thead><tbody>
      ${st.result.results.map((x) => html`<tr><td class="num">${x.line}</td><td>${x.title || html`<span class="muted">—</span>`}</td>
        <td class="small">${x.ok ? html`${badge(st.result.dry_run ? 'Hợp lệ' : 'Đã tạo', 'green')} ${x.id ? html`<a href="#/workflow/jobs/${x.id}">${x.code}</a>` : x.code}${x.counter_no ? `, số ${x.counter_no}` : ''}${x.assignee_name ? `, giao ${x.assignee_name}` : ''}`
    : html`${badge('Lỗi', 'red')} <span class="text-danger">${x.error}</span>`}</td></tr>`)}</tbody></table></div></div></div>` : ''}`);
  }
  async function loadPreview() {
    if (!st.csv) return;
    try {
      st.preview = await api.post('/workflow/import/preview', { template_id: st.tid, csv: st.csv });
      st.mapping = st.preview.suggestions.slice();
      st.start = st.preview.start_step_id;
      st.result = null;
    } catch (e) { toastError(e); st.preview = null; }
    render();
  }
  async function run(dry) {
    if (!st.mapping.includes('__title')) { toast('Cần ghép một cột với “Tiêu đề phiếu”', 'warning'); return; }
    if (!dry && !(await confirmDialog(`Tạo ${st.preview.total} phiếu trong quy trình đã chọn? (Nên “Kiểm tra thử” trước.)`, { okText: 'Nhập phiếu' }))) return;
    const btns = $$('[data-act=dry],[data-act=run]', el); btns.forEach((x) => { x.disabled = true; });
    try {
      st.result = await api.post('/workflow/import', { template_id: st.tid, csv: st.csv, mapping: st.mapping, start_step_id: st.start, allow_missing: st.allowMissing, dry_run: dry });
      toast(dry ? `Kiểm tra xong: ${st.result.created} hợp lệ, ${st.result.failed} lỗi` : `Đã tạo ${st.result.created} phiếu${st.result.failed ? `, ${st.result.failed} dòng lỗi` : ''}`, st.result.failed ? 'warning' : 'success', 6000);
    } catch (e) { toastError(e); }
    render();
  }
  on(el, 'change', '[data-tpl]', (e, s) => { st.tid = Number(s.value); ctx.setQuery({ template_id: st.tid }, { replace: false }); });
  on(el, 'change', '[data-file]', async (e, inp) => {
    const f = inp.files[0]; if (!f) return;
    if (f.size > 5 * 1024 * 1024) { toast('Tệp CSV quá lớn (tối đa 5 MB)', 'warning'); return; }
    st.fileName = f.name; st.csv = await f.text();
    loadPreview();
  });
  on(el, 'change', '[data-map]', (e, s) => { st.mapping[Number(s.dataset.map)] = s.value; });
  on(el, 'change', '[data-start]', (e, s) => { st.start = Number(s.value); });
  on(el, 'change', '[data-missing]', (e, c) => { st.allowMissing = c.checked; });
  on(el, 'click', '[data-act=dry]', () => run(true));
  on(el, 'click', '[data-act=run]', () => run(false));
  on(el, 'click', '[data-act=errcsv]', () => {
    const rows = st.result.results.filter((x) => !x.ok);
    saveText(`dong-loi-nhap-phieu-${Date.now()}.csv`, ['Dòng,Tiêu đề,Lỗi', ...rows.map((x) => [x.line, x.title, x.error].map(csvCell).join(','))].join('\r\n'));
  });
  on(el, 'click', '[data-act=sample]', async () => {
    try {
      const t = await api.get(`/workflow/templates/${st.tid}`);
      const start = startStepOf(t);
      const cols = ['Tiêu đề phiếu', 'Mô tả, ghi chú', 'Người tạo', 'Người xử lý',
        ...t.fields.filter((f) => !['title', 'file'].includes(f.type) && (!f.stage_key || (start && f.stage_key === start.step_key && f.io === 'input'))).map((f) => f.label)];
      saveText(`mau-nhap-phieu-${t.code || 'qt'}.csv`, cols.map(csvCell).join(','));
    } catch (err) { toastError(err); }
  });
  render();
}

// =====================================================================================================================
// Thống kê theo người xử lý
// =====================================================================================================================
async function statsPage(el, ctx) {
  ctx.setTitle('Thống kê người xử lý quy trình');
  const q = ctx.query;
  const y = new Date().getFullYear();
  const from = q.from || `${y}-01-01`;
  const to = q.to || localYmd();
  const [d, tpls] = await Promise.all([
    api.get('/workflow/stats/handlers', { from, to, template_id: q.template_id, department_id: q.department_id }),
    api.get('/workflow/templates', { lite: '1' }),
  ]);
  const T = d.totals;
  const rateCell = (r) => (r === null || r === undefined ? html`<span class="muted">—</span>`
    : html`<div style="min-width:110px">${progressBar(r, r >= 90 ? 'green' : r >= 70 ? '' : 'red')}<div class="small ${r < 70 ? 'text-danger' : 'muted'}">${fmtNum(r, 1)}%</div></div>`);
  const card = (ic, val, lbl, tone = '') => html`<div class="card stat ${tone}"><div class="ic">${icon(ic)}</div><div><div class="val">${val}</div><div class="lbl">${lbl}</div></div></div>`;
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/workflow">Quy trình</a>`, title: 'Thống kê theo người xử lý',
    sub: 'Số phiếu đang xử lý, lượt xử lý đúng hạn và quá hạn, thời gian xử lý trung bình của từng người (trong phạm vi phiếu bạn được xem)',
    actions: html`<button class="btn" data-act="csv">${icon('download', 'sm')} Xuất CSV</button><button class="btn" data-act="print">${icon('printer', 'sm')} In</button>`,
  })}
  <div class="filters">
    <label>Xử lý từ <input type="date" value="${from}" data-f="from"></label><label>đến <input type="date" value="${to}" data-f="to"></label>
    <select data-f="template_id"><option value="">Mọi quy trình</option>${tpls.map((t) => html`<option value="${t.id}" ${String(t.id) === q.template_id ? raw('selected') : ''}>${t.name}</option>`)}</select>
    <select data-f="department_id"><option value="">Mọi phòng</option>${store.depts.map((x) => html`<option value="${x.id}" ${String(x.id) === q.department_id ? raw('selected') : ''}>${x.name}</option>`)}</select></div>
  <div class="grid mb" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">
    ${card('workflow', T.active, 'Phiếu đang xử lý', 'tone-cyan')}${card('alert', T.active_overdue, 'Đang quá hạn bước', 'tone-red')}
    ${card('check', T.processed, 'Lượt đã xử lý trong kỳ', 'tone-green')}${card('clock', T.rate === null ? '—' : `${fmtNum(T.rate, 1)}%`, `Đúng hạn ${T.on_time}, quá hạn ${T.late}`, 'tone-violet')}</div>
  ${d.rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Người xử lý</th><th class="num">Đang xử lý</th><th class="num">Đang quá hạn</th><th class="num">Đã xử lý</th>
    <th class="num">Đúng hạn</th><th class="num">Quá hạn</th><th>Tỷ lệ đúng hạn</th><th class="num">Không có hạn</th><th class="num">TG xử lý TB</th><th class="num">Ủy quyền xử lý thay</th></tr></thead><tbody>
    ${d.rows.map((x) => html`<tr class="clickable" data-uid="${x.user_id}"><td>${userCell(x.user_id, x.department_name)}</td><td class="num">${x.active}</td>
      <td class="num ${x.active_overdue ? 'text-danger bold' : ''}">${x.active_overdue}</td><td class="num">${x.processed}</td><td class="num">${x.on_time}</td>
      <td class="num ${x.late ? 'text-warning' : ''}">${x.late}</td><td>${rateCell(x.rate)}</td><td class="num">${x.no_due}</td>
      <td class="num nowrap">${fmtHours(x.avg_hours)}</td><td class="num">${x.delegated || ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Chưa có dữ liệu trong kỳ', 'bar-chart')}</div>`}
  <p class="small muted mt">Lượt xử lý: mỗi lần phiếu dừng ở một bước và được chuyển đi (chuyển bước, trả về, hoàn thành, thất bại, hủy) trong kỳ; không tính lượt “giao lại”.
    Đúng hạn: kết thúc lượt trước hạn bước. Lượt do người được ủy quyền xử lý thay vẫn tính cho người được giao. Bấm một dòng để xem các phiếu người đó đang xử lý.</p>`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-act=csv]', () => download(`/api/workflow/stats/handlers${qs({ from, to, template_id: q.template_id, department_id: q.department_id, format: 'csv' })}`));
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-uid]', (e, tr) => {
    if (Number(tr.dataset.uid) === store.me.id) ctx.navigate('/workflow?scope=mine&tab=active');
    else ctx.navigate(`/workflow${qs({ scope: 'visible', tab: 'active', template_id: q.template_id })}`);
  });
}

// =====================================================================================================================
// Mẫu in phiếu quy trình (.print-sheet)
// =====================================================================================================================
function printValue(f, v, fm = {}) {
  if (f.type === 'checkbox') return v ? 'Có' : 'Không';
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return '';
  switch (f.type) {
    case 'money': case 'currency': return fmtMoney(v);
    case 'int': case 'float': case 'number': return fmtNum(v, 4);
    case 'date': return fmtDate(v);
    case 'datetime': return fmtDateTime(v);
    case 'user': return (store.user(v) || {}).full_name || `#${v}`;
    case 'users': return (Array.isArray(v) ? v : [v]).map((id) => (store.user(id) || {}).full_name || `#${id}`).join(', ');
    case 'select_multi': return (Array.isArray(v) ? v : [v]).join(', ');
    case 'file': return (Array.isArray(v) ? v : []).map((id) => (fm[id] || {}).original_name).filter(Boolean).join('; ');
    default: return String(v);
  }
}
function printFields(fields, data, fm) {
  const list = (fields || []);
  if (!list.filter((f) => f.type !== 'title').length) return '';
  return html`<table style="margin:4px 0 8px"><tbody>${list.map((f) => (f.type === 'title'
    ? html`<tr><td colspan="2"><b>${f.label}</b></td></tr>`
    : html`<tr><td style="width:36%">${f.label}</td><td>${printValue(f, (data || {})[f.key], fm)}</td></tr>`))}</tbody></table>`;
}
async function printPage(el, ctx) {
  const j = await api.get(`/workflow/jobs/${ctx.params.id}`);
  ctx.setTitle(`In phiếu ${j.code}`);
  const meta = store.meta || {};
  const fm = j.files_meta || {};
  const line = 'border-top:1px solid currentColor';
  const general = generalFields(j.fields);
  const stepData = j.steps.map((s) => ({ s, fields: stepFields(j.fields, s.step_key) })).filter((x) => x.fields.some((f) => f.type !== 'title'));
  const RESULT = Object.fromEntries(Object.entries(VISIT_RESULT).map(([k, [l]]) => [k, l]));
  const statusText = (JOB_STATUS[j.status] || [j.status])[0];
  const lastHandler = [...j.visits].reverse().find((v) => v.ended_by) || null;
  const statusLine = [statusText,
    j.status === 'active' && j.current_step ? `đang ở bước ${stepTitle(j.current_step)} (${j.assignee_name || ''} xử lý${j.step_due_at ? `, hạn ${fmtDateTime(j.step_due_at)}` : ''})` : '',
    j.completed_at ? `hoàn thành lúc ${fmtDateTime(j.completed_at)}` : '', j.failed_at ? `thất bại lúc ${fmtDateTime(j.failed_at)}: ${j.fail_reason || ''}` : '',
    j.cancelled_at ? `hủy lúc ${fmtDateTime(j.cancelled_at)}: ${j.cancel_reason || ''}` : ''].filter(Boolean).join(', ');
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/workflow">Quy trình</a> › <a href="#/workflow/jobs/${j.id}">${j.code}</a>`, title: `In phiếu ${j.code}`,
    sub: 'Xem trước bản in khổ A4: thông tin phiếu, các bước, người xử lý, thời điểm, trường dữ liệu',
    actions: html`<a class="btn" href="#/workflow/jobs/${j.id}">${icon('arrow-left', 'sm')} Quay lại</a><button class="btn primary" data-act="print">${icon('printer', 'sm')} In</button>`,
  })}</div>
  <div class="print-sheet">
    <div style="display:grid;grid-template-columns:42% 58%;text-align:center;line-height:1.35;font-size:12.5pt">
      <div>${String(meta.parentOrg || '').toUpperCase()}<br><b>${String(meta.orgName || '').toUpperCase()}</b><div style="width:35%;margin:3px auto 0;${line}"></div></div>
      <div><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><br><b>Độc lập - Tự do - Hạnh phúc</b><div style="width:48%;margin:3px auto 0;${line}"></div></div></div>
    <h3 style="margin:20px 0 2px;font-size:14pt">PHIẾU XỬ LÝ CÔNG VIỆC THEO QUY TRÌNH</h3>
    <div style="text-align:center;margin-bottom:12px">${j.template.name}</div>
    <table style="margin-bottom:8px"><tbody>
      <tr><td style="width:36%">Mã phiếu</td><td><b>${j.code}</b>${j.counter_no ? `, số phiếu ${j.counter_no}` : ''}</td></tr>
      <tr><td>Tiêu đề</td><td><b>${j.title}</b>${j.urgent ? ' (khẩn)' : ''}</td></tr>
      ${j.template.department_name ? html`<tr><td>Phòng phụ trách quy trình</td><td>${j.template.department_name}</td></tr>` : ''}
      <tr><td>Người tạo phiếu</td><td>${j.creator_name}, ${fmtDateTime(j.created_at)}</td></tr>
      <tr><td>Trạng thái</td><td>${statusLine}</td></tr>
      ${(j.tags || []).length ? html`<tr><td>Nhãn</td><td>${j.tags.join(', ')}</td></tr>` : ''}
      ${j.description ? html`<tr><td>Mô tả, ghi chú</td><td style="white-space:pre-wrap">${j.description}</td></tr>` : ''}
    </tbody></table>
    ${general.some((f) => f.type !== 'title') ? html`<div style="margin:10px 0 2px"><b>I. Thông tin chung</b></div>${printFields(general, j.data, fm)}` : ''}
    <div style="margin:10px 0 2px"><b>${general.some((f) => f.type !== 'title') ? 'II' : 'I'}. Các bước xử lý</b></div>
    <table><thead><tr><th style="width:5%">TT</th><th>Bước</th><th>Người xử lý</th><th>Nhận lúc</th><th>Kết thúc</th><th>Kết quả, ý kiến</th></tr></thead><tbody>
      ${j.visits.length ? j.visits.map((v, i) => html`<tr><td class="center">${i + 1}</td><td>${stepTitle({ step_no: v.step_no, name: v.step_name })}</td>
        <td>${v.assignee_name || ''}${v.ended_by && v.ended_by !== v.assignee_id ? html`<div style="font-size:11pt">Thực hiện: ${v.ended_by_name || ''}</div>` : ''}</td>
        <td>${fmtDateTime(v.started_at)}${v.due_at ? html`<div style="font-size:11pt">hạn ${fmtDate(v.due_at)}</div>` : ''}</td>
        <td>${v.ended_at ? fmtDateTime(v.ended_at) : 'Đang xử lý'}</td>
        <td>${v.result ? RESULT[v.result] || v.result : ''}${v.note ? html`<div style="white-space:pre-wrap">${v.note}</div>` : ''}</td></tr>`)
    : html`<tr><td colspan="6" class="center">Chưa có lượt xử lý</td></tr>`}</tbody></table>
    ${stepData.length ? html`<div style="margin:12px 0 2px"><b>${general.some((f) => f.type !== 'title') ? 'III' : 'II'}. Dữ liệu theo bước</b></div>
      ${stepData.map(({ s, fields }) => html`<div style="margin:6px 0 0"><i>Bước ${stepTitle(s)}</i></div>${printFields(fields, j.data, fm)}`)}` : ''}
    <div class="sign-row" style="grid-template-columns:1fr 1fr;page-break-inside:avoid;margin-top:18px">
      <div><b>NGƯỜI TẠO PHIẾU</b><br><i>(Ký, ghi rõ họ tên)</i><div style="height:80px"></div><b>${j.creator_name}</b></div>
      <div><b>${j.status === 'active' ? 'NGƯỜI ĐANG XỬ LÝ' : 'NGƯỜI XỬ LÝ CUỐI'}</b><br><i>(Ký, ghi rõ họ tên)</i><div style="height:80px"></div>
        <b>${j.status === 'active' ? j.assignee_name || '' : (lastHandler ? lastHandler.ended_by_name || lastHandler.assignee_name : j.assignee_name || '')}</b></div></div>
    <p style="margin-top:16px;font-size:11pt"><i>In từ Hệ thống Quản trị – Điều hành lúc ${fmtDateTime(new Date())}.</i></p>
  </div>`);
  on(el, 'click', '[data-act=print]', () => window.print());
}

export default {
  routes: [
    { path: '/workflow', render: homePage },
    { path: '/workflow/import', render: importPage },
    { path: '/workflow/templates/:id', render: boardPage },
    { path: '/workflow/jobs/:id', render: jobPage },
    { path: '/workflow/jobs/:id/print', render: printPage },
    { path: '/workflow/stats', render: statsPage },
    { path: '/workflow/design/:id?', render: designPage },
  ],
};
