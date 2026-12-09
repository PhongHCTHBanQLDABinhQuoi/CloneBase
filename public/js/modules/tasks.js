// Giao diện module CÔNG VIỆC: việc của tôi, danh sách/Kanban/Gantt/Lịch tháng, chi tiết công việc, nhân bản, dự án và mốc dự án,
// báo cáo thống kê. Đợt 3: trường tùy chỉnh theo dự án, phụ thuộc công việc (đường nối trên Gantt), các thẻ của trang dự án
// (Tổng quan, Thảo luận, Tài liệu, Hoạt động, Báo cáo tiến độ, Cấu hình), chế độ xem đã lưu, cột hiển thị, nhóm theo,
// thao tác hàng loạt, nhãn và cờ, ma trận Eisenhower, nhân viên của tôi, nhập từ Excel, mẫu dự án, mã công việc.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, avatar, avatars, userCell, badge, statusBadge, fmtDate, fmtDateTime, relTime, daysLeft, pageHead, tabs,
  empty, formModal, confirmDialog, promptDialog, toast, toastError, progressBar, textToHtml, qs, todayStr, addDays, dropdownMenu, fmtNum,
  ymd, fmtTime, modal, renderFields, loadCss, debounce, fmtSize,
} from '../core/ui.js';
import { mountAttachments, mountComments, historyTimeline, fileLink } from '../core/components.js';

export const STATUS = {
  todo: ['Chưa thực hiện', 'gray'], doing: ['Đang thực hiện', 'blue'], review: ['Chờ duyệt kết quả', 'violet'],
  done: ['Hoàn thành', 'green'], cancelled: ['Đã hủy', 'gray'],
};
export const PRIORITY = { low: ['Thấp', 'gray'], normal: ['Bình thường', 'blue'], high: ['Cao', 'orange'], urgent: ['Khẩn', 'red'] };
const PRIORITY_OPTS = Object.entries(PRIORITY).map(([value, [label]]) => ({ value, label }));
const FIELD_TYPES = {
  text: 'Văn bản ngắn', textarea: 'Văn bản dài', int: 'Số nguyên', decimal: 'Số thập phân', money: 'Tiền (đồng)', date: 'Ngày', datetime: 'Ngày giờ',
  select: 'Chọn một', multiselect: 'Chọn nhiều', checkbox: 'Ô đánh dấu', user: 'Người dùng', file: 'Tệp', heading: 'Tiêu đề nhóm',
};
const CHOICE_TYPES = ['select', 'multiselect', 'checkbox'];
const DEP_TYPES = { FS: 'Kết thúc, rồi bắt đầu', SS: 'Cùng bắt đầu', FF: 'Cùng kết thúc', SF: 'Bắt đầu, rồi kết thúc' };
const DEP_HELP = {
  FS: 'Việc sau chỉ bắt đầu khi việc trước đã hoàn thành', SS: 'Việc sau chỉ bắt đầu khi việc trước đã bắt đầu',
  FF: 'Việc sau chỉ hoàn thành khi việc trước đã hoàn thành', SF: 'Việc sau chỉ hoàn thành khi việc trước đã bắt đầu',
};
const TONES = { blue: 'Xanh dương', green: 'Xanh lá', orange: 'Cam', red: 'Đỏ', violet: 'Tím', cyan: 'Xanh ngọc', gray: 'Xám' };
const useCss = () => loadCss('/css/m-tasks.css');

// ------------------------------------------------------------------ Tiện ích chung
/** Tải tệp từ máy chủ (báo lỗi rõ ràng khi hết phiên / không có quyền). */
async function saveFile(url) {
  let res;
  try { res = await fetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'qtdh' } }); } catch (_) { toast('Không kết nối được máy chủ. Kiểm tra mạng.', 'error'); return; }
  if (!res.ok) {
    let msg = `Lỗi ${res.status}`;
    try { const j = await res.json(); if (j && j.error) msg = j.error; } catch (_) { /* không phải JSON */ }
    toast(msg, 'error', 5500); return;
  }
  const blob = await res.blob();
  const m = /filename\*=UTF-8''([^;]+)/i.exec(res.headers.get('content-disposition') || '');
  let name = 'du-lieu.xlsx';
  try { if (m) name = decodeURIComponent(m[1]); } catch (_) { /* giữ tên mặc định */ }
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = href; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30000);
}
/** Menu chọn định dạng xuất danh sách: Excel hoặc CSV. */
function exportMenu(anchor, baseUrl) {
  const sep = baseUrl.includes('?') ? '&' : '?';
  dropdownMenu(anchor, [
    { header: 'Xuất danh sách' },
    { label: 'Excel (.xlsx)', icon: 'download', onClick: () => saveFile(`${baseUrl}${sep}format=xlsx`) },
    { label: 'CSV (mở bằng Excel)', icon: 'file-text', onClick: () => saveFile(`${baseUrl}${sep}format=csv`) },
  ]);
}
const warnToast = (r) => {
  if (r && r.warnings && r.warnings.length) toast(r.warnings.join('. '), 'warning', 8000);
  if (r && r.shifted && r.shifted.length) toast(`Đã tự dời ngày ${r.shifted.length} công việc phụ thuộc: ${r.shifted.map((x) => `${x.code} (${x.days} ngày)`).join(', ')}`, 'info', 8000);
};

// Nhãn (dùng chung toàn cơ quan)
let LABELS = null;
async function labelsList(force = false) {
  if (!LABELS || force) { try { LABELS = await api.get('/tasks/labels'); } catch (_) { LABELS = []; } }
  return LABELS;
}
function labelChips(ids) {
  if (!ids || !ids.length || !LABELS) return '';
  return ids.map((id) => LABELS.find((l) => l.id === id)).filter(Boolean).map((l) => html`<span class="badge ${TONES[l.tone] ? l.tone : 'blue'} tk-label">${l.name}</span>`);
}
const flagBadges = (t) => html`${t.is_urgent ? badge('Khẩn cấp', 'red') : ''}${t.is_important ? badge('Quan trọng', 'orange') : ''}`;
let CONFIG = null;
async function taskConfig() { if (!CONFIG) { try { CONFIG = await api.get('/tasks/config'); } catch (_) { CONFIG = { code_prefix: 'CV' }; } } return CONFIG; }

function dueLabel(t) {
  if (!t.due_date) return html`<span class="muted">Không thời hạn</span>`;
  const dl = daysLeft(t.due_date);
  const txt = fmtDateTime(t.due_date);
  if (t.overdue) return html`<span class="text-danger bold">${icon('alert', 'sm')} ${txt} (quá ${-dl || 0} ngày)</span>`;
  if (['todo', 'doing'].includes(t.status) && dl !== null && dl <= 1) return html`<span class="text-warning bold">${txt}</span>`;
  return html`<span>${txt}</span>`;
}
function taskStatus(t) { return t.overdue ? html`${statusBadge(STATUS, t.status)} ${badge('Quá hạn', 'red')}` : statusBadge(STATUS, t.status); }
const codeOf = (t) => t.code || `#${t.id}`;

// ------------------------------------------------------------------ Trường tùy chỉnh
const projFieldCache = new Map();
async function projectFieldsOf(pid) {
  if (!pid) return [];
  if (!projFieldCache.has(pid)) { try { projFieldCache.set(pid, await api.get(`/tasks/projects/${pid}/fields`)); } catch (_) { projFieldCache.set(pid, []); } }
  return projFieldCache.get(pid);
}
const cfName = (f) => `cf_${f.id}`;
function cfSpecs(fields) {
  return fields.map((f) => {
    const b = { name: cfName(f), label: f.name, help: f.help || undefined, required: !!f.required };
    switch (f.type) {
      case 'heading': return { name: cfName(f), type: 'html', html: html`<div class="section-title" data-cf-head="${f.id}">${f.name}</div>` };
      case 'textarea': return { ...b, type: 'textarea', rows: 3 };
      case 'int': return { ...b, type: 'number', step: 1 };
      case 'decimal': return { ...b, type: 'number', step: 'any' };
      case 'money': return { ...b, type: 'number', step: 'any', help: f.help || 'Đơn vị: đồng' };
      case 'date': return { ...b, type: 'date' };
      case 'datetime': return { ...b, type: 'datetime' };
      case 'select': return { ...b, type: 'select', options: f.options.map((o) => ({ value: o, label: o })) };
      case 'multiselect': return { ...b, type: 'checks', options: f.options.map((o) => ({ value: o, label: o })) };
      case 'checkbox': return { ...b, type: 'checkbox', checkLabel: f.help || 'Có', help: undefined, required: false };
      case 'user': return { ...b, type: 'user' };
      case 'file': return { ...b, type: 'files' };
      default: return { ...b, type: 'text', maxlength: 500 };
    }
  });
}
/** Trường hiển thị theo điều kiện (giống máy chủ). vals: giá trị biểu mẫu { cf_id: ... }. */
function cfVisible(fields, vals) {
  const byId = new Map(fields.map((f) => [f.id, f])); const memo = new Map();
  const cur = (f) => {
    const v = vals[cfName(f)];
    if (f.type === 'multiselect') return (v || []).map(String);
    if (f.type === 'checkbox') return [v ? '1' : '0'];
    return v === null || v === undefined || v === '' ? [] : [String(v)];
  };
  const vis = (f, d = 0) => {
    if (memo.has(f.id)) return memo.get(f.id);
    let ok = true;
    if (f.cond_field_id && d < 20) { const p = byId.get(f.cond_field_id); if (p) ok = vis(p, d + 1) && (f.cond_values || []).some((c) => cur(p).includes(String(c))); }
    memo.set(f.id, ok); return ok;
  };
  return new Set(fields.filter((f) => vis(f)).map((f) => f.id));
}
/** Dựng ô nhập trường tùy chỉnh vào host; trả { collect() → {fieldId: giáTrị} hoặc null nếu thiếu }. */
function mountCf(host, fields, values = {}, files = []) {
  const init = {};
  for (const f of fields) {
    const v = values[f.id];
    if (v !== undefined && v !== null && f.type !== 'file') init[cfName(f)] = f.type === 'multiselect' ? v.map(String) : v;
  }
  const specs = cfSpecs(fields).map((s) => {
    if (s.type !== 'files') return s;
    const ids = values[Number(s.name.slice(3))] || [];
    return { ...s, initial: files.filter((x) => ids.includes(x.id)) };
  });
  const form = renderFields(host, specs, init);
  const refresh = () => {
    const vis = cfVisible(fields, form.getValues());
    for (const f of fields) {
      if (f.type === 'heading') { const h = $(`[data-cf-head="${f.id}"]`, host); if (h && h.parentElement) h.parentElement.style.display = vis.has(f.id) ? '' : 'none'; } else form.show(cfName(f), vis.has(f.id));
    }
  };
  host.addEventListener('change', refresh);
  host.addEventListener('input', debounce(refresh, 150));
  refresh();
  return {
    collect() {
      refresh();
      const vals = form.validate();
      if (!vals) return null;
      const vis = cfVisible(fields, vals);
      const out = {};
      for (const f of fields) {
        if (f.type === 'heading') continue;
        const v = vals[cfName(f)];
        out[f.id] = !vis.has(f.id) ? null : (f.type === 'checkbox' ? !!v : (v === undefined ? null : v));
      }
      return out;
    },
  };
}
function cfDisplay(f, v, files = []) {
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return html`<span class="muted">—</span>`;
  switch (f.type) {
    case 'checkbox': return v ? 'Có' : 'Không';
    case 'money': return `${fmtNum(v)} đồng`;
    case 'int': case 'decimal': return fmtNum(v, 4);
    case 'date': return fmtDate(v);
    case 'datetime': return fmtDateTime(v);
    case 'multiselect': return v.join(', ');
    case 'user': return userCell(v);
    case 'file': { const list = files.filter((x) => v.includes(x.id)); return list.length ? html`${list.map(fileLink)}` : html`<span class="muted">Có ${v.length} tệp</span>`; }
    case 'textarea': return html`<div class="pre">${textToHtml(v)}</div>`;
    default: return String(v);
  }
}

/** Hộp thoại giao việc / sửa công việc — dùng được từ module khác: import { openTaskForm } from './tasks.js' */
export async function openTaskForm({ values = {}, task = null, title } = {}) {
  useCss();
  let projects = [];
  try { projects = (await api.get('/tasks/projects', { status: 'active' })); } catch (_) { /* bỏ qua */ }
  const labels = await labelsList();
  if (task && task.project_id && !projects.some((p) => p.id === task.project_id)) projects.push({ id: task.project_id, name: task.project_name || `Dự án #${task.project_id}` });
  const isSub = !!(task ? task.parent_id : values.parent_id);
  const flagsOf = (x) => [x.is_urgent ? 'urgent' : null, x.is_important ? 'important' : null].filter(Boolean);
  const v = task ? { ...task, due_date: task.due_date, labels: (task.label_ids || []).map(String), flags: flagsOf(task) }
    : { priority: 'normal', start_date: todayStr(), require_approval: true, ...values, flags: flagsOf(values), labels: (values.labels || []).map(String) };
  const fields = [
    { name: 'title', label: 'Tên công việc', required: true, full: true, placeholder: 'Nêu rõ nội dung công việc' },
    { name: 'assignee_id', label: 'Người chủ trì thực hiện', type: 'user', required: true, help: 'Mỗi việc giao cho MỘT người chủ trì, chịu trách nhiệm chính' },
    { name: 'priority', label: 'Mức độ ưu tiên', type: 'select', options: PRIORITY_OPTS, required: true },
    { name: 'start_date', label: 'Ngày bắt đầu', type: 'date' },
    { name: 'due_date', label: 'Hạn hoàn thành', type: 'datetime', help: 'Để trống giờ thì hạn là 17:00 của ngày đó' },
    { name: 'collaborators', label: 'Người phối hợp', type: 'users' },
    { name: 'followers', label: 'Người theo dõi', type: 'users' },
    { name: 'expected_output', label: 'Sản phẩm đầu ra', full: true, placeholder: 'VD: Dự thảo Tờ trình; Báo cáo; Hồ sơ trình ký…' },
    { name: 'description', label: 'Mô tả, yêu cầu chi tiết', type: 'textarea', rows: 4 },
    { name: 'estimated_hours', label: 'Thời lượng định mức (giờ)', type: 'number', min: 0, step: 0.5, help: 'Số giờ làm việc dự kiến, dùng cho báo cáo tiến độ và mức tải' },
    { name: 'flags', label: 'Cờ ưu tiên', type: 'checks', options: [{ value: 'urgent', label: 'Khẩn cấp' }, { value: 'important', label: 'Quan trọng' }] },
    labels.length ? { name: 'labels', label: 'Nhãn', type: 'checks', options: labels.map((l) => ({ value: String(l.id), label: l.name })) } : null,
    projects.length && !isSub ? { name: 'project_id', label: 'Thuộc dự án / nhóm công việc', type: 'select', numeric: true, options: projects.map((p) => ({ value: p.id, label: p.name })), placeholder: '— Không thuộc dự án —' } : null,
    { name: '_cf', type: 'html', html: html`<div data-cf-host></div>` },
    !task ? { name: 'require_approval', label: 'Duyệt kết quả', type: 'checkbox', checkLabel: 'Người giao duyệt kết quả trước khi hoàn thành' } : null,
    !task ? { name: 'checklist', label: 'Các bước thực hiện (mỗi dòng một bước, không bắt buộc)', type: 'textarea', rows: 3 } : null,
    !task ? { name: 'file_ids', label: 'Tài liệu đính kèm', type: 'files' } : null,
  ].filter(Boolean);
  let curPid; let cf = null; let seq = 0;
  const cfVals = task ? (task.field_values || {}) : (values.fields || {});
  return formModal({
    title: title || (task ? 'Sửa công việc' : 'Giao việc'), size: 'lg', fields, values: v, submitText: task ? 'Lưu' : 'Giao việc',
    onChange: async (vals, form) => {
      const pid = isSub ? ((task ? task.project_id : values.project_id) || null) : (vals.project_id || null);
      if (pid === curPid) return;
      curPid = pid; const my = ++seq;
      const host = $('[data-cf-host]', form.container);
      const list = await projectFieldsOf(pid);
      if (my !== seq || !host) return;
      if (!list.length) { host.innerHTML = ''; cf = null; return; }
      host.innerHTML = String(html`<div class="section-title">Thông tin bổ sung của dự án</div><div data-cf-inner></div>`);
      cf = mountCf($('[data-cf-inner]', host), list, task && pid === task.project_id ? cfVals : (values.fields || {}), task ? (task.field_files || []) : []);
    },
    onSubmit: async (data) => {
      let fieldVals = null;
      if (cf) { fieldVals = cf.collect(); if (!fieldVals) { toast('Vui lòng nhập đủ các trường bắt buộc của dự án', 'warning'); return false; } }
      const body = { ...data };
      delete body._cf; delete body.flags;
      body.is_urgent = (data.flags || []).includes('urgent') ? 1 : 0;
      body.is_important = (data.flags || []).includes('important') ? 1 : 0;
      if (data.labels) body.labels = data.labels.map(Number);
      if (fieldVals) body.fields = fieldVals;
      if (!task) {
        body.checklist = (data.checklist || '').split('\n').map((s) => s.trim()).filter(Boolean);
        body.require_approval = data.require_approval ? 1 : 0;
        const r = await api.post('/tasks', { ...values, ...body });
        toast(`Đã giao việc ${r.code || ''}`, 'success');
        return r;
      }
      if ('project_id' in body && (body.project_id || null) === (task.project_id || null)) delete body.project_id;
      const r = await api.put(`/tasks/${task.id}`, body);
      toast('Đã lưu', 'success'); warnToast(r);
      return { id: task.id };
    },
  });
}

// ------------------------------------------------------------------ Danh sách (cột tùy chọn, nhóm theo, chọn nhiều)
const LIST_COLS = {
  code: { label: 'Mã', cls: 'nowrap', cell: (t) => html`<span class="tk-code">${codeOf(t)}</span>` },
  title: {
    label: 'Công việc',
    cell: (t) => html`<div class="bold">${t.title}</div><div class="small muted">${t.project_name ? html`${icon('folder', 'sm')} ${t.project_name}, ` : ''}${codeOf(t)}${t.sub_count ? `, ${t.sub_done}/${t.sub_count} việc con` : ''}${t.check_count ? `, ${t.check_done}/${t.check_count} bước` : ''}${t.comment_count ? html`, ${icon('message', 'sm')} ${t.comment_count}` : ''}</div>
      ${(t.label_ids && t.label_ids.length) || t.is_urgent || t.is_important ? html`<div class="tk-chips">${flagBadges(t)}${labelChips(t.label_ids)}</div>` : ''}`,
  },
  project: { label: 'Dự án', cls: 'small', cell: (t) => t.project_name || '' },
  section: { label: 'Nhóm việc', cls: 'small', cell: (t) => t.section_name || '' },
  assignee: { label: 'Chủ trì / Phối hợp', cell: (t) => html`${userCell(t.assignee_id)}${t.collaborator_ids && t.collaborator_ids.length ? html`<div class="mt0">${avatars(t.collaborator_ids, 4)}</div>` : ''}` },
  assigner: { label: 'Người giao', cls: 'small', cell: (t) => userCell(t.assigner_id) },
  start: { label: 'Bắt đầu', cls: 'nowrap small', cell: (t) => fmtDate(t.start_date) },
  due: { label: 'Hạn hoàn thành', cls: 'nowrap small', cell: dueLabel },
  priority: { label: 'Ưu tiên', cell: (t) => statusBadge(PRIORITY, t.priority) },
  flags: { label: 'Cờ', cell: flagBadges },
  labels: { label: 'Nhãn', cell: (t) => labelChips(t.label_ids) },
  hours: { label: 'Định mức (giờ)', cls: 'num', cell: (t) => (t.estimated_hours === null || t.estimated_hours === undefined ? '' : fmtNum(t.estimated_hours, 1)) },
  progress: { label: 'Tiến độ', cell: (t) => html`<div style="min-width:100px">${progressBar(t.progress, t.status === 'done' ? 'green' : t.overdue ? 'red' : '')}<div class="small muted">${t.progress}%</div></div>` },
  status: { label: 'Trạng thái', cell: taskStatus },
};
const DEFAULT_COLS = ['title', 'assignee', 'assigner', 'due', 'priority', 'progress', 'status'];
const GROUPS = { '': 'Không nhóm', status: 'Trạng thái', assignee: 'Người chủ trì', project: 'Dự án', section: 'Nhóm việc', priority: 'Mức ưu tiên', due_month: 'Tháng của hạn', label: 'Nhãn' };
function groupRows(rows, by) {
  if (!by || !GROUPS[by]) return [{ key: '', label: '', rows }];
  const map = new Map();
  const add = (key, label, sort, t) => { if (!map.has(key)) map.set(key, { key, label, sort, rows: [] }); map.get(key).rows.push(t); };
  for (const t of rows) {
    if (by === 'status') add(t.status, (STATUS[t.status] || [t.status])[0], Object.keys(STATUS).indexOf(t.status), t);
    else if (by === 'assignee') add(`u${t.assignee_id}`, t.assignee_name || 'Chưa có người chủ trì', t.assignee_name ? `1${t.assignee_name}` : '2', t);
    else if (by === 'project') add(`p${t.project_id || 0}`, t.project_name || 'Không thuộc dự án', t.project_id ? `1${t.project_name}` : '2', t);
    else if (by === 'section') add(`s${t.section_id || 0}`, t.section_name || 'Chưa phân nhóm', t.section_id || 1e9, t);
    else if (by === 'priority') add(t.priority, (PRIORITY[t.priority] || [t.priority])[0], ['urgent', 'high', 'normal', 'low'].indexOf(t.priority), t);
    else if (by === 'due_month') { const k = t.due_date ? t.due_date.slice(0, 7) : '9999'; add(k, t.due_date ? `Tháng ${Number(k.slice(5))}/${k.slice(0, 4)}` : 'Không thời hạn', k, t); }
    else if (by === 'label') {
      const l = (t.label_ids || []).map((id) => (LABELS || []).find((x) => x.id === id)).filter(Boolean)[0];
      add(l ? `l${l.id}` : 'l0', l ? l.name : 'Không có nhãn', l ? `1${l.name}` : '2', t);
    }
  }
  return [...map.values()].sort((a, b) => (typeof a.sort === 'number' && typeof b.sort === 'number' ? a.sort - b.sort : String(a.sort).localeCompare(String(b.sort), 'vi')));
}
/** Bảng công việc: cols (khóa cột, kể cả cf_<id>), group (nhóm theo), select (ô chọn nhiều), fields (trường tùy chỉnh của dự án). */
function taskTable(rows, { cols = DEFAULT_COLS, group = '', select = false, fields = [] } = {}) {
  if (!rows.length) return html`<div class="card">${empty('Không có công việc nào', 'check-square')}</div>`;
  const fById = new Map(fields.map((f) => [`cf_${f.id}`, f]));
  const defs = cols.map((k) => (LIST_COLS[k] ? { key: k, ...LIST_COLS[k] } : fById.has(k) ? { key: k, label: fById.get(k).name, cls: 'small', cell: (t) => cfDisplay(fById.get(k), (t.cf || {})[fById.get(k).id]) } : null)).filter(Boolean);
  const n = defs.length + (select ? 1 : 0);
  const row = (t) => html`<tr class="clickable" data-tid="${t.id}">${select ? html`<td class="sel"><input type="checkbox" data-sel="${t.id}" aria-label="Chọn ${t.title}"></td>` : ''}
    ${defs.map((d) => html`<td class="${d.cls || ''}">${d.cell(t)}</td>`)}</tr>`;
  return html`<div class="table-wrap"><table class="table tk-table"><thead><tr>${select ? html`<th class="sel"><input type="checkbox" data-selall aria-label="Chọn tất cả"></th>` : ''}${defs.map((d) => html`<th class="${d.cls === 'num' ? 'num' : ''}">${d.label}</th>`)}</tr></thead>
    <tbody>${groupRows(rows, group).map((g) => html`${g.label ? html`<tr class="tk-group"><td colspan="${n}">${g.label} <span class="muted">(${g.rows.length})</span></td></tr>` : ''}${g.rows.map(row)}`)}</tbody></table></div>`;
}
function kcard(t) {
  return html`<div class="kcard ${t.overdue ? 'overdue' : ''}" draggable="true" data-tid="${t.id}"><div class="kt">${t.title}</div>
    <div class="km"><span class="tk-code">${codeOf(t)}</span>${avatar(t.assignee_id, 'sm')}${t.due_date ? html`<span class="${t.overdue ? 'text-danger' : ''}">${icon('clock', 'sm')} ${fmtDate(t.due_date)}</span>` : ''}
    ${t.priority !== 'normal' ? statusBadge(PRIORITY, t.priority) : ''}${t.is_urgent ? badge('Khẩn cấp', 'red') : ''}${t.comment_count ? html`<span>${icon('message', 'sm')} ${t.comment_count}</span>` : ''}</div>
    ${t.progress ? html`<div class="mt0" style="margin-top:6px">${progressBar(t.progress, t.status === 'done' ? 'green' : '')}</div>` : ''}</div>`;
}
/** Kanban theo trạng thái (hoặc theo nhóm việc nếu có sections). */
function kanban(rows, sections) {
  const cols = sections && sections.length
    ? [...sections.map((s) => ({ key: `s${s.id}`, label: s.name, section: s.id, items: rows.filter((t) => t.section_id === s.id) })),
      { key: 's0', label: 'Chưa phân nhóm', section: 0, items: rows.filter((t) => !t.section_id || !sections.some((s) => s.id === t.section_id)) }]
    : Object.entries(STATUS).filter(([k]) => k !== 'cancelled').map(([k, [label]]) => ({ key: k, label, status: k, items: rows.filter((t) => t.status === k) }));
  return html`<div class="kanban">${cols.map((c) => html`<div class="kanban-col"><div class="kanban-col-head">${c.label}<span class="count">${c.items.length}</span></div>
    <div class="kanban-col-body" data-col="${c.key}" data-status="${c.status || ''}" data-section="${c.section ?? ''}">${c.items.map(kcard)}</div></div>`)}</div>`;
}
function bindKanban(el, onChanged) {
  let dragId = null;
  on(el, 'dragstart', '.kcard', (e, t) => { dragId = t.dataset.tid; e.dataTransfer.effectAllowed = 'move'; });
  on(el, 'dragover', '.kanban-col-body', (e, t) => { e.preventDefault(); t.classList.add('drag-over'); });
  on(el, 'dragleave', '.kanban-col-body', (e, t) => t.classList.remove('drag-over'));
  on(el, 'drop', '.kanban-col-body', async (e, t) => {
    e.preventDefault(); t.classList.remove('drag-over');
    if (!dragId) return;
    const body = t.dataset.status ? { status: t.dataset.status } : { section_id: Number(t.dataset.section) || null };
    if (body.status === 'review' || body.status === 'done') { toast('Hãy mở công việc và dùng chức năng Báo cáo kết quả hoặc Duyệt hoàn thành', 'warning'); return; }
    try { const r = await api.post(`/tasks/${dragId}/move`, body); warnToast(r); onChanged(); } catch (err) { toastError(err); }
  });
}

// ------------------------------------------------------------------ Thao tác hàng loạt
function bulkBar() {
  return html`<div class="bulk-bar" data-bulk hidden><b data-bulk-count></b>
    <button class="btn sm" data-bulk-act="status">${icon('activity', 'sm')} Đổi trạng thái</button>
    <button class="btn sm" data-bulk-act="due">${icon('clock', 'sm')} Đổi hạn</button>
    <button class="btn sm" data-bulk-act="assignee">${icon('user', 'sm')} Đổi người chủ trì</button>
    <button class="btn sm" data-bulk-act="followers">${icon('eye', 'sm')} Thêm người theo dõi</button>
    <button class="btn sm" data-bulk-act="move">${icon('folder', 'sm')} Chuyển dự án, nhóm việc</button>
    <button class="btn sm" data-bulk-act="labels">${icon('hash', 'sm')} Nhãn</button>
    <button class="btn sm" data-bulk-act="flags">${icon('flag', 'sm')} Cờ ưu tiên</button>
    <button class="btn sm danger" data-bulk-act="delete">${icon('trash', 'sm')} Xóa</button>
    <button class="btn sm ghost" data-bulk-clear>Bỏ chọn</button></div>`;
}
function showBulkResult(r, label) {
  if (!r.failed.length) { toast(`${label}: đã thực hiện ${r.ok} công việc`, 'success'); return; }
  modal({
    title: 'Kết quả thao tác hàng loạt', size: 'lg',
    body: html`<p>Đã thực hiện <b>${r.ok}</b> công việc. Không thực hiện được <b>${r.failed.length}</b> công việc:</p>
      <div class="table-wrap"><table class="table"><thead><tr><th>Mã</th><th>Công việc</th><th>Lý do</th></tr></thead>
      <tbody>${r.failed.map((f) => html`<tr><td class="nowrap">${f.code}</td><td>${f.title}</td><td class="text-danger small">${f.error}</td></tr>`)}</tbody></table></div>`,
    footer: html`<button class="btn primary" data-close>Đóng</button>`,
  });
}
/** Gắn ô chọn nhiều + thanh thao tác hàng loạt cho bảng trong el (máy chủ kiểm quyền từng việc). */
function bindBulk(el, reload, projectId = null) {
  const sel = new Set();
  const bar = $('[data-bulk]', el);
  if (!bar) return;
  const sync = () => {
    bar.hidden = !sel.size;
    $('[data-bulk-count]', bar).textContent = `Đã chọn ${sel.size} việc`;
    const all = $('[data-selall]', el); const boxes = $$('[data-sel]', el);
    if (all) all.checked = boxes.length > 0 && boxes.every((b) => b.checked);
  };
  on(el, 'change', '[data-sel]', (e, b) => { if (b.checked) sel.add(Number(b.dataset.sel)); else sel.delete(Number(b.dataset.sel)); sync(); });
  on(el, 'change', '[data-selall]', (e, b) => { $$('[data-sel]', el).forEach((x) => { x.checked = b.checked; if (b.checked) sel.add(Number(x.dataset.sel)); else sel.delete(Number(x.dataset.sel)); }); sync(); });
  on(el, 'click', '[data-bulk-clear]', () => { sel.clear(); $$('[data-sel], [data-selall]', el).forEach((x) => { x.checked = false; }); sync(); });
  on(el, 'click', '[data-bulk-act]', async (e, b) => {
    const act = b.dataset.bulkAct; const n = sel.size;
    if (!n) return;
    const run = async (body, label) => {
      const r = await api.post('/tasks/bulk', { ids: [...sel], action: act, ...body });
      showBulkResult(r, label); sel.clear(); reload();
      return r;
    };
    try {
      if (act === 'status') {
        await formModal({
          title: `Đổi trạng thái ${n} công việc`, size: 'sm', values: { status: 'doing', quality: 'dat' },
          fields: [
            { name: 'status', label: 'Trạng thái mới', type: 'select', required: true, full: true, options: [{ value: 'doing', label: 'Bắt đầu thực hiện' }, { value: 'todo', label: 'Về chưa thực hiện' }, { value: 'done', label: 'Hoàn thành' }, { value: 'cancelled', label: 'Hủy công việc' }, { value: 'reopen', label: 'Mở lại' }] },
            { name: 'quality', label: 'Đánh giá chất lượng (khi người giao hoàn thành)', type: 'radio', options: [{ value: 'dat', label: 'Đạt' }, { value: 'khong_dat', label: 'Không đạt' }], full: true },
            { name: 'note', label: 'Kết quả, lý do (bắt buộc khi hủy)', type: 'textarea', rows: 2 },
          ],
          intro: html`<div class="small muted">Hệ thống kiểm quyền từng việc: việc bạn không có quyền sẽ được bỏ qua và liệt kê sau khi thực hiện.</div>`,
          onChange: (v, f) => f.show('quality', v.status === 'done'),
          onSubmit: (v) => { if (v.status === 'cancelled' && !v.note) throw new Error('Cần nhập lý do hủy'); return run(v, 'Đổi trạng thái'); },
        });
      } else if (act === 'due') {
        await formModal({
          title: `Đổi hạn ${n} công việc`, size: 'sm', values: { due_mode: 'set', shift_days: 1 },
          fields: [
            { name: 'due_mode', label: 'Cách đổi', type: 'radio', full: true, options: [{ value: 'set', label: 'Đặt hạn mới' }, { value: 'shift', label: 'Dời theo số ngày' }] },
            { name: 'due_date', label: 'Hạn mới', type: 'datetime', full: true }, { name: 'shift_days', label: 'Số ngày dời (âm là kéo sớm)', type: 'number', full: true },
          ],
          onChange: (v, f) => { f.show('due_date', v.due_mode === 'set'); f.show('shift_days', v.due_mode === 'shift'); },
          onSubmit: (v) => run({ due_mode: v.due_mode, due_date: v.due_date, shift_days: v.shift_days }, 'Đổi hạn'),
        });
      } else if (act === 'assignee') {
        await formModal({ title: `Đổi người chủ trì ${n} công việc`, size: 'sm', fields: [{ name: 'assignee_id', label: 'Người chủ trì mới', type: 'user', required: true, full: true }], onSubmit: (v) => run(v, 'Đổi người chủ trì') });
      } else if (act === 'followers') {
        await formModal({ title: `Thêm người theo dõi cho ${n} công việc`, size: 'sm', fields: [{ name: 'user_ids', label: 'Người theo dõi', type: 'users', required: true }], onSubmit: (v) => run(v, 'Thêm người theo dõi') });
      } else if (act === 'move') {
        const projects = await api.get('/tasks/projects', { status: 'active' });
        await formModal({
          title: `Chuyển ${n} công việc`, size: 'sm', values: { project_id: projectId || '' },
          fields: [
            { name: 'project_id', label: 'Dự án đích', type: 'select', numeric: true, full: true, placeholder: '— Bỏ khỏi dự án —', options: projects.map((p) => ({ value: p.id, label: p.name })) },
            { name: 'section_id', label: 'Nhóm việc', type: 'select', numeric: true, full: true, options: [], placeholder: '— Chưa phân nhóm —' },
          ],
          onChange: async (v, f) => {
            const s = $('select[name=section_id]', f.container);
            if (!s || s.dataset.pid === String(v.project_id || '')) return;
            s.dataset.pid = String(v.project_id || '');
            const sections = v.project_id ? (await api.get(`/tasks/projects/${v.project_id}`)).sections : [];
            s.innerHTML = String(html`<option value="">— Chưa phân nhóm —</option>${sections.map((x) => html`<option value="${x.id}">${x.name}</option>`)}`);
          },
          onSubmit: (v) => run({ project_id: v.project_id || null, section_id: v.section_id || null }, 'Chuyển dự án'),
        });
      } else if (act === 'labels') {
        const labels = await labelsList();
        if (!labels.length) { toast('Chưa có nhãn nào. Hãy tạo nhãn trước.', 'warning'); return; }
        await formModal({
          title: `Nhãn cho ${n} công việc`, size: 'sm', values: { label_mode: 'add' },
          fields: [{ name: 'label_mode', label: 'Cách cập nhật', type: 'radio', full: true, options: [{ value: 'add', label: 'Thêm nhãn' }, { value: 'remove', label: 'Bỏ nhãn' }, { value: 'set', label: 'Thay toàn bộ' }] },
            { name: 'labels', label: 'Nhãn', type: 'checks', options: labels.map((l) => ({ value: String(l.id), label: l.name })) }],
          onSubmit: (v) => run({ label_mode: v.label_mode, labels: (v.labels || []).map(Number) }, 'Cập nhật nhãn'),
        });
      } else if (act === 'flags') {
        await formModal({
          title: `Cờ ưu tiên cho ${n} công việc`, size: 'sm', values: { is_urgent: false, is_important: false },
          fields: [{ name: 'is_urgent', label: 'Khẩn cấp', type: 'checkbox', checkLabel: 'Đánh dấu khẩn cấp' }, { name: 'is_important', label: 'Quan trọng', type: 'checkbox', checkLabel: 'Đánh dấu quan trọng' }],
          intro: html`<div class="small muted">Áp dụng đúng hai giá trị này cho các việc đã chọn (bỏ đánh dấu là gỡ cờ).</div>`,
          onSubmit: (v) => run({ is_urgent: v.is_urgent ? 1 : 0, is_important: v.is_important ? 1 : 0 }, 'Cập nhật cờ'),
        });
      } else if (act === 'delete') {
        if (!(await confirmDialog(`Xóa ${n} công việc đã chọn (kèm việc con)? Chỉ xóa được việc bạn là người giao hoặc quản lý dự án.`, { danger: true, okText: 'Xóa' }))) return;
        await run({}, 'Xóa');
      }
    } catch (err) { toastError(err); }
  });
  sync();
}

// ------------------------------------------------------------------ Gantt (tự vẽ bằng HTML, không dùng thư viện)
const DAY_MS = 86400000;
const dOf = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const dDiff = (a, b) => Math.round((b - a) / DAY_MS);
const p2 = (n) => String(n).padStart(2, '0');
const ROMAN_Q = ['I', 'II', 'III', 'IV'];
const WD_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
export const MS_STATUS = { pending: ['Chưa đạt', 'orange'], done: ['Đã đạt', 'green'], cancelled: ['Đã hủy', 'gray'] };
const GZOOM = {
  week: { px: 34, label: 'Tuần', pad: 3, top: 'week', bottom: 'day' },
  month: { px: 12, label: 'Tháng', pad: 7, top: 'month', bottom: 'week' },
  quarter: { px: 4, label: 'Quý', pad: 14, top: 'quarter', bottom: 'month' },
};
// [nền thanh, viền, phần tiến độ] theo trạng thái
const GTONE = {
  todo: ['var(--surface-3)', 'var(--faint)', 'var(--faint)'],
  doing: ['var(--brand-50)', 'var(--brand)', 'var(--brand)'],
  review: ['var(--violet-50)', 'var(--violet)', 'var(--violet)'],
  done: ['var(--success-50)', 'var(--success)', 'var(--success)'],
  cancelled: ['var(--surface-2)', 'var(--line-strong)', 'var(--line-strong)'],
  overdue: ['var(--danger-50)', 'var(--danger)', 'var(--danger)'],
};
const GLEGEND = [['todo', 'Chưa thực hiện'], ['doing', 'Đang thực hiện'], ['review', 'Chờ duyệt kết quả'], ['done', 'Hoàn thành'], ['overdue', 'Quá hạn']];
const ROW_H = 38;
const msOverdue = (m) => m.status === 'pending' && m.date < todayStr();
const msColor = (m) => (m.status === 'done' ? 'var(--success)' : m.status === 'cancelled' ? 'var(--faint)' : msOverdue(m) ? 'var(--danger)' : 'var(--warning)');

/** Chia trục thời gian [from, to] theo đơn vị day | week | month | quarter. */
function gSegments(from, to, unit) {
  const out = []; let cur = new Date(from); let guard = 0;
  while (cur <= to && guard++ < 6000) {
    let next;
    if (unit === 'day') next = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 1);
    else if (unit === 'week') next = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + (7 - ((cur.getDay() + 6) % 7)));
    else if (unit === 'month') next = new Date(cur.getFullYear(), cur.getMonth() + 1, 1);
    else next = new Date(cur.getFullYear(), Math.floor(cur.getMonth() / 3) * 3 + 3, 1);
    out.push({ start: new Date(cur), days: Math.min(dDiff(cur, next), dDiff(cur, to) + 1) });
    cur = next;
  }
  return out;
}
function gLabel(seg, unit, zoom) {
  const d = seg.start;
  if (unit === 'day') return `${d.getDate()}`;
  if (unit === 'week') return zoom === 'week' ? `Tuần ${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}` : `${p2(d.getDate())}/${p2(d.getMonth() + 1)}`;
  if (unit === 'month') return zoom === 'quarter' ? `Tháng ${d.getMonth() + 1}` : `Tháng ${d.getMonth() + 1}/${d.getFullYear()}`;
  return `Quý ${ROMAN_Q[Math.floor(d.getMonth() / 3)]}/${d.getFullYear()}`;
}

function ganttToolbar(zoom, groupBy, { group = true, exportable = true } = {}) {
  return html`<div class="row wrap mb">
    <div class="btn-group" role="group" aria-label="Phóng to, thu nhỏ">${Object.entries(GZOOM).map(([k, z]) => html`<button class="btn sm ${zoom === k ? 'active' : ''}" data-gzoom="${k}" aria-pressed="${zoom === k ? 'true' : 'false'}">${z.label}</button>`)}</div>
    ${group ? html`<label class="row small" style="gap:6px">Nhóm theo <select data-ggroup style="width:auto;min-height:30px;padding:2px 8px">
      <option value="project" ${groupBy === 'project' ? raw('selected') : ''}>Dự án</option><option value="assignee" ${groupBy === 'assignee' ? raw('selected') : ''}>Người chủ trì</option></select></label>` : ''}
    <button class="btn sm" data-gtoday>${icon('clock', 'sm')} Hôm nay</button>
    ${exportable ? html`<button class="btn sm" data-gexport title="Xuất danh sách Gantt ra Excel (ngày bắt đầu, kết thúc, tiến độ, phụ thuộc)">${icon('download', 'sm')} Xuất Excel</button>` : ''}
    <span class="small muted">Thanh từ ngày bắt đầu đến hạn hoàn thành, phần tô đậm là tiến độ, đường nối là phụ thuộc. Bấm vào thanh để mở công việc.</span></div>`;
}

/**
 * Biểu đồ Gantt: rows = danh sách công việc (API /tasks), milestones = mốc dự án, deps = phụ thuộc (API /tasks/deps).
 * groupBy: 'project' | 'assignee'; zoom: 'week' | 'month' | 'quarter'.
 */
export function ganttView(rows, { milestones = [], groupBy = 'project', zoom = 'month', deps = [] } = {}) {
  const Z = GZOOM[zoom] || GZOOM.month;
  const todayD = dOf(todayStr());
  const items = rows.map((t) => {
    let a = dOf(t.start_date || (t.created_at || '').slice(0, 10) || todayStr());
    let b = t.due_date ? dOf(t.due_date) : null;
    if (b && b < a) { const x = a; a = b; b = x; }
    return { t, a, b };
  });
  if (!items.length && !milestones.length) return html`<div class="card">${empty('Không có công việc nào để hiển thị trên biểu đồ Gantt', 'layers')}</div>`;
  let min = todayD; let max = todayD;
  const consider = (d) => { if (d < min) min = d; if (d > max) max = d; };
  items.forEach((it) => { consider(it.a); consider(it.b || it.a); });
  milestones.forEach((m) => consider(dOf(m.date)));
  // Giới hạn phạm vi ±2 năm quanh hôm nay để trang nhẹ
  const lo = new Date(todayD.getFullYear() - 2, todayD.getMonth(), 1); const hi = new Date(todayD.getFullYear() + 2, todayD.getMonth() + 1, 0);
  if (min < lo) min = lo;
  if (max > hi) max = hi;
  let from = new Date(min.getFullYear(), min.getMonth(), min.getDate() - Z.pad);
  let to = new Date(max.getFullYear(), max.getMonth(), max.getDate() + Z.pad);
  if (zoom === 'quarter') { from = new Date(from.getFullYear(), Math.floor(from.getMonth() / 3) * 3, 1); to = new Date(to.getFullYear(), Math.floor(to.getMonth() / 3) * 3 + 3, 0); }
  else if (zoom === 'month') { from = new Date(from.getFullYear(), from.getMonth(), 1); to = new Date(to.getFullYear(), to.getMonth() + 1, 0); }
  else { from = new Date(from.getFullYear(), from.getMonth(), from.getDate() - ((from.getDay() + 6) % 7)); to = new Date(to.getFullYear(), to.getMonth(), to.getDate() + (6 - ((to.getDay() + 6) % 7))); }
  const px = Z.px; const W = (dDiff(from, to) + 1) * px; const LW = 300;
  const X = (d) => dDiff(from, d) * px;
  const cx = (d) => Math.max(0, Math.min(W, X(d)));
  const nextDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);

  // ---- Nhóm
  const groups = new Map();
  const addGroup = (key, label, sortKey) => { if (!groups.has(key)) groups.set(key, { key, label, sortKey, items: [], ms: [] }); return groups.get(key); };
  for (const it of items) {
    const t = it.t;
    if (groupBy === 'assignee') addGroup(`u${t.assignee_id || 0}`, t.assignee_name || 'Chưa có người chủ trì', t.assignee_name ? `1${t.assignee_name}` : '2').items.push(it);
    else addGroup(`p${t.project_id || 0}`, t.project_name || 'Không thuộc dự án', t.project_id ? `1${t.project_name}` : '2').items.push(it);
  }
  for (const m of milestones) {
    if (groupBy === 'assignee') addGroup('ms', 'Mốc dự án', '0').ms.push(m);
    else addGroup(`p${m.project_id}`, m.project_name || 'Dự án', `1${m.project_name || ''}`).ms.push(m);
  }
  const list = [...groups.values()].sort((a, b) => a.sortKey.localeCompare(b.sortKey, 'vi'));
  list.forEach((g) => g.items.sort((x, y) => (x.a - y.a) || ((x.b || x.a) - (y.b || y.a))));

  // ---- Hình học thanh (dùng cho thanh và đường nối phụ thuộc)
  const geom = new Map();
  for (const it of items) {
    const x1 = cx(it.a); const x2 = cx(nextDay(it.b || it.a));
    geom.set(it.t.id, { x1, w: Math.max(6, x2 - x1), visible: x2 > x1 });
  }

  // ---- Thành phần
  const rowStyle = `display:flex;height:${ROW_H}px;border-bottom:1px solid var(--line)`;
  const labelStyle = `position:sticky;left:0;z-index:2;width:${LW}px;flex:none;background:var(--surface);border-right:1px solid var(--line);padding:0 10px;display:flex;align-items:center;gap:8px;min-width:0`;
  const laneStyle = `position:relative;width:${W}px;flex:none`;
  const bar = (it) => {
    const t = it.t; const g = geom.get(t.id);
    if (!g.visible) return '';
    const tone = GTONE[t.overdue ? 'overdue' : t.status] || GTONE.todo;
    const x1 = g.x1; const w = g.w;
    const pct = t.status === 'done' ? 100 : (t.progress || 0);
    const st = (STATUS[t.status] || [t.status])[0];
    const tip = `${codeOf(t)} ${t.title}. ${st}${t.overdue ? ', quá hạn' : ''}. Bắt đầu ${fmtDate(ymd(it.a))}, ${it.b ? `hạn ${fmtDateTime(t.due_date)}` : 'không thời hạn'}. Tiến độ ${pct}%`;
    const inside = w >= 46;
    return html`<a href="#/tasks/${t.id}" title="${tip}" aria-label="${tip}" style="position:absolute;top:9px;height:20px;left:${x1}px;width:${w}px;border-radius:4px;border:1px ${it.b ? 'solid' : 'dashed'} ${tone[1]};background:${tone[0]};overflow:hidden;display:block;text-decoration:none;z-index:1">
      <span style="display:block;height:100%;width:${pct}%;background:${tone[2]};opacity:.32"></span>
      ${inside ? html`<span style="position:absolute;left:6px;top:0;line-height:18px;font-size:12px;color:var(--ink);white-space:nowrap">${t.overdue ? '! ' : ''}${pct}%</span>` : ''}</a>
      ${inside ? '' : html`<span aria-hidden="true" style="position:absolute;top:10px;left:${x1 + w + 4}px;font-size:12px;color:var(--muted);white-space:nowrap">${pct}%</span>`}`;
  };
  const diamond = (m) => {
    const d = dOf(m.date);
    if (d < from || d > to) return '';
    const x = X(d) + Math.floor(px / 2); const c = msColor(m);
    const tip = `Mốc: ${m.name}. Ngày ${fmtDate(m.date)}, ${(MS_STATUS[m.status] || [m.status])[0]}${msOverdue(m) ? ', đã quá ngày' : ''}`;
    return html`<button type="button" data-ms="${m.id}" title="${tip}" aria-label="${tip}" style="position:absolute;top:12px;left:${x - 7}px;width:14px;height:14px;min-height:0;padding:0;border:2px solid var(--surface);background:${c};transform:rotate(45deg);cursor:pointer;z-index:1;box-shadow:0 0 0 1px ${c}"></button>
      <span style="position:absolute;top:10px;left:${x + 11}px;font-size:12px;white-space:nowrap;color:var(--ink-2);pointer-events:none">${m.name}</span>`;
  };
  const summaryBar = (g) => {
    if (!g.items.length) return '';
    let a = g.items[0].a; let b = g.items[0].b || g.items[0].a;
    g.items.forEach((it) => { if (it.a < a) a = it.a; const e = it.b || it.a; if (e > b) b = e; });
    const x1 = cx(a); const x2 = cx(nextDay(b));
    return x2 > x1 ? html`<span title="${g.label}: ${fmtDate(ymd(a))} đến ${fmtDate(ymd(b))}" style="position:absolute;top:16px;height:6px;left:${x1}px;width:${x2 - x1}px;background:var(--ink-2);border-radius:3px"></span>` : '';
  };
  const groupRow = (g) => html`<div style="${rowStyle};background:var(--surface-2)"><div style="${labelStyle};background:var(--surface-2);font-weight:600">
      ${icon(g.key === 'ms' ? 'flag' : groupBy === 'assignee' ? 'user' : 'folder', 'sm')}<span class="ellipsis" title="${g.label}">${g.label}</span>
      ${g.items.length ? html`<span class="small muted" style="margin-left:auto;font-weight:400">${g.items.length} việc</span>` : ''}</div><div style="${laneStyle}">${summaryBar(g)}</div></div>`;
  const msRow = (label, ms) => html`<div style="${rowStyle}"><div style="${labelStyle}">${icon('flag', 'sm')}<span class="ellipsis small" title="${label}">${label}</span></div><div style="${laneStyle}">${ms.map(diamond)}</div></div>`;
  const msRows = (g) => {
    if (!g.ms.length) return [];
    if (g.key !== 'ms') return [msRow('Mốc dự án', g.ms)];
    const byP = new Map();
    g.ms.forEach((m) => { if (!byP.has(m.project_id)) byP.set(m.project_id, { name: m.project_name || 'Dự án', ms: [] }); byP.get(m.project_id).ms.push(m); });
    return [...byP.values()].map((x) => msRow(x.name, x.ms));
  };
  const taskRow = (it) => {
    const t = it.t;
    const sub = groupBy === 'assignee' ? (t.project_name || '') : (t.assignee_name || '');
    return html`<div style="${rowStyle}"><div style="${labelStyle}">${avatar(t.assignee_id, 'sm')}<div style="min-width:0;flex:1;line-height:1.25">
      <a href="#/tasks/${t.id}" class="ellipsis" style="display:block;color:var(--ink);font-size:14px" title="${t.title}">${t.title}</a>
      <div class="ellipsis" style="font-size:12px;color:var(--muted)">${codeOf(t)}${sub ? `, ${sub}` : ''}</div></div></div><div style="${laneStyle}">${bar(it)}</div></div>`;
  };
  // ---- Bố cục theo dòng (để tính tọa độ đường nối)
  const out = []; const rowIdx = new Map(); let n = 0;
  for (const g of list) {
    out.push(groupRow(g)); n++;
    for (const r of msRows(g)) { out.push(r); n++; }
    for (const it of g.items) { rowIdx.set(it.t.id, n); out.push(taskRow(it)); n++; }
  }
  const byId = new Map(items.map((it) => [it.t.id, it]));
  const paths = deps.map((d) => {
    const a = geom.get(d.predecessor_id); const b = geom.get(d.successor_id);
    const ra = rowIdx.get(d.predecessor_id); const rb = rowIdx.get(d.successor_id);
    if (!a || !b || ra === undefined || rb === undefined || !a.visible || !b.visible) return '';
    const fromEnd = d.type === 'FS' || d.type === 'FF'; const toStart = d.type === 'FS' || d.type === 'SS';
    const xa = fromEnd ? a.x1 + a.w : a.x1; const xb = toStart ? b.x1 : b.x1 + b.w;
    const ya = ra * ROW_H + ROW_H / 2; const yb = rb * ROW_H + ROW_H / 2;
    const o1 = xa + (fromEnd ? 8 : -8); const i1 = xb + (toStart ? -8 : 8);
    const direct = toStart ? xb >= o1 + 4 : xb <= o1 - 4;
    const mid = ya + (yb > ya ? ROW_H / 2 : -ROW_H / 2);
    const dpath = direct ? `M${xa},${ya} H${o1} V${yb} H${xb}` : `M${xa},${ya} H${o1} V${mid} H${i1} V${yb} H${xb}`;
    // Vi phạm ràng buộc ngày (việc sau sớm hơn quy định)
    const pa = byId.get(d.predecessor_id); const pb = byId.get(d.successor_id);
    const lag = Number(d.lag_days) || 0;
    const baseD = fromEnd ? (pa.b || pa.a) : pa.a;
    const need = new Date(baseD.getFullYear(), baseD.getMonth(), baseD.getDate() + lag);
    const curD = toStart ? pb.a : (pb.b || pb.a);
    const late = ymd(curD) < ymd(need);
    return html`<path d="${dpath}" class="tk-dep${late ? ' late' : ''}" style="fill:none;stroke:${late ? 'var(--danger)' : 'var(--faint)'};stroke-width:1.5" marker-end="url(#${late ? 'tkdep-b' : 'tkdep-a'})"><title>${d.predecessor_code} trước ${d.successor_code}: ${DEP_TYPES[d.type] || d.type}${lag ? `, trễ ${lag} ngày` : ''}${late ? '. Ngày của việc sau chưa đúng ràng buộc' : ''}</title></path>`;
  }).filter(Boolean);
  const svg = paths.length ? html`<svg class="tk-dep-svg" aria-hidden="true" width="${W}" height="${n * ROW_H}" style="position:absolute;left:${LW}px;top:0;z-index:0;pointer-events:none;overflow:visible">
      <defs><marker id="tkdep-a" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" style="fill:var(--faint)"></path></marker>
      <marker id="tkdep-b" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" style="fill:var(--danger)"></path></marker></defs>
      ${paths}</svg>` : '';

  // ---- Trục thời gian
  const topSegs = gSegments(from, to, Z.top); const botSegs = gSegments(from, to, Z.bottom);
  const headCell = (seg, unit, y, extra = '') => html`<div ${unit === 'day' ? raw(`title="${WD_SHORT[seg.start.getDay()]} ${fmtDate(seg.start)}"`) : ''} style="position:absolute;left:${X(seg.start)}px;width:${seg.days * px}px;top:${y}px;height:26px;border-left:1px solid var(--line);padding:4px ${unit === 'day' ? 2 : 6}px;font-size:12px;white-space:nowrap;overflow:hidden;color:var(--ink-2);${extra}">${gLabel(seg, unit, zoom)}</div>`;
  const inRange = todayD >= from && todayD <= to;
  const tx = X(todayD) + Math.floor(px / 2);
  const weekends = zoom === 'quarter' ? [] : gSegments(from, to, 'day').filter((s) => s.start.getDay() === 0 || s.start.getDay() === 6)
    .map((s) => html`<div style="position:absolute;top:0;bottom:0;left:${X(s.start)}px;width:${px}px;background:var(--surface-2)"></div>`);
  const lines = botSegs.map((s) => html`<div style="position:absolute;top:0;bottom:0;left:${X(s.start)}px;width:1px;background:var(--line)"></div>`);
  const swatch = (bg, bd, dashed) => html`<span style="display:inline-block;width:22px;height:12px;border-radius:3px;border:1px ${dashed ? 'dashed' : 'solid'} ${bd};background:${bg}"></span>`;
  const msSwatch = (c) => html`<span style="display:inline-block;width:10px;height:10px;margin:0 3px;background:${c};transform:rotate(45deg)"></span>`;

  return html`<div class="card" data-gantt>
    <div data-gscroll data-today-x="${inRange ? LW + tx : 0}" style="overflow:auto;max-height:calc(100vh - 250px);min-height:220px">
      <div style="position:relative;width:${LW + W}px">
        <div style="display:flex;position:sticky;top:0;z-index:4;background:var(--surface);border-bottom:1px solid var(--line-strong)">
          <div style="position:sticky;left:0;z-index:5;width:${LW}px;flex:none;background:var(--surface-2);border-right:1px solid var(--line);display:flex;align-items:flex-end;padding:8px 10px;font-weight:600;font-size:13.5px;color:var(--ink-2)">${groupBy === 'assignee' ? 'Người chủ trì, công việc' : 'Dự án, công việc'}</div>
          <div style="position:relative;width:${W}px;height:52px;flex:none">
            ${topSegs.map((s) => headCell(s, Z.top, 0, 'font-weight:600;color:var(--ink)'))}
            ${botSegs.map((s) => headCell(s, Z.bottom, 26, Z.bottom === 'day' && (s.start.getDay() === 0 || s.start.getDay() === 6) ? 'color:var(--faint);background:var(--surface-2)' : ''))}
            ${inRange ? html`<div style="position:absolute;top:26px;bottom:0;left:${tx - 1}px;width:2px;background:var(--danger)"></div>
              <span style="position:absolute;top:3px;left:${tx + 4}px;font-size:11.5px;font-weight:600;color:var(--danger);background:var(--surface);padding:0 4px;border-radius:3px;z-index:1">Hôm nay</span>` : ''}
          </div>
        </div>
        <div style="position:relative">
          <div aria-hidden="true" style="position:absolute;top:0;bottom:0;left:${LW}px;width:${W}px;pointer-events:none;z-index:0">
            ${weekends}${lines}${inRange ? html`<div style="position:absolute;top:0;bottom:0;left:${tx - 1}px;width:2px;background:var(--danger)"></div>` : ''}</div>
          ${svg}
          ${out}
        </div>
      </div>
    </div>
    <div class="row wrap small muted" style="gap:6px 16px;padding:10px 14px;border-top:1px solid var(--line)">
      ${GLEGEND.map(([k, l]) => html`<span class="row" style="gap:6px">${swatch(GTONE[k][0], GTONE[k][1])}${l}</span>`)}
      <span class="row" style="gap:6px">${swatch('var(--surface-3)', 'var(--faint)', true)}Không thời hạn</span>
      <span class="row" style="gap:4px">${msSwatch('var(--warning)')}Mốc chưa đạt</span>
      <span class="row" style="gap:4px">${msSwatch('var(--success)')}Mốc đã đạt</span>
      <span class="row" style="gap:4px">${msSwatch('var(--danger)')}Mốc quá ngày chưa đạt</span>
      <span class="row" style="gap:6px"><span style="display:inline-block;width:2px;height:14px;background:var(--danger)"></span>Hôm nay</span>
      <span class="row" style="gap:6px"><span style="display:inline-block;width:22px;height:0;border-top:2px solid var(--faint)"></span>Phụ thuộc</span>
      <span class="row" style="gap:6px"><span style="display:inline-block;width:22px;height:0;border-top:2px solid var(--danger)"></span>Phụ thuộc sai ngày</span>
    </div></div>`;
}
/** Cuộn tới hôm nay, nút "Hôm nay". */
function bindGantt(el) {
  const sc = $('[data-gscroll]', el);
  const go = () => { if (sc) sc.scrollLeft = Math.max(0, Number(sc.dataset.todayX || 0) - 420); };
  if (sc) setTimeout(go, 0);
  on(el, 'click', '[data-gtoday]', go);
}
async function depsFor(rows, projectId) {
  try {
    if (projectId) return await api.get('/tasks/deps', { project_id: projectId });
    const ids = rows.filter((t) => t.project_id).map((t) => t.id);
    return ids.length ? await api.get('/tasks/deps', { ids: ids.slice(0, 600).join(',') }) : [];
  } catch (_) { return []; }
}

// ------------------------------------------------------------------ Mốc dự án
async function milestoneForm(projectId, ms) {
  return formModal({
    title: ms ? 'Sửa mốc dự án' : 'Thêm mốc dự án', size: 'sm', submitText: ms ? 'Lưu' : 'Thêm mốc',
    values: ms ? { ...ms } : { status: 'pending', date: todayStr() },
    fields: [
      { name: 'name', label: 'Tên mốc', required: true, full: true, placeholder: 'VD: Phê duyệt chủ trương đầu tư, khởi công, nghiệm thu' },
      { name: 'date', label: 'Ngày', type: 'date', required: true },
      { name: 'status', label: 'Trạng thái', type: 'select', required: true, options: Object.entries(MS_STATUS).map(([value, [label]]) => ({ value, label })) },
      { name: 'description', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ],
    deleteText: 'Xóa mốc',
    onDelete: ms ? async () => {
      if (!(await confirmDialog(`Xóa mốc "${ms.name}"?`, { danger: true, okText: 'Xóa' }))) return false;
      await api.del(`/tasks/milestones/${ms.id}`);
      toast('Đã xóa mốc', 'success');
      return true;
    } : undefined,
    onSubmit: async (v) => {
      const r = ms ? await api.put(`/tasks/milestones/${ms.id}`, v) : await api.post(`/tasks/projects/${projectId}/milestones`, v);
      toast(ms ? 'Đã lưu mốc' : 'Đã thêm mốc', 'success');
      return r;
    },
  });
}
/** Bấm hình thoi / nút sửa mốc: quản lý dự án thì sửa, người khác xem thông tin. */
function bindMilestones(el, milestones, onChanged) {
  on(el, 'click', '[data-ms]', async (e, b) => {
    const m = milestones.find((x) => String(x.id) === b.dataset.ms);
    if (!m) return;
    if (!m.can_manage) { toast(`Mốc "${m.name}": ${fmtDate(m.date)}, ${(MS_STATUS[m.status] || [m.status])[0]}`, 'info'); return; }
    if (await milestoneForm(m.project_id, m)) onChanged();
  });
}

// ------------------------------------------------------------------ Lịch tháng (theo hạn hoàn thành)
const monthOf = (q) => (/^\d{4}-\d{2}$/.test(q.month || '') ? q.month : todayStr().slice(0, 7));
const shiftMonth = (month, n) => { const [y, m] = month.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}`; };
function calendarRange(month) {
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1); const last = new Date(y, m, 0);
  return {
    y, m,
    from: ymd(new Date(y, m - 1, 1 - ((first.getDay() + 6) % 7))),
    to: ymd(new Date(y, m - 1, last.getDate() + (6 - ((last.getDay() + 6) % 7)))),
  };
}
const CAL_TONE = { todo: 'gray', doing: 'blue', review: 'violet', done: 'green', cancelled: 'gray' };
function calendarToolbar(month) {
  const [y, m] = month.split('-').map(Number);
  return html`<div class="row wrap mb">
    <button class="btn sm" data-cal="-1" aria-label="Tháng trước">${icon('chevron-left', 'sm')}</button>
    <b style="min-width:120px;text-align:center">Tháng ${m}/${y}</b>
    <button class="btn sm" data-cal="1" aria-label="Tháng sau">${icon('chevron-right', 'sm')}</button>
    <button class="btn sm" data-cal="0">Tháng này</button>
    <span class="small muted">Công việc xếp theo hạn hoàn thành; việc không có hạn không hiển thị.</span></div>`;
}
/** Lưới lịch tháng; moreLink(ngày) là đường dẫn danh sách việc của ngày đó. */
function calendarView(rows, month, moreLink) {
  const { from, to, m } = calendarRange(month);
  const byDay = new Map();
  for (const t of rows) {
    if (!t.due_date) continue;
    const k = t.due_date.slice(0, 10);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(t);
  }
  const td = todayStr(); const cells = [];
  for (let d = dOf(from); d <= dOf(to); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    const k = ymd(d);
    const list = (byDay.get(k) || []).sort((a, b) => a.due_date.localeCompare(b.due_date));
    const inMonth = d.getMonth() === m - 1; const off = !inMonth || d.getDay() === 0 || d.getDay() === 6;
    cells.push(html`<div class="week-day ${k === td ? 'today' : ''} ${off ? 'off' : ''}" style="min-height:120px">
      <div class="wd-head row" style="${inMonth ? '' : 'color:var(--muted);font-weight:400'}"><span>${WD_SHORT[d.getDay()]}</span><span class="ml-auto">${d.getDate()}/${d.getMonth() + 1}</span>${list.length ? html`<span class="badge gray" title="${list.length} công việc">${list.length}</span>` : ''}</div>
      <div class="wd-body">${list.slice(0, 4).map((t) => {
        const st = (STATUS[t.status] || [t.status])[0];
        return html`<a class="event ${t.overdue ? 'red' : CAL_TONE[t.status] || 'gray'}" href="#/tasks/${t.id}" title="${t.title}. ${st}${t.overdue ? ', quá hạn' : ''}. Hạn ${fmtDateTime(t.due_date)}" style="display:block;color:var(--ink);text-decoration:none">
          <span class="ellipsis" style="display:block;${t.status === 'cancelled' ? 'text-decoration:line-through' : ''}">${t.overdue ? icon('alert', 'sm') : t.status === 'done' ? icon('check', 'sm') : ''} ${fmtTime(t.due_date)} ${t.title}</span></a>`;
      })}
      ${list.length > 4 ? html`<a class="small" href="${moreLink(k)}">Xem thêm ${list.length - 4} việc</a>` : ''}</div></div>`);
  }
  return html`<div class="week-grid">${cells}</div>`;
}

// ------------------------------------------------------------------ Nhân bản công việc
async function cloneTask(t, ctx) {
  const r = await formModal({
    title: 'Nhân bản công việc', size: 'sm', submitText: 'Nhân bản',
    intro: html`<div class="small muted">Tạo công việc mới với cùng nội dung, người phối hợp, theo dõi, nhãn và các bước thực hiện (bỏ đánh dấu hoàn thành). Hạn hoàn thành dời theo cùng số ngày với ngày bắt đầu mới.</div>`,
    values: { title: `${t.title} (bản sao)`, assignee_id: t.assignee_id, start_date: todayStr(), include_checklist: true, include_participants: true, include_subtasks: t.subtasks.length > 0 },
    fields: [
      { name: 'title', label: 'Tên công việc mới', required: true, full: true },
      { name: 'assignee_id', label: 'Người chủ trì', type: 'user', required: true, full: true },
      { name: 'start_date', label: 'Ngày bắt đầu', type: 'date', required: true, full: true, help: t.start_date ? `Công việc gốc bắt đầu ${fmtDate(t.start_date)}${t.due_date ? `, hạn ${fmtDateTime(t.due_date)}` : ''}` : '' },
      { name: 'include_checklist', label: 'Các bước thực hiện', type: 'checkbox', checkLabel: `Sao chép ${t.checklist.length} bước` },
      { name: 'include_participants', label: 'Người phối hợp, theo dõi', type: 'checkbox', checkLabel: 'Giữ nguyên người phối hợp và người theo dõi' },
      t.subtasks.length ? { name: 'include_subtasks', label: 'Công việc con', type: 'checkbox', checkLabel: `Sao chép ${t.subtasks.length} công việc con (kèm các bước)` } : null,
    ].filter(Boolean),
    onSubmit: (v) => api.post(`/tasks/${t.id}/clone`, {
      ...v, include_checklist: v.include_checklist ? 1 : 0, include_participants: v.include_participants ? 1 : 0, include_subtasks: v.include_subtasks ? 1 : 0,
    }),
  });
  if (r && r.id) { toast(`Đã nhân bản công việc${r.subtasks ? ` kèm ${r.subtasks} việc con` : ''}`, 'success'); ctx.navigate(`/tasks/${r.id}`); }
}

// ------------------------------------------------------------------ Chuyển chế độ xem
const VIEWS = { list: ['Danh sách', 'list'], kanban: ['Kanban', 'columns'], gantt: ['Gantt', 'layers'], calendar: ['Lịch tháng', 'calendar'] };
function viewSwitch(view, keys) {
  return html`<div class="btn-group" role="group" aria-label="Chế độ xem">${keys.map((k) => html`<button class="btn sm ${view === k ? 'active' : ''}" data-view="${k}" aria-pressed="${view === k ? 'true' : 'false'}">${icon(VIEWS[k][1], 'sm')} ${VIEWS[k][0]}</button>`)}</div>`;
}
/** Sự kiện chung của Gantt (phóng to, nhóm, hôm nay, mốc, xuất Excel) và lịch tháng (chuyển tháng). */
function bindViewExtras(el, ctx, { month, milestones = [], exportUrl = '' }) {
  const reload = () => ctx.setQuery({}, { replace: true });
  on(el, 'click', '[data-gzoom]', (e, b) => { localStorage.setItem('tasks.gzoom', b.dataset.gzoom); ctx.setQuery({ gzoom: b.dataset.gzoom }, { replace: true }); });
  const gg = $('[data-ggroup]', el);
  if (gg) gg.addEventListener('change', () => ctx.setQuery({ ggroup: gg.value }, { replace: true }));
  on(el, 'click', '[data-cal]', (e, b) => { const n = Number(b.dataset.cal); ctx.setQuery({ month: n === 0 ? '' : shiftMonth(month, n) }, { replace: true }); });
  on(el, 'click', '[data-gexport]', () => saveFile(exportUrl));
  bindGantt(el);
  bindMilestones(el, milestones, reload);
}

// ------------------------------------------------------------------ Chế độ xem đã lưu, cột hiển thị, nhóm theo
const VIEW_KEYS = ['scope', 'status', 'q', 'priority', 'overdue', 'label_id', 'flag', 'assignee_id', 'department_id', 'view', 'group', 'cols', 'gzoom', 'ggroup', 'section_id'];
function viewConfigFrom(query) {
  const out = {};
  for (const [k, v] of Object.entries(query)) if ((VIEW_KEYS.includes(k) || /^cf_\d+$/.test(k)) && v !== undefined && v !== '') out[k] = v;
  return { query: out };
}
const viewHref = (v, opts) => { const q = { ...(v.config.query || {}), vid: v.id }; if (opts.scope === 'project') q.tab = 'tasks'; return `${opts.basePath}${qs(q)}`; };
/** Nút "Chế độ xem" (danh sách việc đã lưu của tôi): áp dụng, lưu mới, cập nhật, đổi tên, nhân bản, xóa. */
async function savedViewsMenu(anchor, ctx, opts) {
  const { scope = 'list', projectId = null, basePath } = opts;
  let views = [];
  try { views = await api.get('/tasks/views', scope === 'project' ? { scope, project_id: projectId } : { scope }); } catch (err) { toastError(err); return; }
  const cur = views.find((v) => String(v.id) === String(ctx.query.vid || ''));
  const saveNew = async () => {
    const name = await promptDialog({ title: 'Lưu chế độ xem', label: 'Tên chế độ xem', required: true, placeholder: 'VD: Việc quá hạn của phòng' });
    if (!name) return;
    try { const r = await api.post('/tasks/views', { name, scope, project_id: projectId, config: viewConfigFrom(ctx.query) }); toast('Đã lưu chế độ xem', 'success'); ctx.setQuery({ vid: r.id }, { replace: true }); } catch (err) { toastError(err); }
  };
  dropdownMenu(anchor, [
    { header: 'Chế độ xem của tôi' },
    ...(views.length ? views.map((v) => ({ label: `${v.name}${cur && cur.id === v.id ? ' (đang dùng)' : ''}`, icon: 'filter', onClick: () => ctx.navigate(viewHref(v, opts)) })) : [{ header: 'Chưa có chế độ xem đã lưu' }]),
    { sep: true },
    { label: 'Lưu bộ lọc, cột hiện tại thành chế độ xem mới', icon: 'plus', onClick: saveNew },
    cur ? { label: `Cập nhật "${cur.name}" theo bộ lọc hiện tại`, icon: 'check', onClick: async () => { try { await api.put(`/tasks/views/${cur.id}`, { config: viewConfigFrom(ctx.query) }); toast('Đã cập nhật chế độ xem', 'success'); } catch (err) { toastError(err); } } } : null,
    views.length ? { label: 'Quản lý chế độ xem (đổi tên, nhân bản, xóa)', icon: 'settings', onClick: () => manageViews(views, ctx, opts) } : null,
    ctx.query.vid ? { label: 'Bỏ chế độ xem (về mặc định)', icon: 'x', onClick: () => ctx.navigate(scope === 'project' ? `${basePath}?tab=tasks` : basePath) } : null,
  ]);
}
function manageViews(views, ctx, opts) {
  const m = modal({
    title: 'Quản lý chế độ xem', size: 'lg',
    body: html`<div class="table-wrap"><table class="table"><thead><tr><th>Tên</th><th>Lưu lúc</th><th></th></tr></thead><tbody>${views.map((v) => html`<tr>
      <td class="bold">${v.name}</td><td class="small muted">${fmtDateTime(v.updated_at || v.created_at)}</td>
      <td class="nowrap"><button class="btn xs" data-v-open="${v.id}">Áp dụng</button> <button class="btn xs" data-v-ren="${v.id}">${icon('edit', 'sm')} Đổi tên</button>
      <button class="btn xs" data-v-dup="${v.id}">${icon('copy', 'sm')} Nhân bản</button> <button class="btn xs ghost" data-v-del="${v.id}" aria-label="Xóa ${v.name}">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>`,
    footer: html`<button class="btn" data-close>Đóng</button>`,
  });
  const find = (id) => views.find((v) => String(v.id) === String(id));
  const again = async () => { m.close(); try { const list = await api.get('/tasks/views', opts.scope === 'project' ? { scope: 'project', project_id: opts.projectId } : { scope: 'list' }); if (list.length) manageViews(list, ctx, opts); } catch (err) { toastError(err); } };
  on(m.el, 'click', '[data-v-open]', (e, b) => { const v = find(b.dataset.vOpen); m.close(); ctx.navigate(viewHref(v, opts)); });
  on(m.el, 'click', '[data-v-ren]', async (e, b) => {
    const v = find(b.dataset.vRen); const name = await promptDialog({ title: 'Đổi tên chế độ xem', label: 'Tên mới', value: v.name, required: true });
    if (!name) return;
    try { await api.put(`/tasks/views/${v.id}`, { name }); toast('Đã đổi tên', 'success'); again(); } catch (err) { toastError(err); }
  });
  on(m.el, 'click', '[data-v-dup]', async (e, b) => { try { await api.post(`/tasks/views/${b.dataset.vDup}/duplicate`); toast('Đã nhân bản', 'success'); again(); } catch (err) { toastError(err); } });
  on(m.el, 'click', '[data-v-del]', async (e, b) => {
    const v = find(b.dataset.vDel);
    if (!(await confirmDialog(`Xóa chế độ xem "${v.name}"?`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/tasks/views/${v.id}`); toast('Đã xóa', 'success'); again(); } catch (err) { toastError(err); }
  });
}
/** Chọn cột hiển thị. all: [{key,label}] */
async function chooseColumns(ctx, all, current, storageKey) {
  const r = await formModal({
    title: 'Chọn cột hiển thị', size: 'sm', values: { cols: current },
    fields: [{ name: 'cols', label: 'Cột', type: 'checks', options: all.map((c) => ({ value: c.key, label: c.label })), required: true }],
    intro: html`<div class="small muted">Thứ tự cột theo danh sách dưới đây. Lựa chọn được ghi nhớ trên máy này và lưu cùng chế độ xem.</div>`,
  });
  if (!r) return;
  const cols = all.map((c) => c.key).filter((k) => r.cols.includes(k));
  if (storageKey) localStorage.setItem(storageKey, cols.join(','));
  ctx.setQuery({ cols: cols.join(',') }, { replace: true });
}
const colsFrom = (q, storageKey, allowed, def) => {
  const raw0 = q.cols || localStorage.getItem(storageKey) || '';
  const list = raw0.split(',').filter((k) => allowed.includes(k));
  return list.length ? list : def;
};

// ------------------------------------------------------------------ Danh sách công việc
async function listPage(el, ctx) {
  useCss();
  ctx.setTitle('Công việc');
  const q = ctx.query;
  const scope = q.scope || 'mine';
  const view = q.view || localStorage.getItem('tasks.view') || 'list';
  const isManager = store.me.managedDeptIds.length > 0;
  const hasTeam = (store.me.directReportIds || []).length > 0;
  const [counts, labels, cfg] = await Promise.all([api.get('/tasks/counts'), labelsList(), taskConfig()]);
  const scopes = [
    { key: 'mine', label: 'Tôi chủ trì', count: counts.mine }, { key: 'assigned', label: 'Tôi giao', count: counts.assigned },
    { key: 'collab', label: 'Tôi phối hợp', count: counts.collab }, { key: 'follow', label: 'Tôi theo dõi', count: counts.follow },
    hasTeam ? { key: 'team', label: 'Nhân viên của tôi' } : null,
    isManager ? { key: 'dept', label: 'Phòng tôi quản lý', count: counts.dept } : null,
    store.can('tasks.view_all') ? { key: 'all', label: 'Toàn cơ quan' } : null,
  ].filter(Boolean);
  const month = monthOf(q);
  const cal = view === 'calendar' ? calendarRange(month) : null;
  const gzoom = GZOOM[q.gzoom] ? q.gzoom : (localStorage.getItem('tasks.gzoom') || 'month');
  const ggroup = q.ggroup === 'assignee' ? 'assignee' : 'project';
  const filter = {
    scope: scope === 'all' ? '' : scope, status: q.status ?? (view === 'calendar' ? '' : 'open'), q: q.q, overdue: q.overdue, priority: q.priority,
    assignee_id: q.assignee_id, department_id: q.department_id, label_id: q.label_id, flag: q.flag,
    due_from: cal ? cal.from : q.due_from, due_to: cal ? cal.to : q.due_to, done_from: q.done_from, done_to: q.done_to,
  };
  const [rows, allMs] = await Promise.all([
    api.get('/tasks', filter),
    view === 'gantt' ? api.get('/tasks/milestones').catch(() => []) : Promise.resolve([]),
  ]);
  const deps = view === 'gantt' ? await depsFor(rows) : [];
  const projectIds = new Set(rows.map((t) => t.project_id).filter(Boolean));
  const milestones = allMs.filter((m) => projectIds.has(m.project_id));
  const link = (patch) => `#/tasks${qs({ ...q, ...patch })}`;
  const cols = colsFrom(q, 'tasks.cols', Object.keys(LIST_COLS), DEFAULT_COLS);
  const group = GROUPS[q.group] !== undefined ? (q.group || '') : '';
  // Lọc theo khoảng hạn / khoảng hoàn thành (từ bảng điều hành, lịch tháng)
  const rangeNote = [
    !cal && (q.due_from || q.due_to) ? `hạn hoàn thành ${q.due_from ? `từ ${fmtDate(q.due_from)}` : ''} ${q.due_to ? `đến ${fmtDate(q.due_to)}` : ''}` : '',
    q.done_from || q.done_to ? `hoàn thành ${q.done_from ? `từ ${fmtDate(q.done_from)}` : ''} ${q.done_to ? `đến ${fmtDate(q.done_to)}` : ''}` : '',
  ].filter(Boolean).join(', ');
  const moreLink = (d) => { const base = { ...q, view: 'list', due_from: d, due_to: d, month: '' }; delete base.status; const s = qs(base); return `#/tasks${s}${s ? '&' : '?'}status=${encodeURIComponent(filter.status || '')}`; };
  const exportUrl = `/api/tasks/export/gantt${qs(filter)}`;
  let body;
  if (view === 'kanban') body = kanban(rows);
  else if (view === 'gantt') body = html`${ganttToolbar(gzoom, ggroup)}${ganttView(rows, { milestones, groupBy: ggroup, zoom: gzoom, deps })}`;
  else if (view === 'calendar') body = html`${calendarToolbar(month)}${calendarView(rows, month, moreLink)}`;
  else {
    body = html`<div class="row wrap mb tk-listbar"><label class="row small" style="gap:6px">Nhóm theo <select data-group style="width:auto;min-height:30px;padding:2px 8px">
        ${Object.entries(GROUPS).filter(([k]) => k !== 'section').map(([k, l]) => html`<option value="${k}" ${group === k ? raw('selected') : ''}>${l}</option>`)}</select></label>
      <button class="btn sm" data-act="cols">${icon('columns', 'sm')} Cột hiển thị</button>
      <span class="small muted">Chọn ô đầu dòng để thao tác hàng loạt.</span></div>
      ${bulkBar()}${taskTable(rows, { cols, group, select: true })}`;
  }
  el.innerHTML = String(html`${pageHead({
    title: 'Công việc', sub: 'Giao việc, theo dõi tiến độ, duyệt kết quả',
    actions: html`<a class="btn" href="#/tasks/projects">${icon('folder', 'sm')} Dự án</a><a class="btn" href="#/tasks/recurring">${icon('refresh', 'sm')} Việc lặp lại</a>
      ${hasTeam ? html`<a class="btn" href="#/tasks/team">${icon('users', 'sm')} Nhân viên của tôi</a>` : ''}
      <a class="btn" href="#/tasks/report">${icon('bar-chart', 'sm')} Thống kê</a>
      ${store.can('tasks.create') ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Giao việc</button>` : ''}
      <button class="btn ghost" data-act="more" aria-label="Thêm thao tác">${icon('more')}</button>`,
  })}
    ${tabs(scopes.map((s) => ({ ...s, href: link({ scope: s.key, vid: '' }) })), scope)}
    <div class="filters">
      <input type="search" placeholder="Tìm theo tên, mã ${cfg.code_prefix || 'CV'}-000123, nhãn…" value="${q.q || ''}" data-f="q" aria-label="Tìm công việc">
      <select data-f="status" aria-label="Trạng thái"><option value="open" ${filter.status === 'open' ? raw('selected') : ''}>Đang mở</option><option value="" ${filter.status === '' ? raw('selected') : ''}>Tất cả trạng thái</option>
        ${Object.entries(STATUS).map(([k, [l]]) => html`<option value="${k}" ${filter.status === k ? raw('selected') : ''}>${l}</option>`)}</select>
      <select data-f="priority" aria-label="Mức ưu tiên"><option value="">Mọi mức ưu tiên</option>${PRIORITY_OPTS.map((o) => html`<option value="${o.value}" ${q.priority === o.value ? raw('selected') : ''}>${o.label}</option>`)}</select>
      <select data-f="flag" aria-label="Cờ"><option value="">Mọi cờ</option><option value="urgent" ${q.flag === 'urgent' ? raw('selected') : ''}>Khẩn cấp</option><option value="important" ${q.flag === 'important' ? raw('selected') : ''}>Quan trọng</option><option value="both" ${q.flag === 'both' ? raw('selected') : ''}>Khẩn cấp và quan trọng</option></select>
      ${labels.length ? html`<select data-f="label_id" aria-label="Nhãn"><option value="">Mọi nhãn</option>${labels.map((l) => html`<option value="${l.id}" ${String(l.id) === q.label_id ? raw('selected') : ''}>${l.name}</option>`)}</select>` : ''}
      ${scope === 'dept' || scope === 'all' ? html`<select data-f="department_id" aria-label="Phòng"><option value="">Mọi phòng</option>${store.depts.map((d) => html`<option value="${d.id}" ${String(d.id) === q.department_id ? raw('selected') : ''}>${d.name}</option>`)}</select>` : ''}
      <label class="check"><input type="checkbox" data-f="overdue" ${q.overdue === '1' ? raw('checked') : ''}> Chỉ việc quá hạn</label>
      <div class="ml-auto row"><span class="small muted">${rows.length} công việc</span>${q.vid ? badge('Chế độ xem đã lưu', 'blue') : ''}
        <button class="btn sm" data-act="views" title="Chế độ xem đã lưu">${icon('filter', 'sm')} Chế độ xem</button>
        ${viewSwitch(view, ['list', 'kanban', 'gantt', 'calendar'])}
        <button class="btn sm" data-act="csv" title="Xuất danh sách ra Excel" aria-label="Xuất danh sách ra Excel">${icon('download', 'sm')}</button></div></div>
    ${rangeNote ? html`<div class="row small mb">${badge(`Đang lọc: ${rangeNote}`, 'blue')}<a href="${link({ due_from: '', due_to: '', done_from: '', done_to: '' })}">Bỏ lọc khoảng ngày</a></div>` : ''}
    <div data-body>${body}</div>`);
  const apply = () => {
    const patch = {};
    $$('[data-f]', el).forEach((i) => { patch[i.dataset.f] = i.type === 'checkbox' ? (i.checked ? '1' : '') : i.value; });
    ctx.setQuery(patch, { replace: true });
  };
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', apply));
  const gs = $('[data-group]', el); if (gs) gs.addEventListener('change', () => ctx.setQuery({ group: gs.value }, { replace: true }));
  on(el, 'click', '[data-view]', (e, t) => { localStorage.setItem('tasks.view', t.dataset.view); ctx.setQuery({ view: t.dataset.view }, { replace: true }); });
  bindViewExtras(el, ctx, { month, milestones, exportUrl });
  on(el, 'click', '[data-tid]', (e, t) => { if (e.target.closest('.sel, input, a, button')) return; ctx.navigate(`/tasks/${t.dataset.tid}`); });
  on(el, 'click', '[data-act=csv]', (e, b) => exportMenu(b, `/api/tasks${qs(filter)}`));
  on(el, 'click', '[data-act=cols]', () => chooseColumns(ctx, Object.entries(LIST_COLS).map(([key, c]) => ({ key, label: c.label })), cols, 'tasks.cols'));
  on(el, 'click', '[data-act=views]', (e, b) => savedViewsMenu(b, ctx, { scope: 'list', basePath: '/tasks' }));
  bindKanban(el, () => ctx.setQuery({}, { replace: true }));
  bindBulk(el, () => ctx.setQuery({}, { replace: true }));
  const openNew = async () => { const r = await openTaskForm(); if (r && r.id) ctx.navigate(`/tasks/${r.id}`); };
  on(el, 'click', '[data-act=new]', openNew);
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    store.can('tasks.create') ? { label: 'Nhập công việc từ Excel', icon: 'upload', href: '#/tasks/import' } : null,
    { label: 'Ma trận ưu tiên (khẩn cấp, quan trọng)', icon: 'grid', href: '#/tasks/report?tab=matrix' },
    { label: 'Báo cáo thời lượng định mức', icon: 'clock', href: '#/tasks/report?tab=hours' },
    { label: 'Xuất Gantt ra Excel', icon: 'download', onClick: () => saveFile(exportUrl) },
    { sep: true },
    { label: 'Quản lý nhãn', icon: 'hash', onClick: () => manageLabels(() => ctx.setQuery({}, { replace: true })) },
    store.can('tasks.config') ? { label: 'Cấu hình phân hệ công việc', icon: 'settings', onClick: configDialog } : null,
  ]));
  if (q.new === '1') { history.replaceState(null, '', link({ new: '' })); openNew(); }
}

// ------------------------------------------------------------------ Nhãn, cấu hình
async function manageLabels(onChanged) {
  const labels = await labelsList(true);
  const m = modal({
    title: 'Nhãn công việc', size: 'lg',
    body: html`<p class="small muted">Nhãn dùng chung toàn cơ quan để phân loại, tìm và lọc công việc. Người tạo nhãn (hoặc người có quyền cấu hình) được sửa, xóa nhãn.</p>
      ${labels.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Nhãn</th><th>Mô tả</th><th class="num">Số việc</th><th></th></tr></thead><tbody>
      ${labels.map((l) => html`<tr><td><span class="badge ${TONES[l.tone] ? l.tone : 'blue'}">${l.name}</span></td><td class="small">${l.description || ''}</td><td class="num">${l.task_count}</td>
        <td class="nowrap">${l.can_manage ? html`<button class="btn xs" data-l-edit="${l.id}">${icon('edit', 'sm')} Sửa</button> <button class="btn xs ghost" data-l-del="${l.id}" aria-label="Xóa nhãn ${l.name}">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>`
    : empty('Chưa có nhãn', 'hash')}`,
    footer: html`${store.can('tasks.create') ? html`<button class="btn primary" data-l-new>${icon('plus', 'sm')} Thêm nhãn</button>` : ''}<button class="btn" data-close>Đóng</button>`,
  });
  const form = (l) => formModal({
    title: l ? 'Sửa nhãn' : 'Thêm nhãn', size: 'sm', values: l || { tone: 'blue' },
    fields: [{ name: 'name', label: 'Tên nhãn', required: true, full: true }, { name: 'tone', label: 'Màu', type: 'select', required: true, full: true, options: Object.entries(TONES).map(([value, label]) => ({ value, label })) },
      { name: 'description', label: 'Mô tả', full: true }],
    onSubmit: (v) => (l ? api.put(`/tasks/labels/${l.id}`, v) : api.post('/tasks/labels', v)),
  });
  const done = () => { m.close(); labelsList(true).then(() => { if (onChanged) onChanged(); manageLabels(onChanged); }); };
  on(m.el, 'click', '[data-l-new]', async () => { if (await form()) done(); });
  on(m.el, 'click', '[data-l-edit]', async (e, b) => { if (await form(labels.find((x) => String(x.id) === b.dataset.lEdit))) done(); });
  on(m.el, 'click', '[data-l-del]', async (e, b) => {
    const l = labels.find((x) => String(x.id) === b.dataset.lDel);
    if (!(await confirmDialog(`Xóa nhãn "${l.name}"? Nhãn sẽ được gỡ khỏi ${l.task_count} công việc.`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/tasks/labels/${l.id}`); toast('Đã xóa nhãn', 'success'); done(); } catch (err) { toastError(err); }
  });
}
async function configDialog() {
  CONFIG = null;
  const c = await taskConfig();
  const r = await formModal({
    title: 'Cấu hình phân hệ công việc', size: 'sm',
    values: { code_prefix: c.code_prefix, require_due: c.require_due, require_description: c.require_description, hours_per_day: c.hours_per_day, spi_warn: c.spi_warn },
    fields: [
      { name: 'code_prefix', label: 'Tiền tố mã công việc', required: true, full: true, help: 'Chỉ gồm chữ cái, tối đa 6 ký tự. VD: CV thì mã là CV-000123' },
      { name: 'require_due', label: 'Hạn hoàn thành', type: 'checkbox', checkLabel: 'Bắt buộc nhập hạn khi giao việc (mọi công việc)' },
      { name: 'require_description', label: 'Mô tả', type: 'checkbox', checkLabel: 'Bắt buộc nhập mô tả, yêu cầu khi giao việc' },
      { name: 'hours_per_day', label: 'Số giờ làm việc một ngày', type: 'number', min: 1, max: 24, step: 0.5, required: true, full: true, help: 'Dùng tính mức tải. Mặc định 8 giờ (Bộ luật Lao động 2019, Điều 105); HCTH xác nhận theo nội quy.' },
      { name: 'spi_warn', label: 'Ngưỡng cảnh báo chậm tiến độ (SPI)', type: 'number', min: 0.5, max: 1, step: 0.01, required: true, full: true, help: 'SPI dưới ngưỡng này được đánh giá Chậm tiến độ; từ ngưỡng đến dưới 1 là Chậm nhẹ.' },
    ],
    onSubmit: (v) => api.put('/tasks/config', { ...v, require_due: v.require_due ? 1 : 0, require_description: v.require_description ? 1 : 0 }),
  });
  if (r) { CONFIG = null; toast('Đã lưu cấu hình', 'success'); }
}

// ------------------------------------------------------------------ Chi tiết công việc
async function detailPage(el, ctx) {
  useCss();
  const [t] = await Promise.all([api.get(`/tasks/${ctx.params.id}`), labelsList(), taskConfig()]);
  ctx.setTitle(t.title);
  const me = store.me.id;
  const p = t.perm;
  const isAssignee = t.assignee_id === me;
  const open = ['todo', 'doing'].includes(t.status);
  const pendingExt = t.extensions.find((x) => x.status === 'pending');
  const reload = () => ctx.navigate(`/tasks/${t.id}`);
  const actions = [
    open && t.status === 'todo' && p.collaborate ? html`<button class="btn" data-act="start">${icon('activity', 'sm')} Bắt đầu thực hiện</button>` : '',
    open && p.collaborate ? html`<button class="btn" data-act="progress">${icon('bar-chart', 'sm')} Cập nhật tiến độ</button>` : '',
    open && (isAssignee || p.manage) ? html`<button class="btn success" data-act="submit">${icon('check', 'sm')} Báo cáo kết quả</button>` : '',
    t.status === 'review' && p.approve ? html`<button class="btn success" data-act="approve">${icon('user-check', 'sm')} Duyệt hoàn thành</button><button class="btn warning" data-act="return">${icon('undo', 'sm')} Trả lại</button>` : '',
    html`<button class="btn ghost" data-act="more" aria-label="Thêm thao tác">${icon('more')}</button>`,
  ];
  const fields = t.fields || [];
  const hasFieldValues = fields.some((f) => f.type !== 'heading');
  const visFields = (() => { const vals = {}; for (const f of fields) vals[cfName(f)] = t.field_values[f.id] ?? null; return cfVisible(fields, vals); })();
  const depRow = (d, side) => {
    const id = side === 'pred' ? d.predecessor_id : d.successor_id;
    const st = side === 'pred' ? d.predecessor_status : d.successor_status;
    return html`<div class="list-item"><div class="grow"><a href="#/tasks/${id}"><span class="tk-code">${side === 'pred' ? d.predecessor_code : d.successor_code}</span> ${side === 'pred' ? d.predecessor_title : d.successor_title}</a>
      <div class="small muted">${DEP_TYPES[d.type] || d.type}${d.lag_days ? `, trễ ${d.lag_days} ngày` : ''}</div></div>${statusBadge(STATUS, st)}
      ${p.deps && side === 'pred' ? html`<button class="btn xs ghost" data-dep-edit="${d.id}" aria-label="Sửa phụ thuộc">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-dep-del="${d.id}" aria-label="Bỏ phụ thuộc">${icon('x', 'sm')}</button>` : ''}</div>`;
  };
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/tasks">Công việc</a>${t.project_id ? html` › <a href="#/tasks/projects/${t.project_id}">${t.project_name}</a>` : ''}${t.parent ? html` › <a href="#/tasks/${t.parent.id}">${t.parent.title}</a>` : ''}`,
    title: t.title, sub: html`<span class="tk-code">${codeOf(t)}</span>, Giao bởi ${t.assigner_name}, ${relTime(t.created_at)}`, actions,
  })}
  ${t.locked ? html`<div class="card card-body mb tk-note">${icon('lock', 'sm')} Công việc đã hoàn thành, dự án khóa sửa kết quả: chỉ quản lý dự án được thay đổi.</div>` : ''}
  ${pendingExt && p.manage ? html`<div class="card card-body mb" style="border-left:4px solid var(--warning)"><b>${pendingExt.requested_by_name}</b> đề nghị gia hạn đến <b>${fmtDateTime(pendingExt.new_due)}</b>: ${pendingExt.reason}
    <div class="row mt"><button class="btn sm success" data-ext="${pendingExt.id}" data-approve="1">Đồng ý gia hạn</button><button class="btn sm" data-ext="${pendingExt.id}" data-approve="0">Không đồng ý</button></div></div>` : ''}
  ${t.date_warnings && t.date_warnings.length ? html`<div class="card card-body mb tk-note warn">${icon('alert', 'sm')} ${t.date_warnings.join('. ')}</div>` : ''}
  <div class="grid side"><div class="stack">
    <div class="card card-body">
      <div class="row wrap mb">${taskStatus(t)} ${statusBadge(PRIORITY, t.priority)} ${flagBadges(t)} ${t.quality ? badge(`Chất lượng: ${t.quality === 'dat' ? 'Đạt' : 'Không đạt'}`, t.quality === 'dat' ? 'green' : 'red') : ''}
        ${t.on_time !== null ? badge(t.on_time ? 'Đúng hạn' : 'Trễ hạn', t.on_time ? 'green' : 'orange') : ''}${labelChips(t.label_ids)}
        ${p.work ? html`<button class="btn xs ghost" data-act="labels">${icon('hash', 'sm')} Nhãn, cờ</button>` : ''}</div>
      <div class="row mb">${progressBar(t.progress, t.status === 'done' ? 'green' : t.overdue ? 'red' : '')}<b>${t.progress}%</b></div>
      ${t.expected_output ? html`<div class="mb"><div class="small muted bold">Sản phẩm đầu ra</div><div>${t.expected_output}</div></div>` : ''}
      <div class="small muted bold">Mô tả, yêu cầu</div><div class="pre">${t.description ? textToHtml(t.description) : html`<span class="muted">Không có mô tả</span>`}</div>
      ${t.result ? html`<hr><div class="small muted bold">Báo cáo kết quả (${fmtDateTime(t.submitted_at)})</div><div class="pre">${textToHtml(t.result)}</div>
        ${t.quality_note ? html`<div class="mt small"><b>Nhận xét của người duyệt:</b> ${t.quality_note}</div>` : ''}` : ''}
    </div>
    ${hasFieldValues ? html`<div class="card"><div class="card-head">${icon('list', 'sm')}<h3>Thông tin bổ sung</h3>${p.fields ? html`<div class="actions"><button class="btn sm" data-act="fields">${icon('edit', 'sm')} Cập nhật</button></div>` : ''}</div>
      <div class="card-body"><div class="detail-grid">${fields.filter((f) => visFields.has(f.id)).map((f) => (f.type === 'heading' ? html`<div class="section-title tk-span">${f.name}</div>`
        : html`<div class="k">${f.name}${f.required ? html` <span class="req">*</span>` : ''}</div><div>${cfDisplay(f, t.field_values[f.id], t.field_files)}</div>`))}</div></div></div>` : ''}
    <div class="card"><div class="card-head">${icon('check', 'sm')}<h3>Các bước thực hiện (${t.checklist.filter((c) => c.done).length}/${t.checklist.length})</h3></div>
      <div class="card-body">${t.checklist.map((c) => html`<div class="row" style="padding:3px 0"><label class="check"><input type="checkbox" data-chk="${c.id}" ${c.done ? raw('checked') : ''} ${p.collaborate ? '' : raw('disabled')}>
        <span style="${c.done ? 'text-decoration:line-through;color:var(--faint)' : ''}">${c.content}</span></label>${p.work ? html`<button class="btn xs ghost ml-auto" data-delchk="${c.id}" aria-label="Xóa bước">${icon('x', 'sm')}</button>` : ''}</div>`)}
        ${p.collaborate && open ? html`<div class="row mt"><input placeholder="Thêm bước…" data-newchk aria-label="Thêm bước"><button class="btn sm" data-act="addchk">Thêm</button></div>` : ''}</div></div>
    <div class="card"><div class="card-head">${icon('git-merge', 'sm')}<h3>Công việc con (${t.subtasks.length})</h3>${p.work && open ? html`<div class="actions"><button class="btn sm" data-act="sub">${icon('plus', 'sm')} Thêm việc con</button></div>` : ''}</div>
      <div class="card-body tight">${t.subtasks.length ? html`<div class="list">${t.subtasks.map((s) => html`<a class="list-item" href="#/tasks/${s.id}">${avatar(s.assignee_id, 'sm')}<div class="grow"><div class="title">${s.title}</div><div class="small muted">${codeOf(s)}, ${s.assignee_name}, ${s.due_date ? fmtDateTime(s.due_date) : 'không hạn'}</div></div>${taskStatus(s)}</a>`)}</div>` : html`<div class="muted small" style="padding:8px 16px">Chưa có công việc con</div>`}</div></div>
    ${t.project_id ? html`<div class="card"><div class="card-head">${icon('workflow', 'sm')}<h3>Công việc phụ thuộc</h3>
        ${p.deps ? html`<div class="actions"><button class="btn sm" data-act="dep-add">${icon('plus', 'sm')} Thêm công việc trước</button></div>` : ''}</div>
      <div class="card-body tight">
        <div class="small muted bold tk-sub">Công việc trước (phải thực hiện trước việc này)</div>
        ${t.predecessors.length ? html`<div class="list">${t.predecessors.map((d) => depRow(d, 'pred'))}</div>` : html`<div class="muted small tk-sub">Không có</div>`}
        <div class="small muted bold tk-sub">Công việc sau (chờ việc này)</div>
        ${t.successors.length ? html`<div class="list">${t.successors.map((d) => depRow(d, 'succ'))}</div>` : html`<div class="muted small tk-sub">Không có</div>`}
        ${t.project_settings ? html`<div class="small muted tk-sub">Dự án ${t.project_settings.dep_mode === 'block' ? 'chặn' : 'chỉ cảnh báo'} khi bắt đầu, hoàn thành sai thứ tự${t.project_settings.dep_auto_shift ? '; tự dời ngày việc sau khi việc trước đổi ngày' : ''}.</div>` : ''}
      </div></div>` : ''}
    <div class="card card-body" data-comments></div>
  </div>
  <div class="stack">
    <div class="card card-body"><div class="detail-grid">
      <div class="k">Mã công việc</div><div class="tk-code">${codeOf(t)}</div>
      <div class="k">Người giao</div><div>${userCell(t.assigner_id)}</div>
      <div class="k">Người chủ trì</div><div>${userCell(t.assignee_id)}</div>
      <div class="k">Phối hợp</div><div>${t.collaborators.length ? t.collaborators.map((u) => html`<div>${userCell(u)}</div>`) : html`<span class="muted">—</span>`}</div>
      <div class="k">Theo dõi</div><div>${t.followers.length ? avatars(t.followers, 8) : html`<span class="muted">—</span>`}</div>
      <div class="k">Phòng chủ trì</div><div>${t.department_name || '—'}</div>
      <div class="k">Ngày bắt đầu</div><div>${fmtDate(t.start_date) || '—'}</div>
      <div class="k">Hạn hoàn thành</div><div>${dueLabel(t)}${t.original_due_date && t.original_due_date !== t.due_date ? html`<div class="small muted">Hạn ban đầu: ${fmtDateTime(t.original_due_date)}</div>` : ''}</div>
      <div class="k">Định mức</div><div>${t.estimated_hours !== null && t.estimated_hours !== undefined ? `${fmtNum(t.estimated_hours, 1)} giờ` : html`<span class="muted">—</span>`}</div>
      ${t.actual_done_at && t.status === 'done' ? html`<div class="k">Hoàn thành thực tế</div><div>${fmtDateTime(t.actual_done_at)}${p.edit_done_at ? html` <button class="btn xs ghost" data-act="done-at" aria-label="Sửa ngày hoàn thành thực tế">${icon('edit', 'sm')}</button>` : ''}</div>` : ''}
      ${t.completed_at && t.completed_at !== t.actual_done_at ? html`<div class="k">Duyệt hoàn thành</div><div>${fmtDateTime(t.completed_at)}</div>` : ''}
      ${t.sections.length ? html`<div class="k">Nhóm việc</div><div><select data-section ${p.work ? '' : raw('disabled')} aria-label="Nhóm việc"><option value="">—</option>${t.sections.map((s) => html`<option value="${s.id}" ${s.id === t.section_id ? raw('selected') : ''}>${s.name}</option>`)}</select></div>` : ''}
      ${t.source_type ? html`<div class="k">Nguồn</div><div>${sourceLink(t)}</div>` : ''}
    </div>
    ${t.completion_edits.length ? html`<div class="mt small"><div class="bold">Điều chỉnh ngày hoàn thành</div>${t.completion_edits.map((c) => html`<div class="muted">${fmtDateTime(c.created_at)}, ${c.user_name}: từ ${fmtDateTime(c.old_value) || 'trống'} thành ${fmtDateTime(c.new_value)}. Lý do: ${c.reason}</div>`)}</div>` : ''}
    </div>
    <div class="card card-body" data-files></div>
    ${t.extensions.length ? html`<div class="card"><div class="card-head"><h3>Gia hạn</h3></div><div class="card-body">${t.extensions.map((x) => html`<div class="small mb">${badge(x.status === 'pending' ? 'Chờ duyệt' : x.status === 'approved' ? 'Đồng ý' : 'Không đồng ý', x.status === 'approved' ? 'green' : x.status === 'pending' ? 'orange' : 'red')}
      Từ ${fmtDateTime(x.old_due) || 'không hạn'} đến <b>${fmtDateTime(x.new_due)}</b><div class="muted">${x.requested_by_name}: ${x.reason}</div>${x.note ? html`<div class="muted">Ý kiến: ${x.note}</div>` : ''}</div>`)}</div></div>` : ''}
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử</h3></div><div class="card-body" style="max-height:420px;overflow:auto">${historyTimeline(t.history)}</div></div>
  </div></div>`);

  mountComments($('[data-comments]', el), { entity: 'task', entityId: t.id });
  mountAttachments($('[data-files]', el), { entity: 'task', entityId: t.id, canUpload: p.collaborate || p.manage });

  const act = async (fn, okMsg) => { try { const r = await fn(); if (okMsg) toast(okMsg, 'success'); warnToast(r); reload(); } catch (e) { toastError(e); } };
  on(el, 'click', '[data-act=start]', () => act(() => api.post(`/tasks/${t.id}/start`), 'Đã bắt đầu'));
  on(el, 'click', '[data-act=progress]', async () => {
    const r = await formModal({
      title: 'Cập nhật tiến độ', size: 'sm', values: { progress: t.progress },
      fields: [{ name: 'progress', label: 'Tiến độ (%)', type: 'number', min: 0, max: 100, required: true, full: true }, { name: 'note', label: 'Nội dung đã thực hiện', type: 'textarea', rows: 3 }],
      onSubmit: (v) => api.post(`/tasks/${t.id}/progress`, v),
    });
    if (r) { toast('Đã cập nhật', 'success'); warnToast(r); reload(); }
  });
  on(el, 'click', '[data-act=submit]', async () => {
    const r = await formModal({
      title: 'Báo cáo kết quả thực hiện', size: 'lg',
      intro: t.require_approval && t.assigner_id !== t.assignee_id ? html`<div class="small muted">Kết quả sẽ được trình <b>${t.assigner_name}</b> duyệt hoàn thành và đánh giá chất lượng.</div>` : '',
      fields: [{ name: 'result', label: 'Kết quả, sản phẩm đã hoàn thành', type: 'textarea', rows: 5, required: true, placeholder: 'VD: Đã dự thảo Tờ trình số…, trình Giám đốc ký ngày…' }, { name: 'file_ids', label: 'Sản phẩm đính kèm', type: 'files' }],
      onSubmit: async (v) => {
        try { return await api.post(`/tasks/${t.id}/submit`, v); } catch (e) {
          if (/công việc con/.test(e.message) && await confirmDialog(`${e.message}. Vẫn báo cáo hoàn thành?`)) return api.post(`/tasks/${t.id}/submit`, { ...v, force: true });
          throw e;
        }
      },
    });
    if (r) { toast(r.status === 'done' ? 'Đã hoàn thành' : 'Đã trình duyệt kết quả', 'success'); warnToast(r); reload(); }
  });
  on(el, 'click', '[data-act=approve]', async () => {
    const r = await formModal({
      title: 'Duyệt hoàn thành công việc', size: 'sm', values: { quality: 'dat' },
      fields: [{ name: 'quality', label: 'Đánh giá chất lượng sản phẩm', type: 'radio', options: [{ value: 'dat', label: 'Đạt yêu cầu' }, { value: 'khong_dat', label: 'Không đạt yêu cầu' }], required: true, full: true },
        { name: 'note', label: 'Nhận xét', type: 'textarea', rows: 3 }],
      intro: html`<div class="small muted">Kết quả đánh giá chất lượng được dùng làm căn cứ chấm điểm tiêu chí "Chất lượng" (QĐ 09/QĐ-BQLDA-HCTH).</div>`,
      onSubmit: (v) => api.post(`/tasks/${t.id}/approve`, v),
    });
    if (r) { toast('Đã duyệt hoàn thành', 'success'); warnToast(r); reload(); }
  });
  on(el, 'click', '[data-act=return]', async () => {
    const note = await promptDialog({ title: 'Trả lại kết quả', label: 'Lý do, yêu cầu bổ sung', multiline: true, required: true, okText: 'Trả lại' });
    if (note) act(() => api.post(`/tasks/${t.id}/return`, { note }), 'Đã trả lại');
  });
  on(el, 'click', '[data-ext]', async (e, b) => {
    const approve = b.dataset.approve === '1';
    const note = await promptDialog({ title: approve ? 'Đồng ý gia hạn' : 'Không đồng ý gia hạn', label: 'Ý kiến (không bắt buộc)', multiline: true });
    if (note === null) return;
    act(() => api.post(`/tasks/extensions/${b.dataset.ext}/decide`, { approve, note }), 'Đã xử lý đề nghị gia hạn');
  });
  const editLabels = async () => {
    const labels = await labelsList();
    const r = await formModal({
      title: 'Nhãn và cờ ưu tiên', size: 'sm',
      values: { labels: (t.label_ids || []).map(String), is_urgent: !!t.is_urgent, is_important: !!t.is_important },
      fields: [
        { name: 'is_urgent', label: 'Khẩn cấp', type: 'checkbox', checkLabel: 'Đánh dấu khẩn cấp' }, { name: 'is_important', label: 'Quan trọng', type: 'checkbox', checkLabel: 'Đánh dấu quan trọng' },
        labels.length ? { name: 'labels', label: 'Nhãn', type: 'checks', options: labels.map((l) => ({ value: String(l.id), label: l.name })) } : { name: 'nolabel', type: 'html', html: html`<div class="small muted">Chưa có nhãn nào. Tạo nhãn tại trang Công việc, mục Quản lý nhãn.</div>` },
      ],
      onSubmit: async (v) => {
        await api.put(`/tasks/${t.id}/flags`, { is_urgent: v.is_urgent ? 1 : 0, is_important: v.is_important ? 1 : 0 });
        if (labels.length) await api.put(`/tasks/${t.id}/labels`, { labels: (v.labels || []).map(Number) });
        return true;
      },
    });
    if (r) { toast('Đã cập nhật', 'success'); reload(); }
  };
  on(el, 'click', '[data-act=labels]', editLabels);
  on(el, 'click', '[data-act=fields]', async () => {
    let cf = null;
    const r = await formModal({
      title: 'Cập nhật thông tin bổ sung', size: 'lg', fields: [{ name: '_cf', type: 'html', html: html`<div data-cf-edit></div>` }],
      onChange: (v, form) => { if (!cf) cf = mountCf($('[data-cf-edit]', form.container), fields, t.field_values, t.field_files); },
      onSubmit: async () => {
        const vals = cf ? cf.collect() : null;
        if (!vals) { toast('Vui lòng nhập đủ các trường bắt buộc', 'warning'); return false; }
        return api.put(`/tasks/${t.id}/fields`, { fields: vals });
      },
    });
    if (r) { toast('Đã cập nhật', 'success'); reload(); }
  });
  const editDoneAt = async () => {
    const r = await formModal({
      title: 'Điều chỉnh ngày hoàn thành thực tế', size: 'sm', values: { completed_at: t.actual_done_at },
      intro: html`<div class="small muted">Việc điều chỉnh được ghi vào lịch sử công việc kèm lý do và người điều chỉnh. Ngày này dùng để tính đúng hạn trong thống kê, đánh giá.</div>`,
      fields: [{ name: 'completed_at', label: 'Ngày giờ hoàn thành thực tế', type: 'datetime', required: true, full: true }, { name: 'reason', label: 'Lý do điều chỉnh', type: 'textarea', rows: 3, required: true }],
      onSubmit: (v) => api.post(`/tasks/${t.id}/completed-at`, v),
    });
    if (r) { toast('Đã điều chỉnh ngày hoàn thành', 'success'); reload(); }
  };
  on(el, 'click', '[data-act=done-at]', editDoneAt);
  const depForm = async (d) => {
    let opts = [];
    if (!d) {
      const list = await api.get('/tasks', { project_id: t.project_id, status: '', limit: 2000 });
      const taken = new Set([t.id, ...t.predecessors.map((x) => x.predecessor_id)]);
      opts = list.filter((x) => !taken.has(x.id)).map((x) => ({ value: x.id, label: `${codeOf(x)} ${x.title}` }));
      if (!opts.length) { toast('Dự án không còn công việc nào khác để chọn', 'info'); return null; }
    }
    return formModal({
      title: d ? 'Sửa phụ thuộc' : 'Thêm công việc trước', size: 'sm', values: d ? { type: d.type, lag_days: d.lag_days } : { type: 'FS', lag_days: 0 },
      fields: [
        d ? { name: 'x', type: 'html', html: html`<div class="small">Công việc trước: <b>${d.predecessor_code} ${d.predecessor_title}</b></div>` }
          : { name: 'predecessor_id', label: 'Công việc trước', type: 'select', numeric: true, required: true, full: true, options: opts },
        { name: 'type', label: 'Kiểu phụ thuộc', type: 'select', required: true, full: true, options: Object.entries(DEP_TYPES).map(([value, label]) => ({ value, label: `${label} (${value})` })) },
        { name: 'lag_days', label: 'Số ngày trễ (âm là được chồng lấn)', type: 'number', step: 1, full: true },
        { name: 'h', type: 'html', html: html`<div class="small muted" data-dep-help></div>` },
      ],
      onChange: (v, f) => { const h = $('[data-dep-help]', f.container); if (h) h.textContent = DEP_HELP[v.type] || ''; },
      onSubmit: (v) => (d ? api.put(`/tasks/deps/${d.id}`, { type: v.type, lag_days: v.lag_days || 0 }) : api.post(`/tasks/${t.id}/deps`, { predecessor_id: v.predecessor_id, type: v.type, lag_days: v.lag_days || 0 })),
    });
  };
  on(el, 'click', '[data-act=dep-add]', async () => { try { const r = await depForm(); if (r) { toast('Đã thêm phụ thuộc', 'success'); warnToast(r); reload(); } } catch (err) { toastError(err); } });
  on(el, 'click', '[data-dep-edit]', async (e, b) => {
    const d = t.predecessors.find((x) => String(x.id) === b.dataset.depEdit);
    const r = await depForm(d); if (r) { toast('Đã lưu', 'success'); warnToast(r); reload(); }
  });
  on(el, 'click', '[data-dep-del]', async (e, b) => {
    if (!(await confirmDialog('Bỏ phụ thuộc này?', { okText: 'Bỏ phụ thuộc' }))) return;
    act(() => api.del(`/tasks/deps/${b.dataset.depDel}`), 'Đã bỏ phụ thuộc');
  });
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    p.manage ? { label: 'Sửa công việc', icon: 'edit', onClick: async () => { if (await openTaskForm({ task: t })) reload(); } } : null,
    store.can('tasks.create') ? { label: 'Nhân bản công việc', icon: 'copy', onClick: () => cloneTask(t, ctx) } : null,
    isAssignee && open && !pendingExt ? { label: 'Đề nghị gia hạn', icon: 'clock', onClick: async () => {
      const r = await formModal({ title: 'Đề nghị gia hạn', size: 'sm', values: { new_due: t.due_date ? addDays(t.due_date, 3) : todayStr() },
        fields: [{ name: 'new_due', label: 'Hạn mới đề nghị', type: 'datetime', required: true, full: true }, { name: 'reason', label: 'Lý do', type: 'textarea', required: true, rows: 3 }],
        onSubmit: (v) => api.post(`/tasks/${t.id}/extensions`, v) });
      if (r) { toast('Đã gửi đề nghị gia hạn', 'success'); warnToast(r); reload(); }
    } } : null,
    p.work ? { label: 'Nhãn, cờ khẩn cấp, quan trọng', icon: 'hash', onClick: editLabels } : null,
    p.manage && open ? { label: 'Hủy công việc', icon: 'x', danger: true, onClick: async () => {
      const reason = await promptDialog({ title: 'Hủy công việc', label: 'Lý do hủy', required: true, multiline: true, okText: 'Hủy công việc' });
      if (reason) act(() => api.post(`/tasks/${t.id}/cancel`, { reason }), 'Đã hủy');
    } } : null,
    p.manage && ['done', 'cancelled'].includes(t.status) ? { label: 'Mở lại công việc', icon: 'refresh', onClick: () => act(() => api.post(`/tasks/${t.id}/reopen`), 'Đã mở lại') } : null,
    p.manage && t.status === 'done' ? { label: 'Trả lại (yêu cầu làm lại)', icon: 'undo', onClick: async () => {
      const note = await promptDialog({ title: 'Trả lại kết quả', label: 'Lý do', multiline: true, required: true });
      if (note) act(() => api.post(`/tasks/${t.id}/return`, { note }), 'Đã trả lại');
    } } : null,
    p.edit_done_at ? { label: 'Điều chỉnh ngày hoàn thành thực tế', icon: 'calendar', onClick: editDoneAt } : null,
    { label: 'Sao chép liên kết', icon: 'link', onClick: () => { navigator.clipboard.writeText(`${location.origin}/#/tasks/${t.id}`); toast('Đã sao chép liên kết', 'success'); } },
    p.manage ? { sep: true } : null,
    p.manage ? { label: 'Xóa công việc', icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog('Xóa công việc này (kèm các việc con)?', { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/tasks/${t.id}`); toast('Đã xóa', 'success'); ctx.navigate('/tasks'); } catch (err) { toastError(err); }
    } } : null,
  ]));
  on(el, 'change', '[data-chk]', (e, c) => act(() => api.put(`/tasks/checklist/${c.dataset.chk}`, { done: c.checked })));
  on(el, 'click', '[data-delchk]', (e, b) => act(() => api.del(`/tasks/checklist/${b.dataset.delchk}`)));
  const addChk = () => { const i = $('[data-newchk]', el); if (i.value.trim()) act(() => api.post(`/tasks/${t.id}/checklist`, { content: i.value.trim() })); };
  on(el, 'click', '[data-act=addchk]', addChk);
  const nc = $('[data-newchk]', el); if (nc) nc.addEventListener('keydown', (e) => { if (e.key === 'Enter') addChk(); });
  on(el, 'click', '[data-act=sub]', async () => {
    const r = await openTaskForm({ title: 'Thêm công việc con', values: { parent_id: t.id, project_id: t.project_id, due_date: t.due_date } });
    if (r) reload();
  });
  const sec = $('[data-section]', el);
  if (sec) sec.addEventListener('change', () => act(() => api.post(`/tasks/${t.id}/move`, { section_id: sec.value || null })));
}
function sourceLink(t) {
  if (t.source_type === 'recurring') return html`<a href="#/tasks/recurring">${icon('refresh', 'sm')} Công việc lặp lại #${t.source_id}</a>`;
  const map = { doc_incoming: ['Văn bản đến', '/docs/incoming/'], meeting: ['Cuộc họp', '/meetings/'], workflow: ['Quy trình', '/workflow/jobs/'], request: ['Đề xuất', '/requests/'], goal: ['Mục tiêu', '/goals/'], onboarding: ['Hội nhập, nghỉ việc', '/onboarding/'], chat_message: ['Tin nhắn', '/chat/msg/'], citizen_petition: ['Đơn thư', '/citizen/petitions/'] };
  const m = map[t.source_type];
  return m ? html`<a href="#${m[1]}${t.source_id}">${m[0]} #${t.source_id}</a>` : `${t.source_type} #${t.source_id}`;
}

// ------------------------------------------------------------------ Dự án
async function projectFields(p) {
  return [
    { name: 'name', label: 'Tên dự án / nhóm công việc', required: true, full: true },
    { name: 'code', label: 'Mã' }, { name: 'department_id', label: 'Phòng chủ trì', type: 'department' },
    { name: 'owner_id', label: 'Quản lý dự án', type: 'user' },
    { name: 'visibility', label: 'Phạm vi xem', type: 'select', required: true, options: [{ value: 'members', label: 'Chỉ thành viên' }, { value: 'department', label: 'Cả phòng chủ trì' }, { value: 'public', label: 'Toàn cơ quan' }] },
    { name: 'start_date', label: 'Bắt đầu', type: 'date' }, { name: 'end_date', label: 'Kết thúc dự kiến', type: 'date' },
    { name: 'managers', label: 'Đồng quản lý', type: 'users' }, { name: 'members', label: 'Thành viên', type: 'users' },
    { name: 'description', label: 'Mô tả, mục tiêu', type: 'textarea', rows: 3 },
    p ? null : { name: 'sections_text', label: 'Các nhóm việc / giai đoạn (mỗi dòng một nhóm)', type: 'textarea', rows: 3, value: 'Chuẩn bị đầu tư\nThực hiện dự án\nKết thúc, quyết toán' },
  ].filter(Boolean);
}
/** Tạo dự án từ mẫu hoặc nhân bản dự án: tên, ngày bắt đầu mới, tùy chọn chép thành viên. */
async function newProjectFrom({ templateId = null, project = null }, ctx) {
  const r = await formModal({
    title: templateId ? 'Tạo dự án từ mẫu' : `Nhân bản dự án "${project.name}"`, size: 'sm', submitText: 'Tạo dự án',
    values: { name: project ? `${project.name} (bản sao)` : '', start_date: todayStr(), copy_members: !templateId, owner_id: store.me.id, department_id: store.me.department_id },
    intro: html`<div class="small muted">Chép nhóm việc, mốc, công việc, việc con, các bước thực hiện, trường tùy chỉnh, nhãn và phụ thuộc. Mọi ngày được tính lại theo ngày bắt đầu mới, giữ nguyên khoảng cách. Công việc mới ở trạng thái Chưa thực hiện.</div>`,
    fields: [
      { name: 'name', label: 'Tên dự án mới', required: true, full: true }, { name: 'code', label: 'Mã dự án' },
      { name: 'start_date', label: 'Ngày bắt đầu', type: 'date', required: true },
      { name: 'owner_id', label: 'Quản lý dự án', type: 'user' }, { name: 'department_id', label: 'Phòng chủ trì', type: 'department' },
      { name: 'copy_members', label: 'Thành viên', type: 'checkbox', checkLabel: 'Chép thành viên và giữ người chủ trì, phối hợp, theo dõi (bỏ chọn: mọi việc giao cho tôi để phân công lại)' },
    ],
    onSubmit: (v) => api.post(templateId ? `/tasks/templates/${templateId}/instantiate` : `/tasks/projects/${project.id}/clone`, { ...v, copy_members: v.copy_members ? 1 : 0 }),
  });
  if (r && r.id) { toast(`Đã tạo dự án với ${r.tasks} công việc`, 'success'); ctx.navigate(`/tasks/projects/${r.id}`); }
}
async function projectsPage(el, ctx) {
  useCss();
  ctx.setTitle('Dự án / Nhóm công việc');
  const status = ['active', 'closed', 'templates'].includes(ctx.query.status) ? ctx.query.status : 'active';
  const canCreate = store.can('tasks.project.create');
  const rows = status === 'templates' ? await api.get('/tasks/templates') : await api.get('/tasks/projects', { status });
  const body = status === 'templates'
    ? (rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Mẫu dự án</th><th class="num">Số công việc</th><th class="num">Thời gian (ngày)</th><th>Người tạo</th><th></th></tr></thead>
      <tbody>${rows.map((t) => html`<tr><td><div class="bold">${t.name}</div>${t.description ? html`<div class="small muted">${t.description}</div>` : ''}</td><td class="num">${t.task_count}</td><td class="num">${t.duration_days || ''}</td>
        <td class="small">${t.created_by_name || ''}, ${fmtDate(t.created_at)}</td>
        <td class="nowrap"><button class="btn xs" data-tpl-view="${t.id}">${icon('eye', 'sm')} Xem</button>
          ${canCreate ? html` <button class="btn xs primary" data-tpl-use="${t.id}">${icon('plus', 'sm')} Tạo dự án</button>` : ''}
          ${t.can_manage ? html` <button class="btn xs" data-tpl-edit="${t.id}" aria-label="Sửa mẫu">${icon('edit', 'sm')}</button> <button class="btn xs ghost" data-tpl-del="${t.id}" aria-label="Xóa mẫu">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>`
      : html`<div class="card">${empty('Chưa có mẫu dự án. Mở một dự án, chọn "Lưu thành mẫu dự án" để dùng lại cho dự án sau.', 'copy')}</div>`)
    : (rows.length ? html`<div class="grid c3">${rows.map((p) => html`<a class="card card-body" href="#/tasks/projects/${p.id}" style="color:inherit;text-decoration:none">
      <div class="row mb"><span class="avatar" style="background:${/^#[0-9a-f]{3,8}$/i.test(p.color || '') ? p.color : 'var(--brand)'};border-radius:8px">${icon('folder', 'sm')}</span><div class="grow" style="min-width:0"><div class="bold ellipsis">${p.name}</div><div class="small muted">${p.department_name || ''}</div></div></div>
      <div class="row mb">${progressBar(p.task_count ? Math.round((p.done_count / p.task_count) * 100) : 0, 'green')}<span class="small nowrap">${p.done_count}/${p.task_count}</span></div>
      <div class="row small muted">${icon('users', 'sm')} ${p.member_count} thành viên${p.overdue_count ? html`, <span class="text-danger">${p.overdue_count} quá hạn</span>` : ''}<span class="ml-auto">${p.owner_name || ''}</span></div></a>`)}</div>`
      : html`<div class="card">${empty('Chưa có dự án', 'folder')}</div>`);
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/tasks">Công việc</a>`, title: 'Dự án / Nhóm công việc', sub: 'Tổ chức công việc theo dự án, chuyên đề, kế hoạch',
    actions: canCreate ? html`<a class="btn" href="#/tasks/projects?status=templates">${icon('copy', 'sm')} Tạo từ mẫu</a><button class="btn primary" data-act="new">${icon('plus', 'sm')} Tạo dự án</button>` : '',
  })}${tabs([{ key: 'active', label: 'Đang thực hiện', href: '#/tasks/projects' }, { key: 'closed', label: 'Đã đóng', href: '#/tasks/projects?status=closed' }, { key: 'templates', label: 'Mẫu dự án', href: '#/tasks/projects?status=templates' }], status)}
    ${body}`);
  on(el, 'click', '[data-act=new]', async () => {
    const r = await formModal({ title: 'Tạo dự án / nhóm công việc', size: 'lg', fields: await projectFields(), values: { visibility: 'members', owner_id: store.me.id, department_id: store.me.department_id },
      onSubmit: (v) => api.post('/tasks/projects', { ...v, sections: (v.sections_text || '').split('\n').map((s) => s.trim()).filter(Boolean) }) });
    if (r) ctx.navigate(`/tasks/projects/${r.id}`);
  });
  on(el, 'click', '[data-tpl-use]', (e, b) => newProjectFrom({ templateId: b.dataset.tplUse }, ctx));
  on(el, 'click', '[data-tpl-view]', async (e, b) => {
    try {
      const t = await api.get(`/tasks/templates/${b.dataset.tplView}`);
      modal({
        title: `Mẫu dự án: ${t.name}`, size: 'lg',
        body: html`${t.description ? html`<p>${t.description}</p>` : ''}<div class="detail-grid mb"><div class="k">Nhóm việc</div><div>${t.sections.join(', ') || '—'}</div>
          <div class="k">Trường tùy chỉnh</div><div>${t.fields.map((f) => `${f.name} (${FIELD_TYPES[f.type] || f.type})`).join(', ') || '—'}</div>
          <div class="k">Mốc</div><div>${t.milestones.map((m) => `${m.name} (ngày thứ ${m.offset + 1})`).join(', ') || '—'}</div><div class="k">Phụ thuộc</div><div>${t.deps}</div></div>
          <div class="table-wrap"><table class="table"><thead><tr><th>Công việc</th><th class="num">Bắt đầu (ngày thứ)</th><th class="num">Hạn (ngày thứ)</th></tr></thead><tbody>
          ${t.tasks.map((x) => html`<tr><td>${x.sub ? html`<span class="muted">Việc con:</span> ` : ''}${x.title}</td><td class="num">${x.start_offset === null ? '' : x.start_offset + 1}</td><td class="num">${x.due_offset === null ? '' : x.due_offset + 1}</td></tr>`)}</tbody></table></div>`,
        footer: html`<button class="btn" data-close>Đóng</button>`,
      });
    } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-tpl-edit]', async (e, b) => {
    const t = rows.find((x) => String(x.id) === b.dataset.tplEdit);
    const r = await formModal({ title: 'Sửa mẫu dự án', size: 'sm', values: t, fields: [{ name: 'name', label: 'Tên mẫu', required: true, full: true }, { name: 'description', label: 'Mô tả', type: 'textarea', rows: 3 }], onSubmit: (v) => api.put(`/tasks/templates/${t.id}`, v) });
    if (r) ctx.setQuery({}, { replace: true });
  });
  on(el, 'click', '[data-tpl-del]', async (e, b) => {
    const t = rows.find((x) => String(x.id) === b.dataset.tplDel);
    if (!(await confirmDialog(`Xóa mẫu dự án "${t.name}"? Các dự án đã tạo từ mẫu không bị ảnh hưởng.`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/tasks/templates/${t.id}`); toast('Đã xóa mẫu', 'success'); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); }
  });
}

const PTABS = [['tasks', 'Công việc', 'check-square'], ['overview', 'Tổng quan', 'pie-chart'], ['discuss', 'Thảo luận', 'message'], ['docs', 'Tài liệu', 'folder'],
  ['activity', 'Hoạt động', 'activity'], ['progress', 'Báo cáo tiến độ', 'bar-chart'], ['settings', 'Cấu hình', 'settings']];
const loadingBox = () => html`<div class="loading"><span class="spinner"></span> Đang tải…</div>`;
async function projectPage(el, ctx) {
  useCss();
  const pid = ctx.params.id;
  const q = ctx.query;
  const p = await api.get(`/tasks/projects/${pid}`);
  ctx.setTitle(p.name);
  const tab = PTABS.some(([k]) => k === q.tab) && (q.tab !== 'settings' || p.can_manage) ? q.tab : 'tasks';
  const ms = (p.milestones || []).map((m) => ({ ...m, project_name: p.name, can_manage: p.can_manage }));
  const base = `/tasks/projects/${p.id}`;
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/tasks">Công việc</a> › <a href="#/tasks/projects">Dự án</a>`, title: p.name,
    sub: html`${[p.code, p.department_name].filter(Boolean).map((x) => `${x}, `)}${p.status === 'closed' ? html`${badge('Đã đóng', 'gray')}, ` : ''}${p.members.length} thành viên ${avatars(p.members.map((m) => m.user_id), 8)}`,
    actions: html`${p.status === 'active' ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Thêm công việc</button>` : ''}
      <button class="btn ghost" data-act="pmore" aria-label="Thêm thao tác">${icon('more')}</button>`,
  })}${tabs(PTABS.filter(([k]) => k !== 'settings' || p.can_manage).map(([key, label, ic]) => ({ key, label, icon: ic, href: `#${base}?tab=${key}` })), tab)}
    <div data-ptab>${loadingBox()}</div>`);
  const host = $('[data-ptab]', el);
  on(el, 'click', '[data-act=new]', async () => { const r = await openTaskForm({ values: { project_id: p.id } }); if (r) ctx.setQuery({}, { replace: true }); });
  const addMs = async (e) => { if (e) { e.preventDefault(); e.stopPropagation(); } if (await milestoneForm(p.id)) ctx.setQuery({}, { replace: true }); };
  on(el, 'click', '[data-act=pmore]', (e, b) => dropdownMenu(b, [
    p.status === 'active' && store.can('tasks.create') ? { label: 'Nhập công việc từ Excel', icon: 'upload', href: `#/tasks/import?project_id=${p.id}` } : null,
    { label: 'Xuất danh sách ra Excel', icon: 'download', onClick: () => saveFile(`/api/tasks?project_id=${p.id}&status=&format=xlsx`) },
    { label: 'Xuất Gantt ra Excel', icon: 'download', onClick: () => saveFile(`/api/tasks/export/gantt?project_id=${p.id}&status=`) },
    store.can('tasks.project.create') ? { label: 'Nhân bản dự án', icon: 'copy', onClick: () => newProjectFrom({ project: p }, ctx) } : null,
    p.can_manage && store.can('tasks.project.create') ? { label: 'Lưu thành mẫu dự án', icon: 'archive', onClick: () => saveTemplate(p) } : null,
    p.can_manage ? { sep: true } : null,
    p.can_manage ? { label: 'Thêm mốc dự án', icon: 'flag', onClick: () => addMs() } : null,
    p.can_manage ? { label: 'Sửa thông tin, thành viên', icon: 'edit', onClick: async () => {
      const vals = { ...p, members: p.members.filter((m) => m.role !== 'manager').map((m) => m.user_id), managers: p.members.filter((m) => m.role === 'manager').map((m) => m.user_id) };
      if (await formModal({ title: 'Sửa dự án', size: 'lg', fields: await projectFields(p), values: vals, onSubmit: (v) => api.put(`/tasks/projects/${p.id}`, v) })) ctx.setQuery({}, { replace: true });
    } } : null,
    p.can_manage ? { label: 'Thêm nhóm việc', icon: 'plus', onClick: async () => { const name = await promptDialog({ title: 'Thêm nhóm việc', label: 'Tên nhóm việc / giai đoạn', required: true }); if (name) { try { await api.post(`/tasks/projects/${p.id}/sections`, { name }); ctx.setQuery({}, { replace: true }); } catch (err) { toastError(err); } } } } : null,
    ...(p.can_manage ? p.sections.map((s) => ({ label: `Đổi tên, xóa nhóm "${s.name}"`, icon: 'edit', onClick: async () => {
      const r = await formModal({ title: 'Nhóm việc', size: 'sm', fields: [{ name: 'name', label: 'Tên', required: true, full: true }], values: s, deleteText: 'Xóa nhóm', onDelete: () => api.del(`/tasks/sections/${s.id}`), onSubmit: (v) => api.put(`/tasks/sections/${s.id}`, v) });
      if (r) ctx.setQuery({}, { replace: true });
    } })) : []),
    p.can_manage ? { sep: true } : null,
    p.can_manage ? { label: p.status === 'active' ? 'Đóng dự án' : 'Mở lại dự án', icon: 'archive', onClick: async () => { await api.post(`/tasks/projects/${p.id}/status`, { status: p.status === 'active' ? 'closed' : 'active' }); ctx.setQuery({}, { replace: true }); } } : null,
    p.can_manage ? { label: 'Xóa dự án', icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog('Xóa dự án này?', { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/tasks/projects/${p.id}`); ctx.navigate('/tasks/projects'); } catch (err) { toastError(err); }
    } } : null,
  ]));
  try {
    if (tab === 'overview') await projOverview(host, p);
    else if (tab === 'discuss') await projDiscuss(host, p);
    else if (tab === 'docs') await projDocs(host, p, ctx);
    else if (tab === 'activity') await projActivity(host, p, ctx);
    else if (tab === 'progress') await projProgress(host, p, ctx);
    else if (tab === 'settings') await projSettings(host, p, ctx);
    else await projTasks(host, p, ctx, { ms, addMs });
  } catch (err) { host.innerHTML = String(html`<div class="card card-body"><b class="text-danger">Không tải được:</b> ${err.message}</div>`); }
}
async function saveTemplate(p) {
  const r = await formModal({
    title: 'Lưu thành mẫu dự án', size: 'sm', values: { name: `Mẫu ${p.name}`, include_people: false },
    intro: html`<div class="small muted">Mẫu lưu cấu trúc dự án (nhóm việc, mốc, công việc, việc con, các bước, trường tùy chỉnh, phụ thuộc) với ngày tính tương đối. Mẫu dùng chung cho người có quyền tạo dự án.</div>`,
    fields: [{ name: 'name', label: 'Tên mẫu', required: true, full: true }, { name: 'description', label: 'Mô tả', type: 'textarea', rows: 2 },
      { name: 'include_people', label: 'Nhân sự', type: 'checkbox', checkLabel: 'Lưu kèm thành viên, người chủ trì, phối hợp, theo dõi' }],
    onSubmit: (v) => api.post(`/tasks/projects/${p.id}/save-template`, { ...v, include_people: v.include_people ? 1 : 0 }),
  });
  if (r) toast('Đã lưu mẫu dự án (xem tại Dự án, thẻ Mẫu dự án)', 'success');
}

// ---- Thẻ Công việc của dự án
async function projTasks(host, p, ctx, { ms, addMs }) {
  const q = ctx.query;
  const view = ['kanban', 'list', 'gantt', 'calendar'].includes(q.view) ? q.view : 'kanban';
  const fields = (p.fields || []);
  const cfFilters = {};
  for (const [k, v] of Object.entries(q)) if (/^cf_\d+$/.test(k) && v !== '') cfFilters[k] = v;
  const [rows, labels] = await Promise.all([
    api.get('/tasks', { project_id: p.id, status: q.status || '', with_fields: '1', q: q.q, label_id: q.label_id, flag: q.flag, assignee_id: q.assignee_id, ...cfFilters }),
    labelsList(),
  ]);
  const top = rows.filter((t) => !t.parent_id);
  const month = monthOf(q);
  const gzoom = GZOOM[q.gzoom] ? q.gzoom : (localStorage.getItem('tasks.gzoom') || 'month');
  const ggroup = q.ggroup === 'assignee' ? 'assignee' : 'project';
  const cfCols = fields.filter((f) => f.type !== 'heading').map((f) => ({ key: `cf_${f.id}`, label: f.name, def: f.show_in_list }));
  const allCols = [...Object.entries(LIST_COLS).map(([key, c]) => ({ key, label: c.label })), ...cfCols];
  const defCols = ['title', 'section', 'assignee', 'due', 'progress', 'status', ...cfCols.filter((c) => c.def).map((c) => c.key)];
  const cols = colsFrom(q, `tasks.pcols.${p.id}`, allCols.map((c) => c.key), defCols);
  const group = GROUPS[q.group] !== undefined ? (q.group || '') : '';
  let body;
  if (view === 'kanban') body = kanban(top, p.sections);
  else if (view === 'gantt') {
    const deps = await depsFor(top, p.id);
    body = html`${ganttToolbar(gzoom, ggroup)}${ganttView(top, { milestones: ms, groupBy: ggroup, zoom: gzoom, deps })}`;
  } else if (view === 'calendar') {
    const rg = calendarRange(month);
    const inMonth = top.filter((t) => t.due_date && t.due_date.slice(0, 10) >= rg.from && t.due_date.slice(0, 10) <= rg.to);
    body = html`${calendarToolbar(month)}${calendarView(inMonth, month, () => `#/tasks/projects/${p.id}?view=list`)}`;
  } else {
    body = html`<div class="row wrap mb tk-listbar"><label class="row small" style="gap:6px">Nhóm theo <select data-group style="width:auto;min-height:30px;padding:2px 8px">
        ${Object.entries(GROUPS).filter(([k]) => k !== 'project').map(([k, l]) => html`<option value="${k}" ${group === k ? raw('selected') : ''}>${l}</option>`)}</select></label>
      <button class="btn sm" data-act="cols">${icon('columns', 'sm')} Cột hiển thị</button></div>
      ${bulkBar()}${taskTable(top, { cols, group, select: true, fields })}`;
  }
  const nextMs = ms.find((m) => m.status === 'pending' && m.date >= todayStr());
  const lateMs = ms.filter(msOverdue).length;
  const choiceFields = fields.filter((f) => CHOICE_TYPES.includes(f.type));
  host.innerHTML = String(html`
  ${p.description ? html`<div class="card card-body mb small pre">${p.description}</div>` : ''}
  ${ms.length || p.can_manage ? html`<details class="card mb" data-ms-card><summary class="card-head" style="cursor:pointer">${icon('flag', 'sm')}<h3>Mốc dự án (${ms.length})</h3>
      <span class="small muted">${nextMs ? `Mốc kế tiếp: ${nextMs.name}, ${fmtDate(nextMs.date)}` : ms.length ? 'Không còn mốc sắp tới' : 'Chưa có mốc'}</span>
      ${lateMs ? badge(`${lateMs} mốc quá ngày`, 'red') : ''}
      ${p.can_manage ? html`<span class="actions"><button class="btn sm" data-act="ms-new">${icon('plus', 'sm')} Thêm mốc</button></span>` : ''}</summary>
    <div class="card-body tight">${ms.length ? html`<div class="list">${ms.map((m) => html`<div class="list-item">
        <span aria-hidden="true" style="display:inline-block;width:11px;height:11px;margin:0 4px;background:${msColor(m)};transform:rotate(45deg);flex:none"></span>
        <div class="grow"><div class="title">${m.name}</div><div class="small muted">${fmtDate(m.date)}${m.description ? `, ${m.description}` : ''}</div></div>
        ${statusBadge(MS_STATUS, m.status)}${msOverdue(m) ? badge('Quá ngày', 'red') : ''}
        ${p.can_manage ? html`<button class="btn xs ghost" data-ms="${m.id}" title="Sửa, xóa mốc" aria-label="Sửa mốc ${m.name}">${icon('edit', 'sm')}</button>` : ''}</div>`)}</div>`
      : html`<div class="small muted" style="padding:12px 18px">Thêm các mốc quan trọng (phê duyệt chủ trương, khởi công, nghiệm thu, quyết toán) để theo dõi trên biểu đồ Gantt.</div>`}</div></details>` : ''}
  <div class="filters">
    <input type="search" placeholder="Tìm trong dự án…" value="${q.q || ''}" data-f="q" aria-label="Tìm trong dự án">
    <select data-f="status" aria-label="Trạng thái"><option value="">Mọi trạng thái</option><option value="open" ${q.status === 'open' ? raw('selected') : ''}>Đang mở</option>${Object.entries(STATUS).map(([k, [l]]) => html`<option value="${k}" ${q.status === k ? raw('selected') : ''}>${l}</option>`)}</select>
    <select data-f="assignee_id" aria-label="Người chủ trì"><option value="">Mọi người chủ trì</option>${p.members.map((m) => html`<option value="${m.user_id}" ${String(m.user_id) === q.assignee_id ? raw('selected') : ''}>${(store.user(m.user_id) || {}).full_name || m.user_id}</option>`)}</select>
    ${labels.length ? html`<select data-f="label_id" aria-label="Nhãn"><option value="">Mọi nhãn</option>${labels.map((l) => html`<option value="${l.id}" ${String(l.id) === q.label_id ? raw('selected') : ''}>${l.name}</option>`)}</select>` : ''}
    <select data-f="flag" aria-label="Cờ"><option value="">Mọi cờ</option><option value="urgent" ${q.flag === 'urgent' ? raw('selected') : ''}>Khẩn cấp</option><option value="important" ${q.flag === 'important' ? raw('selected') : ''}>Quan trọng</option></select>
    ${choiceFields.map((f) => html`<select data-f="cf_${f.id}" aria-label="Lọc theo ${f.name}"><option value="">${f.name}: tất cả</option>
      ${(f.type === 'checkbox' ? [['1', 'Có'], ['0', 'Không']] : f.options.map((o) => [o, o])).map(([v, l]) => html`<option value="${v}" ${q[`cf_${f.id}`] === v ? raw('selected') : ''}>${l}</option>`)}</select>`)}
    <div class="ml-auto row"><span class="small muted">${top.length} công việc</span>${q.vid ? badge('Chế độ xem đã lưu', 'blue') : ''}
      <button class="btn sm" data-act="views">${icon('filter', 'sm')} Chế độ xem</button>${viewSwitch(view, ['kanban', 'list', 'gantt', 'calendar'])}</div></div>
  <div data-body>${body}</div>`);
  const apply = () => { const patch = {}; $$('[data-f]', host).forEach((i) => { patch[i.dataset.f] = i.value; }); ctx.setQuery(patch, { replace: true }); };
  $$('[data-f]', host).forEach((i) => i.addEventListener('change', apply));
  const gs = $('[data-group]', host); if (gs) gs.addEventListener('change', () => ctx.setQuery({ group: gs.value }, { replace: true }));
  on(host, 'click', '[data-view]', (e, t) => ctx.setQuery({ view: t.dataset.view }, { replace: true }));
  on(host, 'click', '[data-tid]', (e, t) => { if (e.target.closest('.sel, input, a, button')) return; ctx.navigate(`/tasks/${t.dataset.tid}`); });
  on(host, 'click', '[data-act=cols]', () => chooseColumns(ctx, allCols, cols, `tasks.pcols.${p.id}`));
  on(host, 'click', '[data-act=views]', (e, b) => savedViewsMenu(b, ctx, { scope: 'project', projectId: p.id, basePath: `/tasks/projects/${p.id}` }));
  bindKanban(host, () => ctx.setQuery({}, { replace: true }));
  bindBulk(host, () => ctx.setQuery({}, { replace: true }), p.id);
  bindViewExtras(host, ctx, { month, milestones: ms, exportUrl: `/api/tasks/export/gantt?project_id=${p.id}&status=${encodeURIComponent(q.status || '')}` });
  on(host, 'click', '[data-act=ms-new]', addMs);
}

// ---- Thẻ Tổng quan
async function projOverview(host, p) {
  const o = await api.get(`/tasks/projects/${p.id}/overview`);
  const stat = (val, lbl, tone = '', link = '') => (link ? html`<a class="card stat ${tone}" href="${link}"><div class="val">${val}</div><div class="lbl">${lbl}</div></a>`
    : html`<div class="card stat ${tone}"><div class="val">${val}</div><div class="lbl">${lbl}</div></div>`);
  const tlist = (rows, emptyText) => (rows.length ? html`<div class="list">${rows.map((t) => html`<a class="list-item" href="#/tasks/${t.id}">${avatar(t.assignee_id, 'sm')}<div class="grow"><div class="title">${t.title}</div>
    <div class="small muted">${t.code}, hạn ${fmtDateTime(t.due_date)}</div></div>${t.overdue ? badge('Quá hạn', 'red') : statusBadge(STATUS, t.status)}</a>`)}</div>` : html`<div class="small muted" style="padding:12px 18px">${emptyText}</div>`);
  host.innerHTML = String(html`<div class="grid c4 mb">
      ${stat(`${o.progress}%`, 'Tiến độ chung (bình quân việc chính)', 'tone-green')}
      ${stat(o.total, `Công việc chính${o.subtasks ? `, ${o.subtasks} việc con` : ''}`, '', `#/tasks/projects/${p.id}?tab=tasks&view=list`)}
      ${stat(o.overdue, 'Việc quá hạn', o.overdue ? 'tone-red' : '', `#/tasks/projects/${p.id}?tab=tasks&view=list&status=open`)}
      ${stat(o.due_week, 'Đến hạn trong 7 ngày', o.due_week ? 'tone-orange' : '')}</div>
    <div class="grid c2 mb">
      <div class="card"><div class="card-head">${icon('pie-chart', 'sm')}<h3>Theo trạng thái</h3></div><div class="card-body">
        ${Object.entries(STATUS).map(([k, [l]]) => html`<div class="bar-row"><span>${l}</span>${progressBar(o.total ? ((o.by_status[k] || 0) / o.total) * 100 : 0, k === 'done' ? 'green' : '')}<span class="num">${o.by_status[k] || 0}</span></div>`)}
        <div class="small muted mt">Chờ duyệt kết quả: ${o.review}; hoàn thành trễ hạn: ${o.done_late}; phụ thuộc: ${o.deps}; tài liệu: ${o.docs}; trao đổi: ${o.comments}.</div></div></div>
      <div class="card"><div class="card-head">${icon('flag', 'sm')}<h3>Mốc sắp tới</h3><span class="small muted">${o.milestones.done}/${o.milestones.total} mốc đã đạt${o.milestones.late ? `, ${o.milestones.late} quá ngày` : ''}</span></div>
        <div class="card-body tight">${o.milestones_upcoming.length ? html`<div class="list">${o.milestones_upcoming.map((m) => html`<div class="list-item"><span aria-hidden="true" style="display:inline-block;width:11px;height:11px;margin:0 4px;background:${msColor(m)};transform:rotate(45deg);flex:none"></span>
          <div class="grow"><div class="title">${m.name}</div><div class="small muted">${fmtDate(m.date)}</div></div>${m.overdue ? badge('Quá ngày', 'red') : badge(`Còn ${Math.max(0, daysLeft(m.date))} ngày`, 'blue')}</div>`)}</div>` : html`<div class="small muted" style="padding:12px 18px">Không còn mốc chưa đạt</div>`}</div></div></div>
    <div class="card mb"><div class="card-head">${icon('users', 'sm')}<h3>Theo thành viên</h3></div>
      ${o.members.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Thành viên</th><th class="num">Tổng</th><th class="num">Đang mở</th><th class="num">Chờ duyệt</th><th class="num">Quá hạn</th><th class="num">Hoàn thành</th><th>Tiến độ bình quân</th></tr></thead>
      <tbody>${o.members.map((m) => html`<tr class="clickable" data-member="${m.user_id}"><td>${userCell(m.user_id)}</td><td class="num">${m.total}</td><td class="num">${m.open}</td><td class="num">${m.review}</td>
        <td class="num ${m.overdue ? 'text-danger bold' : ''}">${m.overdue}</td><td class="num">${m.done}</td><td style="min-width:140px">${progressBar(m.progress, 'green')}<span class="small muted">${m.progress}%</span></td></tr>`)}</tbody></table></div>` : html`<div class="card-body">${empty('Chưa có công việc', 'users')}</div>`}</div>
    <div class="grid c2"><div class="card"><div class="card-head">${icon('alert', 'sm')}<h3>Việc quá hạn</h3></div><div class="card-body tight">${tlist(o.overdue_tasks, 'Không có việc quá hạn')}</div></div>
      <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Sắp đến hạn (7 ngày)</h3></div><div class="card-body tight">${tlist(o.due_soon, 'Không có việc sắp đến hạn')}</div></div></div>`);
  on(host, 'click', '[data-member]', (e, r) => { location.hash = `#/tasks/projects/${p.id}?tab=tasks&view=list&assignee_id=${r.dataset.member}`; });
}

// ---- Thẻ Thảo luận
async function projDiscuss(host, p) {
  host.innerHTML = String(html`<div class="card card-body" data-pc></div><p class="small muted mt">Trao đổi chung của dự án; mọi thành viên nhận thông báo. Gõ @tendangnhap để nhắc tên.</p>`);
  await mountComments($('[data-pc]', host), { entity: 'task_project', entityId: p.id });
}

// ---- Thẻ Tài liệu
async function projDocs(host, p, ctx) {
  const d = await api.get(`/tasks/projects/${p.id}/docs`);
  const folder = ctx.query.folder || '';
  const files = folder === 'tasks' ? d.task_files : d.files.filter((f) => (folder ? String(f.folder_id) === folder : true));
  const fname = (id) => (d.folders.find((x) => x.id === id) || {}).name || '';
  const PREV = /^(image\/|application\/pdf|text\/plain)/;
  host.innerHTML = String(html`<div class="grid tk-docs">
    <div class="card"><div class="card-head">${icon('folder', 'sm')}<h3>Thư mục</h3>${d.can_upload ? html`<div class="actions"><button class="btn xs" data-act="fnew" aria-label="Tạo thư mục">${icon('plus', 'sm')}</button></div>` : ''}</div>
      <div class="list">
        <a class="list-item ${folder === '' ? 'tk-active' : ''}" href="#/tasks/projects/${p.id}?tab=docs">${icon('folder', 'sm')}<span class="grow">Tất cả tài liệu dự án</span><span class="small muted">${d.files.length}</span></a>
        ${d.folders.map((f) => html`<div class="list-item ${folder === String(f.id) ? 'tk-active' : ''}"><a class="grow" href="#/tasks/projects/${p.id}?tab=docs&folder=${f.id}">${icon('folder', 'sm')} ${f.name}</a><span class="small muted">${f.file_count}</span>
          ${d.can_manage || f.created_by === store.me.id ? html`<button class="btn xs ghost" data-fren="${f.id}" aria-label="Đổi tên thư mục ${f.name}">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-fdel="${f.id}" aria-label="Xóa thư mục ${f.name}">${icon('trash', 'sm')}</button>` : ''}</div>`)}
        <a class="list-item ${folder === 'tasks' ? 'tk-active' : ''}" href="#/tasks/projects/${p.id}?tab=docs&folder=tasks">${icon('paperclip', 'sm')}<span class="grow">Tệp đính kèm của công việc</span><span class="small muted">${d.task_files.length}</span></a>
      </div></div>
    <div class="card"><div class="card-head">${icon('file', 'sm')}<h3>${folder === 'tasks' ? 'Tệp đính kèm của công việc' : folder ? fname(Number(folder)) : 'Tất cả tài liệu dự án'}</h3>
      ${d.can_upload && folder !== 'tasks' ? html`<div class="actions"><label class="btn sm primary">${icon('upload', 'sm')} Tải lên<input type="file" multiple hidden data-up></label></div>` : ''}</div>
      ${files.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Tên tệp</th>${folder === 'tasks' ? html`<th>Công việc</th>` : html`<th>Thư mục</th>`}<th class="num">Dung lượng</th><th>Người tải, thời gian</th><th></th></tr></thead>
        <tbody>${files.map((f) => html`<tr><td><a href="/api/files/${f.id}">${icon('paperclip', 'sm')} ${f.original_name}</a>${PREV.test(f.mime || '') ? html` <a class="btn xs ghost" href="/api/files/${f.id}?inline=1" target="_blank" rel="noopener" aria-label="Xem ${f.original_name}">${icon('eye', 'sm')}</a>` : ''}</td>
          ${folder === 'tasks' ? html`<td class="small"><a href="#/tasks/${f.task_id}">${f.task_code} ${f.task_title}</a></td>` : html`<td class="small">${fname(f.folder_id) || html`<span class="muted">Thư mục gốc</span>`}</td>`}
          <td class="num small">${fmtSize(f.size)}</td><td class="small">${f.uploaded_by_name || ''}, ${fmtDateTime(f.created_at)}</td>
          <td class="nowrap">${folder !== 'tasks' && f.can_delete ? html`<button class="btn xs" data-fmove="${f.id}">${icon('folder', 'sm')} Chuyển</button> <button class="btn xs ghost" data-fdelfile="${f.id}" aria-label="Xóa ${f.original_name}">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>`
      : html`<div class="card-body">${empty(folder === 'tasks' ? 'Các công việc chưa có tệp đính kèm' : 'Chưa có tài liệu trong mục này', 'file')}</div>`}</div></div>`);
  const reload = () => ctx.setQuery({}, { replace: true });
  const up = $('[data-up]', host);
  if (up) up.addEventListener('change', async () => {
    try {
      const res = await api.upload(up.files);
      await api.post(`/tasks/projects/${p.id}/docs`, { file_ids: res.map((x) => x.id), folder_id: folder && folder !== 'tasks' ? Number(folder) : null });
      toast(`Đã tải lên ${res.length} tệp`, 'success'); reload();
    } catch (err) { toastError(err); }
  });
  on(host, 'click', '[data-act=fnew]', async () => { const name = await promptDialog({ title: 'Tạo thư mục', label: 'Tên thư mục', required: true }); if (name) { try { await api.post(`/tasks/projects/${p.id}/folders`, { name }); reload(); } catch (err) { toastError(err); } } });
  on(host, 'click', '[data-fren]', async (e, b) => {
    const f = d.folders.find((x) => String(x.id) === b.dataset.fren);
    const name = await promptDialog({ title: 'Đổi tên thư mục', label: 'Tên mới', value: f.name, required: true });
    if (name) { try { await api.put(`/tasks/folders/${f.id}`, { name }); reload(); } catch (err) { toastError(err); } }
  });
  on(host, 'click', '[data-fdel]', async (e, b) => {
    const f = d.folders.find((x) => String(x.id) === b.dataset.fdel);
    if (!(await confirmDialog(`Xóa thư mục "${f.name}"? Chỉ xóa được thư mục rỗng.`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/tasks/folders/${f.id}`); toast('Đã xóa thư mục', 'success'); ctx.setQuery({ folder: '' }, { replace: true }); } catch (err) { toastError(err); }
  });
  on(host, 'click', '[data-fmove]', async (e, b) => {
    const f = d.files.find((x) => String(x.id) === b.dataset.fmove);
    const r = await formModal({ title: `Chuyển tệp ${f.original_name}`, size: 'sm', values: { folder_id: f.folder_id || '' },
      fields: [{ name: 'folder_id', label: 'Thư mục', type: 'select', numeric: true, full: true, placeholder: 'Thư mục gốc', options: d.folders.map((x) => ({ value: x.id, label: x.name })) }],
      onSubmit: (v) => api.put(`/tasks/projects/${p.id}/docs/${f.id}`, { folder_id: v.folder_id || null }) });
    if (r) reload();
  });
  on(host, 'click', '[data-fdelfile]', async (e, b) => {
    const f = d.files.find((x) => String(x.id) === b.dataset.fdelfile);
    if (!(await confirmDialog(`Xóa tài liệu "${f.original_name}"?`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/files/${f.id}`); toast('Đã xóa tài liệu', 'success'); reload(); } catch (err) { toastError(err); }
  });
}

// ---- Thẻ Hoạt động
async function projActivity(host, p, ctx) {
  const kind = ['task', 'project', 'comment'].includes(ctx.query.kind) ? ctx.query.kind : '';
  const uid = ctx.query.user_id || '';
  let items = []; let next = null;
  const load = async (before) => {
    const r = await api.get(`/tasks/projects/${p.id}/activity`, { kind, user_id: uid, before, limit: 50 });
    items = items.concat(r.items); next = r.more ? r.next_before : null;
  };
  await load();
  const KIND = { task: 'Công việc', project: 'Dự án', comment: 'Thảo luận' };
  const render = () => {
    host.innerHTML = String(html`<div class="filters"><select data-k aria-label="Loại hoạt động"><option value="">Mọi hoạt động</option>${Object.entries(KIND).map(([k, l]) => html`<option value="${k}" ${kind === k ? raw('selected') : ''}>${l}</option>`)}</select>
        <select data-u aria-label="Người thực hiện"><option value="">Mọi người</option>${p.members.map((m) => html`<option value="${m.user_id}" ${String(m.user_id) === uid ? raw('selected') : ''}>${(store.user(m.user_id) || {}).full_name || m.user_id}</option>`)}</select></div>
      <div class="card card-body">${items.length ? html`<div class="timeline">${items.map((h) => html`<div class="tl-item"><div>${badge(KIND[h.kind], h.kind === 'comment' ? 'cyan' : h.kind === 'project' ? 'violet' : 'blue')}
          <b>${h.user_name || 'Hệ thống'}</b> ${h.kind === 'comment' ? 'trao đổi: ' : ''}${h.text || ''}${h.task_id ? html` <a href="#/tasks/${h.task_id}">${h.task_code} ${h.task_title}</a>` : ''}</div><div class="tl-time">${fmtDateTime(h.created_at)}</div></div>`)}</div>
        ${next ? html`<div class="row mt"><button class="btn sm" data-more>Xem thêm</button></div>` : ''}` : empty('Chưa có hoạt động', 'activity')}</div>`);
  };
  render();
  on(host, 'change', '[data-k]', (e, s) => ctx.setQuery({ kind: s.value }, { replace: true }));
  on(host, 'change', '[data-u]', (e, s) => ctx.setQuery({ user_id: s.value }, { replace: true }));
  on(host, 'click', '[data-more]', async () => { try { await load(next); render(); } catch (err) { toastError(err); } });
}

// ---- Thẻ Báo cáo tiến độ
async function projProgress(host, p, ctx) {
  const asOf = /^\d{4}-\d{2}-\d{2}$/.test(ctx.query.as_of || '') ? ctx.query.as_of : todayStr();
  const r = await api.get(`/tasks/projects/${p.id}/progress`, { as_of: asOf });
  const s = r.summary;
  const spiTone = (v) => (v === null || v === undefined ? 'gray' : v >= 1 ? 'green' : v >= r.spi_warn ? 'orange' : 'red');
  const spiText = (v) => (v === null || v === undefined ? 'Chưa đến kỳ kế hoạch' : v >= 1 ? 'Đạt hoặc vượt kế hoạch' : v >= r.spi_warn ? 'Chậm nhẹ' : 'Chậm tiến độ');
  const n1 = (v) => (v === null || v === undefined ? '—' : fmtNum(v, 1));
  const spiCls = { red: 'tone-red', orange: 'tone-orange', green: 'tone-green', gray: '' }[spiTone(s.spi)];
  host.innerHTML = String(html`<div class="filters"><label>Tính đến ngày <input type="date" value="${asOf}" data-asof></label>
      <span class="small muted">Tỷ trọng: ${r.weight_mode === 'hours' ? 'theo thời lượng định mức (giờ)' : 'bằng nhau'}${r.weight_note ? `. ${r.weight_note}` : ''}.</span>
      <div class="ml-auto row"><button class="btn sm" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button><button class="btn sm" data-act="print">${icon('printer', 'sm')} In</button></div></div>
    <div class="grid c4 mb">
      <div class="card stat tone-green"><div class="val">${n1(s.actual_pct)}%</div><div class="lbl">Tiến độ thực tế</div></div>
      <div class="card stat"><div class="val">${n1(s.planned_pct)}%</div><div class="lbl">Kế hoạch đến ${fmtDate(asOf)}</div></div>
      <div class="card stat ${spiCls}"><div class="val">${s.spi === null ? '—' : fmtNum(s.spi, 2)}</div><div class="lbl">Chỉ số tiến độ SPI: ${spiText(s.spi)}</div></div>
      <div class="card stat ${s.deviation_days > 0 ? 'tone-red' : ''}"><div class="val">${s.deviation_days === null ? '—' : `${s.deviation_days > 0 ? '+' : ''}${s.deviation_days}`}</div><div class="lbl">Độ lệch (ngày, dương là chậm)</div></div></div>
    <div class="card card-body mb"><div class="detail-grid">
      <div class="k">Thực tế so với kế hoạch</div><div><div class="tk-compare"><span>Thực tế</span>${progressBar(s.actual_pct, 'green')}<b>${n1(s.actual_pct)}%</b></div><div class="tk-compare"><span>Kế hoạch</span>${progressBar(s.planned_pct || 0)}<b>${n1(s.planned_pct)}%</b></div></div>
      <div class="k">Bắt đầu kế hoạch</div><div>${fmtDate(s.planned_start) || '—'}</div>
      <div class="k">Kết thúc kế hoạch</div><div>${fmtDate(s.planned_end) || '—'}</div>
      <div class="k">Ngày dự kiến hoàn thành</div><div class="bold">${fmtDate(s.forecast_end) || '—'}</div>
      <div class="k">Số công việc</div><div>${s.count} việc chính, ${s.done} đã hoàn thành, ${s.overdue} quá hạn${s.undated ? `, ${s.undated} việc không có hạn (không tính SPI)` : ''}</div></div>
      <p class="small muted mt">Cách tính: % kế hoạch của mỗi việc theo số ngày làm việc đã qua từ ngày bắt đầu đến hạn; SPI bằng tổng (tỷ trọng nhân % thực tế) chia tổng (tỷ trọng nhân % kế hoạch); ngày dự kiến hoàn thành bằng ngày bắt đầu kế hoạch cộng thời gian kế hoạch chia SPI. Ngưỡng chậm tiến độ SPI dưới ${fmtNum(r.spi_warn, 2)} (cấu hình được).</p></div>
    <div class="card mb"><div class="card-head">${icon('users', 'sm')}<h3>Theo thành viên</h3></div>
      ${r.members.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Thành viên</th><th class="num">Số việc</th><th class="num">Tỷ trọng</th><th class="num">Hoàn thành</th><th class="num">Quá hạn</th><th class="num">% thực tế</th><th class="num">% kế hoạch</th><th class="num">SPI</th><th>Đánh giá</th><th class="num">Tổng ngày trễ</th></tr></thead>
      <tbody>${r.members.map((m) => html`<tr><td>${userCell(m.user_id)}</td><td class="num">${m.count}</td><td class="num">${n1(m.weight)}</td><td class="num">${m.done}</td><td class="num ${m.overdue ? 'text-danger bold' : ''}">${m.overdue}</td>
        <td class="num">${n1(m.actual_pct)}</td><td class="num">${n1(m.planned_pct)}</td><td class="num">${m.spi === null ? '—' : fmtNum(m.spi, 2)}</td><td>${badge(spiText(m.spi), spiTone(m.spi))}</td><td class="num">${m.late_days_total}</td></tr>`)}</tbody></table></div>` : html`<div class="card-body">${empty('Chưa có công việc', 'users')}</div>`}</div>
    <div class="card"><div class="card-head">${icon('list', 'sm')}<h3>Chi tiết công việc</h3></div>
      ${r.tasks.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Công việc</th><th>Người chủ trì</th><th>Bắt đầu</th><th>Hạn</th><th class="num">Tỷ trọng</th><th class="num">% thực tế</th><th class="num">% kế hoạch</th><th class="num">Ngày trễ</th><th>Trạng thái</th></tr></thead>
      <tbody>${r.tasks.map((t) => html`<tr class="clickable" data-tid="${t.id}"><td><div class="bold">${t.title}</div><div class="small muted">${t.code}${t.section_name ? `, ${t.section_name}` : ''}</div></td><td class="small">${t.assignee_name || ''}</td>
        <td class="small nowrap">${fmtDate(t.start_date)}</td><td class="small nowrap">${fmtDate(t.due_date) || html`<span class="muted">Không hạn</span>`}</td>
        <td class="num">${fmtNum(t.weight, 2)}${t.weight_estimated ? html`<span class="muted" title="Chưa nhập định mức, lấy bình quân">*</span>` : ''}</td>
        <td class="num">${t.actual}</td><td class="num">${t.planned === null ? '—' : n1(t.planned)}</td><td class="num ${t.late_days > 0 ? 'text-danger bold' : ''}">${t.late_days ?? '—'}</td><td>${statusBadge(STATUS, t.status)}</td></tr>`)}</tbody></table></div>` : html`<div class="card-body">${empty('Chưa có công việc', 'list')}</div>`}</div>`);
  $('[data-asof]', host).addEventListener('change', (e) => ctx.setQuery({ as_of: e.target.value }, { replace: true }));
  on(host, 'click', '[data-act=xlsx]', () => saveFile(`/api/tasks/projects/${p.id}/progress?as_of=${asOf}&format=xlsx`));
  on(host, 'click', '[data-act=print]', () => window.print());
  on(host, 'click', '[data-tid]', (e, t) => ctx.navigate(`/tasks/${t.dataset.tid}`));
}

// ---- Thẻ Cấu hình (quản lý dự án)
async function projSettings(host, p, ctx) {
  const fields = await api.get(`/tasks/projects/${p.id}/fields`);
  projFieldCache.set(p.id, fields);
  const condText = (f) => {
    if (!f.cond_field_id) return '';
    const pf = fields.find((x) => x.id === f.cond_field_id);
    if (!pf) return '';
    const vals = f.cond_values.map((v) => (pf.type === 'checkbox' ? (v === '1' ? 'Có' : 'Không') : v));
    return `Hiện khi "${pf.name}" là ${vals.join(' hoặc ')}`;
  };
  host.innerHTML = String(html`<div class="grid c2 tk-settings">
    <div class="card"><div class="card-head">${icon('shield', 'sm')}<h3>Kiểm soát của dự án</h3></div><div class="card-body" data-sform></div>
      <div class="card-body"><button class="btn primary" data-act="ssave">${icon('check', 'sm')} Lưu tùy chọn</button></div></div>
    <div class="card"><div class="card-head">${icon('copy', 'sm')}<h3>Mẫu và nhân bản</h3></div><div class="card-body">
      <p class="small muted">Lưu cấu trúc dự án thành mẫu để dùng lại, hoặc nhân bản ngay thành dự án mới với ngày tính lại theo ngày bắt đầu mới.</p>
      <div class="row wrap">${store.can('tasks.project.create') ? html`<button class="btn" data-act="tpl">${icon('archive', 'sm')} Lưu thành mẫu</button><button class="btn" data-act="clone">${icon('copy', 'sm')} Nhân bản dự án</button>` : html`<span class="small muted">Cần quyền tạo dự án.</span>`}</div></div></div></div>
    <div class="card mt"><div class="card-head">${icon('list', 'sm')}<h3>Trường tùy chỉnh (${fields.length})</h3><div class="actions"><button class="btn sm primary" data-act="fnew">${icon('plus', 'sm')} Thêm trường</button></div></div>
      ${fields.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Thứ tự</th><th>Tên trường</th><th>Kiểu</th><th>Bắt buộc</th><th>Cột danh sách</th><th>Điều kiện hiển thị</th><th></th></tr></thead>
      <tbody>${fields.map((f, i) => html`<tr><td class="nowrap"><button class="btn xs ghost" data-up-f="${i}" ${i === 0 ? raw('disabled') : ''} aria-label="Chuyển lên">${icon('chevron-up', 'sm')}</button><button class="btn xs ghost" data-down-f="${i}" ${i === fields.length - 1 ? raw('disabled') : ''} aria-label="Chuyển xuống">${icon('chevron-down', 'sm')}</button></td>
        <td><div class="bold">${f.name}</div>${f.options.length ? html`<div class="small muted">${f.options.join(', ')}</div>` : ''}${f.help ? html`<div class="small muted">${f.help}</div>` : ''}</td>
        <td class="small">${FIELD_TYPES[f.type] || f.type}</td><td>${f.required ? badge('Bắt buộc', 'orange') : ''}</td><td>${f.show_in_list ? badge('Hiện', 'blue') : ''}</td><td class="small">${condText(f)}</td>
        <td class="nowrap"><button class="btn xs" data-fedit="${f.id}">${icon('edit', 'sm')} Sửa</button> <button class="btn xs ghost" data-fdel="${f.id}" aria-label="Xóa trường ${f.name}">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>`
    : html`<div class="card-body">${empty('Chưa có trường tùy chỉnh. Thêm trường để ghi nhận thông tin riêng của dự án (số tờ trình, giá trị, loại hồ sơ…).', 'list')}</div>`}</div>`);
  const sform = renderFields($('[data-sform]', host), [
    { name: 'dep_mode', label: 'Khi bắt đầu, hoàn thành sai thứ tự phụ thuộc', type: 'select', required: true, full: true, options: [{ value: 'warn', label: 'Chỉ cảnh báo (ghi lịch sử)' }, { value: 'block', label: 'Chặn, không cho thực hiện' }] },
    { name: 'dep_auto_shift', label: 'Tự dời ngày', type: 'checkbox', checkLabel: 'Tự dời ngày việc sau khi việc trước đổi ngày (giữ thời lượng)' },
    { name: 'lock_result', label: 'Khóa kết quả', type: 'checkbox', checkLabel: 'Khóa sửa kết quả sau khi hoàn thành (chỉ quản lý dự án được sửa, mở lại)' },
    { name: 'require_due', label: 'Bắt buộc hạn', type: 'checkbox', checkLabel: 'Bắt buộc nhập hạn hoàn thành khi giao việc trong dự án' },
    { name: 'require_description', label: 'Bắt buộc mô tả', type: 'checkbox', checkLabel: 'Bắt buộc nhập mô tả, yêu cầu khi giao việc trong dự án' },
    { name: 'weight_mode', label: 'Tỷ trọng tính tiến độ', type: 'select', required: true, full: true, options: [{ value: 'equal', label: 'Bằng nhau giữa các việc' }, { value: 'hours', label: 'Theo thời lượng định mức (giờ)' }] },
  ], { dep_mode: p.dep_mode || 'warn', dep_auto_shift: !!p.dep_auto_shift, lock_result: !!p.lock_result, require_due: !!p.require_due, require_description: !!p.require_description, weight_mode: p.weight_mode || 'equal' });
  const reload = () => { projFieldCache.delete(p.id); ctx.setQuery({}, { replace: true }); };
  on(host, 'click', '[data-act=ssave]', async () => {
    const v = sform.validate(); if (!v) return;
    try {
      await api.put(`/tasks/projects/${p.id}/settings`, { ...v, dep_auto_shift: v.dep_auto_shift ? 1 : 0, lock_result: v.lock_result ? 1 : 0, require_due: v.require_due ? 1 : 0, require_description: v.require_description ? 1 : 0 });
      toast('Đã lưu tùy chọn dự án', 'success');
    } catch (err) { toastError(err); }
  });
  on(host, 'click', '[data-act=tpl]', () => saveTemplate(p));
  on(host, 'click', '[data-act=clone]', () => newProjectFrom({ project: p }, ctx));
  const fieldForm = (f) => {
    const condOpts = fields.filter((x) => CHOICE_TYPES.includes(x.type) && (!f || x.id !== f.id));
    const valuesOf = (cid) => { const pf = fields.find((x) => x.id === Number(cid)); return !pf ? [] : pf.type === 'checkbox' ? [{ value: '1', label: 'Có' }, { value: '0', label: 'Không' }] : pf.options.map((o) => ({ value: o, label: o })); };
    return formModal({
      title: f ? `Sửa trường "${f.name}"` : 'Thêm trường tùy chỉnh', size: 'lg',
      values: f ? { ...f, options_text: f.options.join('\n'), cond_values: f.cond_values } : { type: 'text', required: false, show_in_list: false },
      fields: [
        { name: 'name', label: 'Tên trường', required: true, full: true },
        { name: 'type', label: 'Kiểu', type: 'select', required: true, options: Object.entries(FIELD_TYPES).map(([value, label]) => ({ value, label })) },
        { name: 'help', label: 'Ghi chú hướng dẫn' },
        { name: 'options_text', label: 'Các lựa chọn (mỗi dòng một lựa chọn)', type: 'textarea', rows: 4 },
        { name: 'required', label: 'Bắt buộc', type: 'checkbox', checkLabel: 'Bắt buộc nhập (khi trường đang hiển thị)' },
        { name: 'show_in_list', label: 'Danh sách', type: 'checkbox', checkLabel: 'Hiện thành cột trong danh sách công việc của dự án' },
        { type: 'section', label: 'Hiển thị có điều kiện', name: 's1' },
        { name: 'cond_field_id', label: 'Chỉ hiện khi trường', type: 'select', numeric: true, placeholder: '— Luôn hiển thị —', options: condOpts.map((x) => ({ value: x.id, label: x.name })) },
        { name: 'cond_values', label: 'có giá trị', type: 'checks', options: [] },
      ],
      onChange: (v, form) => {
        form.show('options_text', ['select', 'multiselect'].includes(v.type));
        form.show('required', !['heading', 'checkbox'].includes(v.type)); form.show('show_in_list', v.type !== 'heading');
        form.show('cond_values', !!v.cond_field_id);
        const box = $('[data-field=cond_values] .checks', form.container);
        if (box && box.dataset.cid !== String(v.cond_field_id || '')) {
          box.dataset.cid = String(v.cond_field_id || '');
          const cur = new Set((f && String(f.cond_field_id) === String(v.cond_field_id) ? f.cond_values : []).map(String));
          box.innerHTML = String(html`${valuesOf(v.cond_field_id).map((o) => html`<label class="check"><input type="checkbox" name="cond_values" value="${o.value}" ${cur.has(String(o.value)) ? raw('checked') : ''}> ${o.label}</label>`)}`);
        }
      },
      onSubmit: (v) => {
        const body = { name: v.name, type: v.type, help: v.help || '', required: v.required ? 1 : 0, show_in_list: v.show_in_list ? 1 : 0,
          options: (v.options_text || '').split('\n').map((s) => s.trim()).filter(Boolean), cond_field_id: v.cond_field_id || null, cond_values: v.cond_values || [] };
        return f ? api.put(`/tasks/fields/${f.id}`, body) : api.post(`/tasks/projects/${p.id}/fields`, body);
      },
    });
  };
  on(host, 'click', '[data-act=fnew]', async () => { if (await fieldForm()) { toast('Đã thêm trường', 'success'); reload(); } });
  on(host, 'click', '[data-fedit]', async (e, b) => { if (await fieldForm(fields.find((x) => String(x.id) === b.dataset.fedit))) { toast('Đã lưu trường', 'success'); reload(); } });
  on(host, 'click', '[data-fdel]', async (e, b) => {
    const f = fields.find((x) => String(x.id) === b.dataset.fdel);
    if (!(await confirmDialog(`Xóa trường "${f.name}"? Giá trị đã nhập sẽ không còn hiển thị.`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/tasks/fields/${f.id}`); toast('Đã xóa trường', 'success'); reload(); } catch (err) { toastError(err); }
  });
  const move = async (i, d) => {
    const ids = fields.map((f) => f.id); const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try { await api.post(`/tasks/projects/${p.id}/fields/order`, { ids }); reload(); } catch (err) { toastError(err); }
  };
  on(host, 'click', '[data-up-f]', (e, b) => move(Number(b.dataset.upF), -1));
  on(host, 'click', '[data-down-f]', (e, b) => move(Number(b.dataset.downF), 1));
}

// ------------------------------------------------------------------ Nhập công việc từ Excel
async function importPage(el, ctx) {
  useCss();
  ctx.setTitle('Nhập công việc từ Excel');
  if (!store.can('tasks.create')) { el.innerHTML = String(html`<div class="card">${empty('Bạn không có quyền giao việc', 'lock')}</div>`); return; }
  const projects = await api.get('/tasks/projects', { status: 'active' }).catch(() => []);
  const pid = ctx.query.project_id || '';
  let payload = null; let preview = null;
  el.innerHTML = String(html`${pageHead({ crumbs: html`<a href="#/tasks">Công việc</a>`, title: 'Nhập công việc từ Excel', sub: 'Tải tệp .xlsx theo mẫu hoặc dán bảng từ Excel, kiểm tra từng dòng trước khi nhập' })}
    <div class="card card-body mb"><div class="form-grid">
      <div class="field"><label class="lbl" for="imp-proj">Nhập vào dự án</label><select id="imp-proj" data-proj><option value="">— Không thuộc dự án —</option>${projects.map((x) => html`<option value="${x.id}" ${String(x.id) === pid ? raw('selected') : ''}>${x.name}</option>`)}</select>
        <div class="help">Chọn dự án để dùng nhóm việc và trường tùy chỉnh của dự án; tệp mẫu sẽ có thêm các cột tương ứng.</div></div>
      <div class="field"><label class="lbl">Tệp mẫu</label><div><button class="btn" data-act="tpl">${icon('download', 'sm')} Tải tệp mẫu .xlsx</button></div><div class="help">Tệp mẫu có trang Hướng dẫn và danh sách tên đăng nhập.</div></div>
      <div class="field full"><label class="lbl" for="imp-file">Cách 1: chọn tệp Excel (.xlsx, tối đa 3 MB)</label><input id="imp-file" type="file" accept=".xlsx" data-file></div>
      <div class="field full"><label class="lbl" for="imp-text">Cách 2: dán bảng từ Excel (gồm cả dòng tiêu đề)</label><textarea id="imp-text" rows="6" data-text placeholder="Chọn các ô trong Excel (kể cả dòng tiêu đề), bấm Ctrl+C rồi dán vào đây"></textarea></div>
    </div><div class="row mt"><button class="btn primary" data-act="check">${icon('search', 'sm')} Kiểm tra dữ liệu</button><span class="small muted">Việc con: ghi tên việc cha (một dòng khác trong tệp) hoặc mã công việc đã có vào cột "Việc cha".</span></div></div>
    <div data-preview></div>`);
  const projOf = () => $('[data-proj]', el).value;
  $('[data-proj]', el).addEventListener('change', () => { ctx.setQuery({ project_id: projOf() }, { replace: true }); });
  on(el, 'click', '[data-act=tpl]', () => saveFile(`/api/tasks/import/template${qs({ project_id: projOf() })}`));
  const readFile = (file) => new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.addEventListener('load', () => { const s = String(fr.result); resolve(s.slice(s.indexOf(',') + 1)); });
    fr.addEventListener('error', () => reject(new Error('Không đọc được tệp')));
    fr.readAsDataURL(file);
  });
  const renderPreview = () => {
    const box = $('[data-preview]', el);
    if (!preview) { box.innerHTML = ''; return; }
    const pr = preview;
    box.innerHTML = String(html`<div class="card"><div class="card-head">${icon('list', 'sm')}<h3>Kết quả kiểm tra</h3>
        <span class="row small">${badge(`${pr.total} dòng`, 'gray')}${badge(`${pr.valid} hợp lệ`, 'green')}${pr.invalid ? badge(`${pr.invalid} có lỗi`, 'red') : ''}</span>
        <div class="actions">${pr.valid ? html`<button class="btn primary" data-act="import">${icon('upload', 'sm')} Nhập ${pr.valid} dòng hợp lệ</button>` : ''}</div></div>
      <div class="card-body small">Cột nhận diện: ${pr.columns.filter((c) => c.key).map((c) => c.label || c.header).join(', ')}${pr.columns.some((c) => !c.key && c.header) ? html`. <span class="text-warning">Bỏ qua cột: ${pr.columns.filter((c) => !c.key && c.header).map((c) => c.header).join(', ')}</span>` : ''}</div>
      <div class="table-wrap"><table class="table"><thead><tr><th class="num">Dòng</th><th>Công việc</th><th>Việc cha</th><th>Người chủ trì</th><th>Hạn</th><th>Ưu tiên</th><th>Kết quả kiểm tra</th></tr></thead>
      <tbody>${pr.rows.map((x) => html`<tr class="${x.errors.length ? 'tk-row-err' : ''}"><td class="num">${x.line}</td><td>${x.title || html`<span class="muted">(trống)</span>`}${x.checklist ? html`<div class="small muted">${x.checklist} bước</div>` : ''}</td>
        <td class="small">${x.parent}${x.parent_line ? html`<div class="muted">dòng ${x.parent_line}</div>` : ''}</td><td class="small">${x.assignee_id ? userCell(x.assignee_id) : ''}</td>
        <td class="small nowrap">${x.due_date ? fmtDateTime(x.due_date) : ''}</td><td>${statusBadge(PRIORITY, x.priority)}</td>
        <td class="small">${x.errors.length ? html`${x.errors.map((e) => html`<div class="text-danger">${e}</div>`)}` : html`<span class="text-success">Hợp lệ</span>`}${x.warnings.map((w) => html`<div class="text-warning">${w}</div>`)}</td></tr>`)}</tbody></table></div></div>`);
  };
  on(el, 'click', '[data-act=check]', async () => {
    try {
      const file = $('[data-file]', el).files[0]; const text = $('[data-text]', el).value;
      if (!file && !text.trim()) { toast('Chọn tệp hoặc dán dữ liệu trước', 'warning'); return; }
      if (file && file.size > 3 * 1024 * 1024) { toast('Tệp quá lớn (tối đa 3 MB)', 'warning'); return; }
      payload = file ? { xlsx_base64: await readFile(file) } : { text };
      payload.project_id = projOf() || null;
      preview = await api.post('/tasks/import/preview', payload);
      renderPreview();
    } catch (err) { preview = null; renderPreview(); toastError(err); }
  });
  on(el, 'click', '[data-act=import]', async () => {
    if (!payload || !preview) return;
    if (preview.invalid && !(await confirmDialog(`Còn ${preview.invalid} dòng có lỗi sẽ được bỏ qua (kể cả việc con của dòng lỗi). Nhập ${preview.valid} dòng hợp lệ?`, { okText: 'Nhập' }))) return;
    try {
      const r = await api.post('/tasks/import', { ...payload, skip_errors: true });
      toast(`Đã nhập ${r.created} công việc${r.skipped ? `, bỏ qua ${r.skipped} dòng lỗi` : ''}`, 'success');
      ctx.navigate(payload.project_id ? `/tasks/projects/${payload.project_id}?tab=tasks&view=list` : '/tasks?scope=assigned');
    } catch (err) { toastError(err); }
  });
}

// ------------------------------------------------------------------ Nhân viên của tôi
async function teamPage(el, ctx) {
  useCss();
  ctx.setTitle('Nhân viên của tôi');
  const q = ctx.query;
  const view = q.view === 'gantt' ? 'gantt' : 'list';
  const [team] = await Promise.all([api.get('/tasks/team'), labelsList(), taskConfig()]);
  const uid = q.user_id || '';
  const rows = team.members.length ? await api.get('/tasks', { scope: 'team', status: q.status ?? 'open', assignee_id: uid, include_sub: '1' }) : [];
  const deps = view === 'gantt' ? await depsFor(rows) : [];
  const gzoom = GZOOM[q.gzoom] ? q.gzoom : (localStorage.getItem('tasks.gzoom') || 'month');
  el.innerHTML = String(html`${pageHead({ crumbs: html`<a href="#/tasks">Công việc</a>`, title: 'Nhân viên của tôi', sub: 'Công việc của nhân sự có quản lý trực tiếp là tôi (theo khai báo tài khoản)' })}
    ${team.members.length ? html`<div class="card mb"><div class="table-wrap"><table class="table"><thead><tr><th>Nhân viên</th><th class="num">Đang mở</th><th class="num">Chưa thực hiện</th><th class="num">Đang thực hiện</th><th class="num">Chờ duyệt</th><th class="num">Quá hạn</th><th class="num">Đến hạn 7 ngày</th><th class="num">Hoàn thành tháng này</th><th class="num">Giờ định mức còn lại</th></tr></thead>
      <tbody>${team.members.map((m) => html`<tr class="clickable ${String(m.id) === uid ? 'tk-selrow' : ''}" data-uid="${m.id}"><td>${userCell(m.id, m.title || m.department_name)}</td><td class="num bold">${m.open}</td><td class="num">${m.todo}</td><td class="num">${m.doing}</td><td class="num">${m.review}</td>
        <td class="num ${m.overdue ? 'text-danger bold' : ''}">${m.overdue}</td><td class="num">${m.due_week}</td><td class="num">${m.done_month}</td><td class="num">${fmtNum(m.open_hours, 1)}</td></tr>`)}</tbody></table></div></div>
    <div class="filters"><select data-u aria-label="Nhân viên"><option value="">Tất cả nhân viên</option>${team.members.map((m) => html`<option value="${m.id}" ${String(m.id) === uid ? raw('selected') : ''}>${m.full_name}</option>`)}</select>
      <select data-s aria-label="Trạng thái"><option value="open" ${(q.status ?? 'open') === 'open' ? raw('selected') : ''}>Đang mở</option><option value="" ${q.status === '' ? raw('selected') : ''}>Tất cả trạng thái</option>${Object.entries(STATUS).map(([k, [l]]) => html`<option value="${k}" ${q.status === k ? raw('selected') : ''}>${l}</option>`)}</select>
      <div class="ml-auto row"><span class="small muted">${rows.length} công việc</span>${viewSwitch(view, ['list', 'gantt'])}</div></div>
    ${view === 'gantt' ? html`${ganttToolbar(gzoom, 'assignee', { group: false, exportable: false })}${ganttView(rows, { groupBy: 'assignee', zoom: gzoom, deps })}` : taskTable(rows, { cols: ['title', 'assignee', 'due', 'priority', 'progress', 'status'], group: uid ? '' : 'assignee' })}`
    : html`<div class="card">${empty('Chưa có nhân sự nào khai báo bạn là quản lý trực tiếp. Quản trị hệ thống khai báo tại hồ sơ tài khoản.', 'users')}</div>`}`);
  on(el, 'click', '[data-uid]', (e, r) => ctx.setQuery({ user_id: r.dataset.uid === uid ? '' : r.dataset.uid }, { replace: true }));
  const u = $('[data-u]', el); if (u) u.addEventListener('change', () => ctx.setQuery({ user_id: u.value }, { replace: true }));
  const s = $('[data-s]', el); if (s) s.addEventListener('change', () => ctx.setQuery({ status: s.value }, { replace: true }));
  on(el, 'click', '[data-view]', (e, b) => ctx.setQuery({ view: b.dataset.view }, { replace: true }));
  on(el, 'click', '[data-tid]', (e, t) => { if (e.target.closest('a, button')) return; ctx.navigate(`/tasks/${t.dataset.tid}`); });
  bindViewExtras(el, ctx, { month: todayStr().slice(0, 7) });
}

// ------------------------------------------------------------------ Báo cáo: kết quả, thời lượng định mức, ma trận ưu tiên
async function reportPage(el, ctx) {
  useCss();
  const tab = ['hours', 'matrix'].includes(ctx.query.tab) ? ctx.query.tab : 'result';
  const tabsHtml = tabs([{ key: 'result', label: 'Kết quả thực hiện', href: '#/tasks/report' }, { key: 'hours', label: 'Thời lượng định mức', href: '#/tasks/report?tab=hours' }, { key: 'matrix', label: 'Ma trận ưu tiên', href: '#/tasks/report?tab=matrix' }], tab);
  if (tab === 'hours') return hoursReport(el, ctx, tabsHtml);
  if (tab === 'matrix') return matrixReport(el, ctx, tabsHtml);
  ctx.setTitle('Thống kê công việc');
  const d = new Date();
  const from = ctx.query.from || `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  const eom = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  const to = ctx.query.to || `${eom.getFullYear()}-${String(eom.getMonth() + 1).padStart(2, '0')}-${String(eom.getDate()).padStart(2, '0')}`;
  const dept = ctx.query.department_id || '';
  const data = await api.get('/tasks/report', { from, to, department_id: dept });
  const sum = (k) => data.rows.reduce((a, r) => a + (r[k] || 0), 0);
  const pct = (a, b) => (b ? `${fmtNum((a / b) * 100, 1)}%` : '—');
  el.innerHTML = String(html`${pageHead({ crumbs: html`<a href="#/tasks">Công việc</a>`, title: 'Thống kê kết quả thực hiện công việc', sub: 'Theo công việc có hạn hoàn thành trong kỳ, căn cứ chấm điểm Số lượng, Tiến độ, Chất lượng (QĐ 09)',
    actions: html`<button class="btn" data-act="csv">${icon('download', 'sm')} Xuất Excel</button><button class="btn" data-act="print">${icon('printer', 'sm')} In</button>` })}${tabsHtml}
    <div class="filters"><label>Từ <input type="date" value="${from}" data-f="from"></label><label>Đến <input type="date" value="${to}" data-f="to"></label>
      <select data-f="department_id" aria-label="Phòng"><option value="">Tất cả phòng được xem</option>${store.depts.map((x) => html`<option value="${x.id}" ${String(x.id) === dept ? raw('selected') : ''}>${x.name}</option>`)}</select></div>
    <div class="grid c4 mb">
      <div class="card stat"><div class="ic">${icon('list')}</div><div><div class="val">${sum('total')}</div><div class="lbl">Tổng công việc trong kỳ</div></div></div>
      <div class="card stat tone-green"><div class="ic">${icon('check')}</div><div><div class="val">${pct(sum('completed'), sum('total'))}</div><div class="lbl">Tỷ lệ hoàn thành (${sum('completed')})</div></div></div>
      <div class="card stat tone-cyan"><div class="ic">${icon('clock')}</div><div><div class="val">${pct(sum('onTime'), sum('total'))}</div><div class="lbl">Tỷ lệ đúng hạn (${sum('onTime')})</div></div></div>
      <div class="card stat tone-red"><div class="ic">${icon('alert')}</div><div><div class="val">${sum('overdueOpen')}</div><div class="lbl">Quá hạn chưa hoàn thành</div></div></div></div>
    <div class="table-wrap"><table class="table"><thead><tr><th>Họ và tên</th><th>Phòng</th><th class="num">Tổng</th><th class="num">Hoàn thành</th><th class="num">Đúng hạn</th><th class="num">Vượt tiến độ</th><th class="num">Quá hạn</th><th class="num">CL đạt</th><th class="num">% Hoàn thành</th><th class="num">% Đúng hạn</th><th class="num">% Chất lượng</th></tr></thead>
    <tbody>${data.rows.map((r) => html`<tr class="clickable" data-uid="${r.id}"><td>${userCell(r.id)}</td><td class="small">${r.department_name || ''}</td><td class="num">${r.total}</td><td class="num">${r.completed}</td><td class="num">${r.onTime}</td><td class="num">${r.early}</td>
      <td class="num ${r.overdueOpen ? 'text-danger bold' : ''}">${r.overdueOpen}</td><td class="num">${r.qualityOk}</td><td class="num">${r.completionRate ?? '—'}</td><td class="num">${r.onTimeRate ?? '—'}</td><td class="num">${r.qualityRate ?? '—'}</td></tr>`)}</tbody></table></div>
    <p class="small muted mt">Ghi chú: "Đúng hạn" là báo cáo kết quả trước hoặc đúng hạn (sau gia hạn được duyệt). "Vượt tiến độ" là hoàn thành trước ngày hạn. "Chất lượng" theo đánh giá Đạt/Không đạt của người giao khi duyệt.</p>`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-act=csv]', (e, b) => exportMenu(b, `/api/tasks/report${qs({ from, to, department_id: dept })}`));
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-uid]', (e, t) => ctx.navigate(`/tasks?scope=all&assignee_id=${t.dataset.uid}&status=`));
}
async function hoursReport(el, ctx, tabsHtml) {
  ctx.setTitle('Báo cáo thời lượng định mức');
  const q = ctx.query;
  const data = await api.get('/tasks/hours-report', { from: q.from, to: q.to, department_id: q.department_id });
  const sum = (k) => Math.round(data.rows.reduce((a, r) => a + (r[k] || 0), 0) * 10) / 10;
  el.innerHTML = String(html`${pageHead({ crumbs: html`<a href="#/tasks">Công việc</a>`, title: 'Báo cáo thời lượng định mức', sub: 'Tổng giờ định mức của công việc có hạn trong kỳ, so với giờ làm việc tiêu chuẩn',
    actions: html`<button class="btn" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button>` })}${tabsHtml}
    <div class="filters"><label>Từ <input type="date" value="${data.from}" data-f="from"></label><label>Đến <input type="date" value="${data.to}" data-f="to"></label>
      <select data-f="department_id" aria-label="Phòng"><option value="">Phạm vi được xem</option>${store.depts.map((x) => html`<option value="${x.id}" ${String(x.id) === (q.department_id || '') ? raw('selected') : ''}>${x.name}</option>`)}</select>
      <span class="small muted">${data.working_days} ngày làm việc, ${fmtNum(data.hours_per_day, 1)} giờ/ngày, tối đa ${fmtNum(data.capacity, 1)} giờ/người.</span></div>
    <div class="grid c4 mb"><div class="card stat"><div class="val">${fmtNum(sum('hours_total'), 1)}</div><div class="lbl">Tổng giờ định mức</div></div>
      <div class="card stat tone-green"><div class="val">${fmtNum(sum('hours_done'), 1)}</div><div class="lbl">Giờ đã hoàn thành</div></div>
      <div class="card stat tone-orange"><div class="val">${fmtNum(sum('hours_open'), 1)}</div><div class="lbl">Giờ chưa hoàn thành</div></div>
      <div class="card stat tone-red"><div class="val">${fmtNum(sum('hours_overdue'), 1)}</div><div class="lbl">Giờ của việc quá hạn</div></div></div>
    ${data.rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Họ và tên</th><th>Phòng</th><th class="num">Số việc</th><th class="num">Có định mức</th><th class="num">Tổng giờ</th><th class="num">Đã xong</th><th class="num">Chưa xong</th><th class="num">Quá hạn</th><th>Mức tải</th></tr></thead>
    <tbody>${data.rows.map((r) => html`<tr><td>${userCell(r.id)}</td><td class="small">${r.department_name || ''}</td><td class="num">${r.tasks}</td><td class="num">${r.with_estimate}</td><td class="num bold">${fmtNum(r.hours_total, 1)}</td>
      <td class="num">${fmtNum(r.hours_done, 1)}</td><td class="num">${fmtNum(r.hours_open, 1)}</td><td class="num ${r.hours_overdue ? 'text-danger' : ''}">${fmtNum(r.hours_overdue, 1)}</td>
      <td style="min-width:150px">${r.load_pct === null ? '—' : html`${progressBar(Math.min(100, r.load_pct), r.load_pct > 100 ? 'red' : r.load_pct > 85 ? 'orange' : 'green')}<span class="small">${fmtNum(r.load_pct, 1)}%</span>`}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Không có dữ liệu trong phạm vi được xem', 'clock')}</div>`}
    <p class="small muted mt">Mức tải bằng tổng giờ định mức của việc có hạn trong kỳ chia cho số giờ làm việc tiêu chuẩn của kỳ (ngày làm việc nhân số giờ/ngày, cấu hình được).</p>`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-act=xlsx]', () => saveFile(`/api/tasks/hours-report${qs({ from: data.from, to: data.to, department_id: q.department_id, format: 'xlsx' })}`));
}
async function matrixReport(el, ctx, tabsHtml) {
  ctx.setTitle('Ma trận ưu tiên');
  const q = ctx.query;
  const scopes = [['mine', 'Tôi chủ trì'], ['assigned', 'Tôi giao'], ['involved', 'Tôi tham gia'], (store.me.directReportIds || []).length ? ['team', 'Nhân viên của tôi'] : null,
    store.me.managedDeptIds.length ? ['dept', 'Phòng tôi quản lý'] : null, store.can('tasks.view_all') ? ['all', 'Toàn cơ quan'] : null].filter(Boolean);
  const scope = scopes.some(([k]) => k === q.scope) ? q.scope : 'mine';
  const [data, labels] = await Promise.all([api.get('/tasks/matrix', { scope, label_id: q.label_id }), labelsList()]);
  const QUAD = [['do', 'Làm ngay', 'Khẩn cấp và quan trọng', 'red'], ['plan', 'Lên kế hoạch', 'Quan trọng, chưa khẩn cấp', 'blue'], ['delegate', 'Giao, phối hợp xử lý', 'Khẩn cấp, ít quan trọng', 'orange'], ['later', 'Xem xét sau', 'Không khẩn cấp, không quan trọng', 'gray']];
  el.innerHTML = String(html`${pageHead({ crumbs: html`<a href="#/tasks">Công việc</a>`, title: 'Ma trận ưu tiên (Eisenhower)', sub: 'Phân loại công việc đang mở theo cờ Khẩn cấp và Quan trọng' })}${tabsHtml}
    <div class="filters"><select data-scope aria-label="Phạm vi">${scopes.map(([k, l]) => html`<option value="${k}" ${scope === k ? raw('selected') : ''}>${l}</option>`)}</select>
      ${labels.length ? html`<select data-label aria-label="Nhãn"><option value="">Mọi nhãn</option>${labels.map((l) => html`<option value="${l.id}" ${String(l.id) === (q.label_id || '') ? raw('selected') : ''}>${l.name}</option>`)}</select>` : ''}
      <span class="small muted">${data.total} công việc đang mở. Đánh dấu cờ tại chi tiết công việc hoặc thao tác hàng loạt.</span></div>
    <div class="tk-matrix">${QUAD.map(([k, title, sub, tone]) => html`<div class="card tk-quad tk-q-${tone}"><div class="card-head"><h3>${title}</h3>${badge(String(data.counts[k]), tone)}<span class="small muted">${sub}</span></div>
      <div class="card-body tight">${data.quadrants[k].length ? html`<div class="list">${data.quadrants[k].map((t) => html`<a class="list-item" href="#/tasks/${t.id}">${avatar(t.assignee_id, 'sm')}<div class="grow"><div class="title">${t.title}</div>
        <div class="small muted">${codeOf(t)}, ${t.assignee_name || ''}${t.due_date ? `, hạn ${fmtDateTime(t.due_date)}` : ''}</div></div>${t.overdue ? badge('Quá hạn', 'red') : statusBadge(STATUS, t.status)}</a>`)}</div>
        ${data.counts[k] > data.quadrants[k].length ? html`<div class="small muted tk-sub">Hiển thị ${data.quadrants[k].length}/${data.counts[k]} việc</div>` : ''}` : html`<div class="small muted tk-sub">Không có công việc</div>`}</div></div>`)}</div>`);
  $('[data-scope]', el).addEventListener('change', (e) => ctx.setQuery({ scope: e.target.value }, { replace: true }));
  const lb = $('[data-label]', el); if (lb) lb.addEventListener('change', () => ctx.setQuery({ label_id: lb.value }, { replace: true }));
}

// ------------------------------------------------------------------ Công việc lặp lại
const FREQ_OPTS = [{ value: 'monthly', label: 'Hằng tháng' }, { value: 'weekly', label: 'Hằng tuần' }, { value: 'quarterly', label: 'Hằng quý' }, { value: 'yearly', label: 'Hằng năm' }];
const WEEKDAY_OPTS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'].map((label, value) => ({ value, label }));
async function recurringForm(row) {
  let projects = [];
  try { projects = await api.get('/tasks/projects', { status: 'active' }); } catch (_) { /* bỏ qua */ }
  const isNew = !row;
  const fields = [
    { name: 'title', label: 'Tên công việc', required: true, full: true, placeholder: 'VD: Tiếp công dân; tiếp nhận, hướng dẫn, giải đáp thắc mắc của người dân' },
    isNew ? { name: 'assignees', label: 'Người chủ trì (chọn nhiều người thì mỗi người có một việc lặp lại riêng)', type: 'users', required: true }
      : { name: 'assignee_id', label: 'Người chủ trì', type: 'user', required: true },
    { type: 'section', label: 'Chu kỳ' },
    { name: 'frequency', label: 'Lặp lại', type: 'select', options: FREQ_OPTS, required: true },
    { name: 'weekday', label: 'Thứ trong tuần (chu kỳ tuần)', type: 'select', numeric: true, options: WEEKDAY_OPTS },
    { name: 'day_of_month', label: 'Ngày bắt đầu trong kỳ (tháng/quý/năm)', type: 'number', min: 1, max: 31, help: 'VD: 1 là ngày 01 của tháng' },
    { name: 'month_of_year', label: 'Tháng (chu kỳ năm)', type: 'number', min: 1, max: 12 },
    { name: 'due_rule', label: 'Hạn hoàn thành', type: 'select', required: true, options: [{ value: 'period_end', label: 'Cuối kỳ (cuối tuần/tháng/quý/năm)' }, { value: 'days_after', label: 'Sau số ngày làm việc kể từ ngày bắt đầu' }] },
    { name: 'due_days', label: 'Số ngày làm việc', type: 'number', min: 1, max: 365 },
    { name: 'create_days_before', label: 'Tạo trước (ngày)', type: 'number', min: 0, max: 30, help: '0 là tạo đúng ngày bắt đầu kỳ' },
    { name: 'start_date', label: 'Áp dụng từ ngày', type: 'date' }, { name: 'end_date', label: 'Đến ngày (để trống là không thời hạn)', type: 'date' },
    { name: 'title_suffix', label: 'Tên kỳ', type: 'checkbox', checkLabel: 'Gắn tên kỳ vào tên công việc, VD "(Tháng 12/2026)"' },
    { type: 'section', label: 'Nội dung' },
    { name: 'priority', label: 'Mức độ ưu tiên', type: 'select', options: PRIORITY_OPTS, required: true },
    projects.length ? { name: 'project_id', label: 'Thuộc dự án / phòng', type: 'select', numeric: true, options: projects.map((p) => ({ value: p.id, label: p.name })), placeholder: '— Không thuộc dự án —' } : null,
    { name: 'collaborators', label: 'Người phối hợp', type: 'users' }, { name: 'followers', label: 'Người theo dõi', type: 'users' },
    { name: 'expected_output', label: 'Sản phẩm đầu ra', full: true },
    { name: 'description', label: 'Mô tả, yêu cầu', type: 'textarea', rows: 3 },
    { name: 'checklist_text', label: 'Các bước thực hiện (mỗi dòng một bước)', type: 'textarea', rows: 3 },
    { name: 'require_approval', label: 'Duyệt kết quả', type: 'checkbox', checkLabel: 'Người giao duyệt kết quả trước khi hoàn thành' },
  ].filter(Boolean);
  const values = row ? { ...row, checklist_text: (row.checklist || []).join('\n') }
    : { frequency: 'monthly', day_of_month: 1, weekday: 1, due_rule: 'period_end', create_days_before: 0, start_date: todayStr(), title_suffix: true, priority: 'normal', require_approval: true };
  return formModal({
    title: isNew ? 'Tạo công việc lặp lại' : 'Sửa công việc lặp lại', size: 'lg', fields, values, submitText: isNew ? 'Tạo' : 'Lưu',
    intro: html`<div class="small muted">Hệ thống tự tạo công việc vào đầu mỗi kỳ (06:00), giao cho người chủ trì với hạn theo cấu hình; dùng cho phân công nhiệm vụ thường xuyên theo vị trí việc làm.</div>`,
    onChange: (v, form) => {
      form.show('weekday', v.frequency === 'weekly'); form.show('day_of_month', v.frequency !== 'weekly');
      form.show('month_of_year', v.frequency === 'yearly'); form.show('due_days', v.due_rule === 'days_after');
    },
    onSubmit: async (v) => {
      const body = { ...v, checklist: (v.checklist_text || '').split('\n').map((s) => s.trim()).filter(Boolean), require_approval: v.require_approval ? 1 : 0, title_suffix: v.title_suffix ? 1 : 0 };
      delete body.checklist_text;
      if (body.weekday !== null && body.weekday !== undefined) body.weekday = Number(body.weekday);
      return isNew ? api.post('/tasks/recurring', body) : api.put(`/tasks/recurring/${row.id}`, body);
    },
  });
}
async function recurringPage(el, ctx) {
  useCss();
  ctx.setTitle('Công việc lặp lại');
  const rows = await api.get('/tasks/recurring');
  const mine = ctx.query.all === '1' ? rows : rows.filter((r) => r.created_by === store.me.id || r.assignee_id === store.me.id || ctx.query.all === '1');
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/tasks">Công việc</a>`, title: 'Công việc lặp lại', sub: 'Tự động giao việc định kỳ theo tuần, tháng, quý, năm',
    actions: html`${rows.length !== mine.length || ctx.query.all === '1' ? html`<a class="btn" href="#/tasks/recurring${ctx.query.all === '1' ? '' : '?all=1'}">${ctx.query.all === '1' ? 'Chỉ của tôi' : 'Xem tất cả được phép'}</a>` : ''}
      ${store.can('tasks.create') ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Tạo công việc lặp lại</button>` : ''}`,
  })}
  ${mine.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Công việc</th><th>Người chủ trì</th><th>Chu kỳ</th><th>Kỳ hiện tại</th><th>Lần tạo kế tiếp</th><th class="num">Đã tạo</th><th>Trạng thái</th><th></th></tr></thead>
    <tbody>${mine.map((r) => html`<tr><td><div class="bold">${r.title}</div><div class="small muted">Giao bởi ${r.creator_name || ''}${r.project_name ? `, ${r.project_name}` : ''}</div></td>
      <td>${userCell(r.assignee_id)}</td><td class="small">${r.rule_text}${r.end_date ? html`<div class="muted">đến ${fmtDate(r.end_date)}</div>` : ''}</td>
      <td class="small">${r.current_period || ''}${r.last_task_id ? html`<div><a href="#/tasks/${r.last_task_id}">Việc gần nhất</a></div>` : ''}</td>
      <td class="small">${r.active ? fmtDate(r.next_run) || '—' : '—'}</td><td class="num">${r.run_count}</td>
      <td>${r.active ? badge('Đang chạy', 'green') : badge('Tạm dừng', 'gray')}</td>
      <td class="nowrap">${r.can_manage ? html`<button class="btn xs" data-edit="${r.id}" aria-label="Sửa">${icon('edit', 'sm')}</button> <button class="btn xs ghost" data-more="${r.id}" aria-label="Thêm thao tác">${icon('more', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Chưa có công việc lặp lại. Dùng để giao các nhiệm vụ thường xuyên hằng tháng theo bản phân công.', 'refresh')}</div>`}`);
  const reload = () => ctx.setQuery({}, { replace: true });
  on(el, 'click', '[data-act=new]', async () => { const r = await recurringForm(); if (r) { toast(`Đã tạo ${r.ids.length} công việc lặp lại${r.created ? `, giao ${r.created} việc cho kỳ hiện tại` : ''}`, 'success'); reload(); } });
  on(el, 'click', '[data-edit]', async (e, b) => { const row = rows.find((x) => x.id === Number(b.dataset.edit)); if (await recurringForm(row)) { toast('Đã lưu', 'success'); reload(); } });
  on(el, 'click', '[data-more]', (e, b) => {
    const row = rows.find((x) => x.id === Number(b.dataset.more));
    dropdownMenu(b, [
      { label: 'Tạo ngay công việc kỳ hiện tại', icon: 'plus', onClick: async () => { try { const r = await api.post(`/tasks/recurring/${row.id}/run`); toast(r.message, r.task_id ? 'success' : 'info'); reload(); } catch (err) { toastError(err); } } },
      { label: row.active ? 'Tạm dừng' : 'Tiếp tục', icon: row.active ? 'lock' : 'unlock', onClick: async () => { await api.post(`/tasks/recurring/${row.id}/toggle`); reload(); } },
      { sep: true },
      { label: 'Xóa (giữ các việc đã tạo)', icon: 'trash', danger: true, onClick: async () => {
        if (!(await confirmDialog(`Xóa công việc lặp lại "${row.title}"? Các công việc đã tạo vẫn được giữ.`, { danger: true, okText: 'Xóa' }))) return;
        await api.del(`/tasks/recurring/${row.id}`); reload();
      } },
    ]);
  });
}

export default {
  routes: [
    { path: '/tasks', render: listPage },
    { path: '/tasks/recurring', render: recurringPage },
    { path: '/tasks/projects', render: projectsPage },
    { path: '/tasks/projects/:id', render: projectPage },
    { path: '/tasks/report', render: reportPage },
    { path: '/tasks/import', render: importPage },
    { path: '/tasks/team', render: teamPage },
    { path: '/tasks/:id', render: detailPage },
  ],
};
