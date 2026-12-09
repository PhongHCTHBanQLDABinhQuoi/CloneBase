// Giao diện module MỤC TIÊU (OKR): cây mục tiêu toàn Ban, theo phòng, mục tiêu của tôi; chi tiết mục tiêu (kết quả then chốt,
// check-in, công việc liên kết, mục tiêu con, trao đổi, tệp); quản lý kỳ mục tiêu.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, avatar, userCell, userName, badge, statusBadge, fmtDate, fmtDateTime, relTime, pageHead, tabs, empty, loading,
  formModal, confirmDialog, modal, toast, toastError, progressBar, textToHtml, qs, dropdownMenu, fmtNum, debounce, unaccent, loadCss, download,
} from '../core/ui.js';
import { mountAttachments, mountComments } from '../core/components.js';

const LEVEL = { org: ['Cấp Ban', 'violet'], dept: ['Cấp phòng', 'blue'], personal: ['Cá nhân', 'cyan'] };
const LEVEL_RANK = { org: 0, dept: 1, personal: 2 };
const CONF = { on_track: ['Đúng hướng', 'green'], at_risk: ['Có rủi ro', 'orange'], off_track: ['Chệch hướng', 'red'] };
const GSTATUS = { active: ['Đang thực hiện', 'blue'], done: ['Đã hoàn thành', 'green'], cancelled: ['Đã hủy', 'gray'] };
const KIND = { number: 'Số lượng', percent: 'Phần trăm', boolean: 'Hoàn thành có/không' };
const FREQ = { weekly: 'Hằng tuần', biweekly: 'Hai tuần một lần', monthly: 'Hằng tháng', none: 'Không nhắc' };
const MODE = { auto: 'Theo KR và mục tiêu con', kr: 'Chỉ theo kết quả then chốt', children: 'Chỉ theo mục tiêu con' };
const MODE_TEXT = { auto: 'theo các KR và mục tiêu con', kr: 'chỉ theo kết quả then chốt', children: 'chỉ theo mục tiêu con' };
const PKIND = { year: 'Năm', quarter: 'Quý', month: 'Tháng' };
const TSTATUS = { todo: ['Chưa thực hiện', 'gray'], doing: ['Đang thực hiện', 'blue'], review: ['Chờ duyệt kết quả', 'violet'], done: ['Hoàn thành', 'green'], cancelled: ['Đã hủy', 'gray'] };
const VIS = { public: 'Công khai (toàn Ban)', dept: 'Nội bộ phòng', private: 'Hạn chế (người liên quan, lãnh đạo)' };
const opts = (m) => Object.entries(m).map(([value, v]) => ({ value, label: Array.isArray(v) ? v[0] : v }));

const pct = (p) => `${fmtNum(Math.round(Number(p) || 0))}%`;
const progressTone = (g) => (g.status === 'done' || g.progress >= 100 ? 'green' : g.confidence === 'off_track' ? 'red' : '');
const confBadge = (g) => (g.confidence && CONF[g.confidence] ? statusBadge(CONF, g.confidence) : badge('Chưa check-in', 'gray'));
function fmtVal(v, kr) {
  if (kr.kind === 'boolean') return Number(v) >= 1 ? 'Đã đạt' : 'Chưa đạt';
  const s = fmtNum(v, 2);
  if (!kr.unit) return s;
  return kr.unit === '%' ? `${s}%` : `${s} ${kr.unit}`;
}
function krValueText(k) {
  if (k.auto_tasks) return k.task_total !== undefined ? `${k.task_done}/${k.task_total} công việc liên kết hoàn thành` : 'Tự tính theo công việc liên kết';
  if (k.kind === 'boolean') return Number(k.current_value) >= 1 ? 'Đã đạt' : 'Chưa đạt';
  return `${fmtVal(k.current_value, k)} trên đích ${fmtVal(k.target_value, k)}`;
}

let META = null;
async function meta(force = false) {
  if (!META || force) META = await api.get('/goals/meta');
  return META;
}

// ------------------------------------------------------------------ Biểu mẫu
/** Danh sách mục tiêu cha có thể căn chỉnh: mọi mục tiêu của các kỳ đang mở (năm → quý → tháng). */
function parentOptions(list, goal) {
  const exclude = new Set();
  if (goal) {
    exclude.add(goal.id);
    let grew = true;
    while (grew) { grew = false; for (const g of list) if (g.parent_id && exclude.has(g.parent_id) && !exclude.has(g.id)) { exclude.add(g.id); grew = true; } }
  }
  const rows = list.filter((g) => !exclude.has(g.id) && g.status !== 'cancelled');
  const byId = new Map(rows.map((g) => [g.id, { ...g, kids: [] }]));
  const roots = [];
  for (const g of byId.values()) { const p = g.parent_id && byId.get(g.parent_id); if (p) p.kids.push(g); else roots.push(g); }
  const ord = (a, b) => (a.period_name || '').localeCompare(b.period_name || '', 'vi') || (LEVEL_RANK[a.level] - LEVEL_RANK[b.level]) || (a.id - b.id);
  const out = [];
  const walk = (arr, depth) => { arr.sort(ord).forEach((g) => { out.push({ value: g.id, label: `${g.period_name}: ${'— '.repeat(depth)}${LEVEL[g.level][0]}, ${g.title}` }); walk(g.kids, depth + 1); }); };
  walk(roots, 0);
  if (goal && goal.parent_id && !out.some((o) => o.value === goal.parent_id)) {
    const a = (goal.ancestors || []).slice(-1)[0];
    out.unshift({ value: goal.parent_id, label: a ? `${LEVEL[a.level][0]}, ${a.title}` : `Mục tiêu #${goal.parent_id}` });
  }
  return out;
}

export async function goalForm({ goal = null, values = {} } = {}) {
  const m = await meta();
  const perms = m.perms;
  const deptAll = perms.create_dept_ids === 'all';
  const deptIds = deptAll ? store.depts.map((d) => d.id) : perms.create_dept_ids || [];
  const levelOpts = [
    perms.create_org || (goal && goal.level === 'org') ? { value: 'org', label: 'Cấp Ban' } : null,
    deptIds.length || (goal && goal.level === 'dept') ? { value: 'dept', label: 'Cấp phòng' } : null,
    { value: 'personal', label: 'Cá nhân' },
  ].filter(Boolean);
  const deptOpts = store.depts.filter((d) => deptIds.includes(d.id) || (goal && d.id === goal.department_id)).map((d) => ({ value: d.id, label: d.name }));
  const periodOpts = m.periods.filter((p) => p.status === 'open' || (goal && p.id === goal.period_id)).map((p) => ({ value: p.id, label: `${p.name}${p.status === 'closed' ? ' (đã đóng)' : ''}` }));
  if (!periodOpts.length) { toast('Chưa có kỳ mục tiêu đang mở. Lãnh đạo Ban hoặc người quản trị phân hệ cần tạo kỳ trước.', 'warning', 6000); return null; }
  let list = [];
  try { list = (await api.get('/goals', { period_id: 'all' })).rows; } catch (_) { /* bỏ qua */ }
  const v = goal ? { ...goal } : {
    level: 'personal', owner_id: store.me.id, weight: 1, progress_mode: 'auto', checkin_freq: 'weekly', visibility: 'public',
    period_id: m.current_period_id, department_id: deptIds.includes(store.me.department_id) ? store.me.department_id : (deptIds.length === 1 ? deptIds[0] : null),
    ...values,
  };
  if (!levelOpts.some((o) => o.value === v.level)) v.level = 'personal';
  const fields = [
    { name: 'title', label: 'Tên mục tiêu', required: true, full: true, placeholder: 'VD: Hoàn thành bồi thường, giải phóng mặt bằng dự án nâng cấp đường Bình Quới' },
    { name: 'period_id', label: 'Kỳ mục tiêu', type: 'select', numeric: true, required: true, options: periodOpts },
    { name: 'level', label: 'Cấp mục tiêu', type: 'select', required: true, options: levelOpts },
    { name: 'department_id', label: 'Phòng', type: 'select', numeric: true, options: deptOpts, validate: (val, all) => (all.level === 'dept' && !val ? 'Vui lòng chọn phòng' : '') },
    { name: 'owner_id', label: 'Người phụ trách', type: 'user', required: true },
    { name: 'parent_id', label: 'Căn chỉnh vào mục tiêu cha', type: 'select', numeric: true, full: true, options: parentOptions(list, goal), placeholder: 'Không căn chỉnh (mục tiêu gốc)',
      help: 'Mục tiêu cá nhân căn chỉnh vào mục tiêu phòng, mục tiêu phòng căn chỉnh vào mục tiêu cấp Ban. Tiến độ mục tiêu con được tính vào mục tiêu cha.' },
    { name: 'description', label: 'Mô tả, ý nghĩa', type: 'textarea', rows: 3 },
    { type: 'section', label: 'Cách theo dõi' },
    { name: 'progress_mode', label: 'Cách tính tiến độ', type: 'select', required: true, options: opts(MODE) },
    { name: 'weight', label: 'Trọng số khi tính vào mục tiêu cha', type: 'number', min: 0, step: 'any' },
    { name: 'checkin_freq', label: 'Nhắc check-in', type: 'select', required: true, options: opts(FREQ) },
    { name: 'visibility', label: 'Phạm vi xem', type: 'select', required: true, options: opts(VIS), help: 'Nội bộ phòng: nhân sự cùng phòng và lãnh đạo; Hạn chế: người phụ trách, người phụ trách KR, lãnh đạo, người được chia sẻ riêng' },
  ];
  return formModal({
    title: goal ? 'Sửa mục tiêu' : 'Tạo mục tiêu', size: 'lg', fields, values: v, submitText: goal ? 'Lưu' : 'Tạo mục tiêu',
    onChange: (val, form) => form.show('department_id', val.level === 'dept'),
    onSubmit: async (data) => {
      if (data.level !== 'dept') data.department_id = null;
      if (data.weight === null) data.weight = 1;
      if (goal) { await api.put(`/goals/${goal.id}`, data); toast('Đã lưu mục tiêu', 'success'); return { id: goal.id }; }
      const r = await api.post('/goals', data);
      toast('Đã tạo mục tiêu. Hãy thêm các kết quả then chốt để đo tiến độ.', 'success');
      return r;
    },
  });
}

async function krForm(goal, kr = null) {
  const v = kr ? { ...kr, auto_tasks: !!kr.auto_tasks } : { kind: 'number', start_value: 0, weight: 1, owner_id: goal.owner_id, auto_tasks: false };
  const fields = [
    { name: 'title', label: 'Tên kết quả then chốt', required: true, full: true, placeholder: 'VD: Số hộ dân đã bàn giao mặt bằng' },
    { name: 'auto_tasks', label: 'Cách đo', type: 'checkbox', checkLabel: 'Tự tính theo tỷ lệ công việc liên kết đã hoàn thành' },
    { name: 'kind', label: 'Kiểu chỉ số', type: 'select', required: true, options: opts(KIND) },
    { name: 'owner_id', label: 'Người phụ trách cập nhật', type: 'user', required: true },
    { name: 'start_value', label: 'Giá trị đầu', type: 'number', step: 'any' },
    { name: 'target_value', label: 'Giá trị đích', type: 'number', step: 'any',
      validate: (val, all) => (all.kind !== 'boolean' && !all.auto_tasks && (val === null || val === undefined) ? 'Vui lòng nhập giá trị đích' : '') },
    !kr ? { name: 'current_value', label: 'Giá trị hiện tại', type: 'number', step: 'any', help: 'Để trống = bằng giá trị đầu. Về sau cập nhật qua check-in.' } : null,
    { name: 'unit', label: 'Đơn vị', placeholder: 'VD: hộ, hồ sơ, tỷ đồng' },
    { name: 'weight', label: 'Trọng số', type: 'number', min: 0, step: 'any', help: 'Kết quả có trọng số lớn hơn ảnh hưởng nhiều hơn tới tiến độ mục tiêu' },
    { name: 'due_date', label: 'Hạn (không bắt buộc)', type: 'date' },
  ].filter(Boolean);
  return formModal({
    title: kr ? 'Sửa kết quả then chốt' : 'Thêm kết quả then chốt', size: 'lg', fields, values: v, submitText: kr ? 'Lưu' : 'Thêm',
    intro: html`<div class="small muted">Mục tiêu: <b>${goal.title}</b>. Kết quả then chốt phải đo được: số lượng (VD 120 hộ), phần trăm (VD giải ngân 95%) hoặc hoàn thành có/không (VD quyết định phê duyệt được ban hành).</div>`,
    onChange: (val, form) => {
      const numeric = val.kind !== 'boolean' && !val.auto_tasks;
      ['start_value', 'target_value', 'current_value', 'unit'].forEach((n) => form.show(n, numeric));
      form.show('kind', !val.auto_tasks);
    },
    onSubmit: async (data) => {
      data.auto_tasks = data.auto_tasks ? 1 : 0;
      if (data.weight === null) data.weight = 1;
      if (data.kind === 'percent' && !data.unit) data.unit = '%';
      if (data.current_value === null) delete data.current_value;
      if (kr) { await api.put(`/goals/krs/${kr.id}`, data); toast('Đã lưu kết quả then chốt', 'success'); return { id: kr.id }; }
      const r = await api.post(`/goals/${goal.id}/krs`, data);
      toast('Đã thêm kết quả then chốt', 'success');
      return r;
    },
  });
}

/** Check-in mục tiêu: cập nhật giá trị các KR được phép, mức tự tin, ghi chú. */
async function checkinModal(g) {
  const krs = g.krs || [];
  const editable = krs.filter((k) => k.can_update && !k.auto_tasks);
  const fields = [];
  if (krs.length) fields.push({ type: 'section', label: 'Kết quả then chốt' });
  for (const k of krs) {
    if (k.auto_tasks) { fields.push({ type: 'html', html: html`<div class="small"><b>${k.title}</b><div class="muted">Tự tính theo công việc liên kết: ${pct(k.progress)}</div></div>` }); continue; }
    if (!k.can_update) { fields.push({ type: 'html', html: html`<div class="small"><b>${k.title}</b><div class="muted">Hiện tại ${krValueText(k)}; do ${userName(k.owner_id) || 'người phụ trách'} cập nhật</div></div>` }); continue; }
    if (k.kind === 'boolean') fields.push({ name: `kr_${k.id}`, label: k.title, type: 'checkbox', checkLabel: 'Đã đạt', full: true });
    else fields.push({ name: `kr_${k.id}`, label: `${k.title} (đầu ${fmtVal(k.start_value, k)}, đích ${fmtVal(k.target_value, k)})`, type: 'number', step: 'any', full: true });
  }
  if (!krs.length) fields.push({ type: 'html', html: html`<div class="small muted">Mục tiêu chưa có kết quả then chốt; check-in ghi nhận mức tự tin và ghi chú.</div>` });
  fields.push({ type: 'section', label: 'Đánh giá' });
  fields.push({ name: 'confidence', label: 'Mức tự tin đạt mục tiêu', type: 'radio', required: true, full: true, options: opts(CONF) });
  fields.push({ name: 'note', label: 'Ghi chú: kết quả đã đạt, khó khăn, kiến nghị', type: 'textarea', rows: 3 });
  const values = { confidence: g.confidence || 'on_track' };
  for (const k of editable) values[`kr_${k.id}`] = k.kind === 'boolean' ? Number(k.current_value) >= 1 : k.current_value;
  const r = await formModal({
    title: `${g.owner_id !== store.me.id && !krs.some((k) => k.owner_id === store.me.id) ? 'Check-in hộ' : 'Check-in'}: ${g.title}`, size: 'lg', submitText: 'Lưu check-in', fields, values,
    intro: g.owner_id !== store.me.id && !krs.some((k) => k.owner_id === store.me.id) ? html`<div class="small muted">Bạn đang check-in hộ người phụ trách ${userName(g.owner_id)}; lần check-in được ghi nhận là check-in hộ và thông báo cho người phụ trách.</div>` : '',
    onSubmit: (v) => {
      const vals = {};
      for (const k of editable) vals[k.id] = k.kind === 'boolean' ? (v[`kr_${k.id}`] ? 1 : 0) : v[`kr_${k.id}`];
      return api.post(`/goals/${g.id}/checkins`, { confidence: v.confidence, note: v.note, values: vals });
    },
  });
  if (r) toast(`Đã ${r.proxy ? 'check-in hộ' : 'check-in'}, tiến độ mục tiêu ${pct(r.progress)}`, 'success');
  return r;
}
/** Cập nhật nhanh một KR (người phụ trách KR). */
async function krCheckinModal(g, k) {
  const r = await formModal({
    title: `Cập nhật: ${k.title}`, size: 'sm', submitText: 'Lưu',
    values: { value: k.kind === 'boolean' ? Number(k.current_value) >= 1 : k.current_value, confidence: g.confidence || 'on_track' },
    fields: [
      k.kind === 'boolean' ? { name: 'value', label: 'Kết quả', type: 'checkbox', checkLabel: 'Đã đạt', full: true }
        : { name: 'value', label: `Giá trị hiện tại (đích ${fmtVal(k.target_value, k)})`, type: 'number', step: 'any', required: true, full: true },
      { name: 'confidence', label: 'Mức tự tin đạt mục tiêu', type: 'radio', required: true, full: true, options: opts(CONF) },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ],
    onSubmit: (v) => api.post(`/goals/krs/${k.id}/checkins`, { value: k.kind === 'boolean' ? (v.value ? 1 : 0) : v.value, confidence: v.confidence, note: v.note }),
  });
  if (r) toast(`Đã cập nhật, tiến độ mục tiêu ${pct(r.progress)}`, 'success');
  return r;
}

/** Hộp thoại chọn công việc để liên kết với KR. */
function linkTasksModal(kr, onChanged) {
  let changed = false;
  const linked = new Set((kr.tasks || []).map((t) => t.id));
  const m = modal({
    title: `Liên kết công việc: ${kr.title}`, size: 'lg',
    body: html`<div class="small muted mb">${kr.auto_tasks ? 'Kết quả này tự tính tiến độ theo tỷ lệ công việc liên kết đã hoàn thành.' : 'Công việc liên kết giúp theo dõi việc triển khai kết quả then chốt.'} Chỉ hiện công việc bạn được xem.</div>
      <div class="filters"><input type="search" placeholder="Tìm công việc theo tên…" data-q aria-label="Tìm công việc"><select data-st aria-label="Trạng thái"><option value="open">Đang mở</option><option value="">Tất cả trạng thái</option></select></div>
      <div data-res>${loading()}</div>`,
    footer: html`<button class="btn primary" data-close>Xong</button>`,
    onClose: () => { if (changed) onChanged(); },
  });
  const res = $('[data-res]', m.el);
  const load = async () => {
    try {
      const rows = await api.get('/tasks', { q: $('[data-q]', m.el).value.trim(), status: $('[data-st]', m.el).value, include_sub: '1', limit: 60, sort: 'created' });
      res.innerHTML = String(rows.length ? html`<div class="list" style="max-height:52vh;overflow:auto">${rows.map((t) => html`<div class="list-item">${avatar(t.assignee_id, 'sm')}
          <div class="grow"><div class="title">${t.title}</div><div class="small muted">#${t.id}, ${t.assignee_name || ''}${t.project_name ? `, ${t.project_name}` : ''}${t.due_date ? `, hạn ${fmtDateTime(t.due_date)}` : ''}</div></div>
          ${statusBadge(TSTATUS, t.status)}<button class="btn sm" data-link="${t.id}" ${linked.has(t.id) ? raw('disabled') : ''}>${linked.has(t.id) ? 'Đã liên kết' : 'Liên kết'}</button></div>`)}</div>`
        : empty('Không tìm thấy công việc', 'check-square'));
    } catch (e) { res.innerHTML = String(html`<div class="text-danger small">${e.message}</div>`); }
  };
  $('[data-q]', m.el).addEventListener('input', debounce(load, 300));
  $('[data-st]', m.el).addEventListener('change', load);
  on(m.el, 'click', '[data-link]', async (e, b) => {
    try {
      await api.post(`/goals/krs/${kr.id}/tasks`, { task_id: Number(b.dataset.link) });
      linked.add(Number(b.dataset.link)); changed = true;
      b.disabled = true; b.textContent = 'Đã liên kết';
    } catch (err) { toastError(err); }
  });
  load();
}

// ------------------------------------------------------------------ Cây mục tiêu
function buildTree(rows) {
  const byId = new Map(rows.map((g) => [g.id, { ...g, children: [] }]));
  const roots = [];
  for (const g of byId.values()) { const p = g.parent_id && byId.get(g.parent_id); if (p) p.children.push(g); else roots.push(g); }
  const ord = (a, b) => (LEVEL_RANK[a.level] - LEVEL_RANK[b.level]) || (a.department_name || '').localeCompare(b.department_name || '', 'vi') || ((a.sort_order || 0) - (b.sort_order || 0)) || (a.id - b.id);
  const sortRec = (arr) => { arr.sort(ord); arr.forEach((x) => sortRec(x.children)); };
  sortRec(roots);
  return roots;
}
function goalRow(g, depth, { note = '' } = {}) {
  const kids = g.children ? g.children.length : 0;
  const meta = [g.level !== 'org' ? g.department_name : '', `${g.kr_count} kết quả then chốt`, kids ? `${kids} mục tiêu con` : '', note].filter(Boolean).join(', ');
  return html`<div class="row" style="flex-wrap:wrap;gap:8px 14px;padding:10px 16px 10px ${12 + depth * 26}px;border-bottom:1px solid var(--line)">
    <div class="row" style="flex:1 1 340px;min-width:0;gap:8px">
      ${kids ? html`<button class="btn xs ghost" data-toggle="${g.id}" aria-expanded="true" title="Thu gọn hoặc mở rộng mục tiêu con">${icon('chevron-down', 'sm')}</button>` : html`<span style="width:26px;flex:none"></span>`}
      ${statusBadge(LEVEL, g.level)}
      <div style="min-width:0;flex:1"><a class="bold" href="#/goals/${g.id}">${g.title}</a><div class="small muted ellipsis">${meta}</div></div>
    </div>
    <div style="flex:0 0 190px;min-width:0">${userCell(g.owner_id)}</div>
    <div class="row" style="flex:0 0 170px" title="Tiến độ ${pct(g.progress)}">${progressBar(g.progress, progressTone(g))}<b class="small nowrap" style="min-width:42px;text-align:right">${pct(g.progress)}</b></div>
    <div class="row wrap" style="flex:0 0 160px;gap:4px">${g.status !== 'active' ? statusBadge(GSTATUS, g.status) : confBadge(g)}${g.needs_checkin ? badge('Đến hạn check-in', 'orange') : ''}</div>
  </div>`;
}
function treeHtml(nodes, depth = 0, notes = new Map()) {
  return nodes.map((n) => html`${goalRow(n, depth, { note: notes.get(n.id) || '' })}${n.children.length ? html`<div data-kids="${n.id}">${treeHtml(n.children, depth + 1, notes)}</div>` : ''}`);
}
const treeHead = () => html`<div class="row small muted" style="flex-wrap:wrap;gap:8px 14px;padding:8px 16px;background:var(--surface-2);border-bottom:1px solid var(--line-strong);font-weight:600">
  <span style="flex:1 1 340px">Mục tiêu</span><span style="flex:0 0 190px">Người phụ trách</span><span style="flex:0 0 170px">Tiến độ</span><span style="flex:0 0 160px">Mức tự tin</span></div>`;

function statsStrip(rows) {
  const n = rows.length;
  const avg = n ? rows.reduce((a, g) => a + (Number(g.progress) || 0), 0) / n : 0;
  const act = rows.filter((g) => g.status === 'active');
  const c = (k) => act.filter((g) => g.confidence === k).length;
  return html`<div class="home-facts">
    <span><b>${n}</b>mục tiêu</span><span><b>${pct(avg)}</b>tiến độ bình quân</span>
    <span><b>${c('on_track')}</b>đúng hướng</span><span><b>${c('at_risk')}</b>có rủi ro</span><span><b>${c('off_track')}</b>chệch hướng</span>
    <span><b>${act.filter((g) => !g.confidence).length}</b>chưa check-in</span><span><b>${rows.filter((g) => g.needs_checkin).length}</b>đến hạn check-in</span></div>`;
}
function krLine(k) {
  return html`<div class="row" style="padding:7px 0;border-top:1px solid var(--line);gap:10px">
    <div style="flex:1;min-width:0"><div class="ellipsis">${k.title}</div><div class="small muted">${krValueText(k)}${k.owner_id ? `, ${userName(k.owner_id)}` : ''}</div></div>
    <div style="width:120px">${progressBar(k.progress, k.progress >= 100 ? 'green' : '')}</div><b class="small" style="width:44px;text-align:right">${pct(k.progress)}</b></div>`;
}
function mineCard(g) {
  return html`<div class="card">
    <div class="card-head">${statusBadge(LEVEL, g.level)}<h3 style="min-width:0;flex:1"><a href="#/goals/${g.id}">${g.title}</a></h3>
      ${g.can_checkin && g.status === 'active' ? html`<div class="actions"><button class="btn sm primary" data-checkin="${g.id}">${icon('check', 'sm')} Check-in</button></div>` : ''}</div>
    <div class="card-body">
      <div class="row wrap mb">${progressBar(g.progress, progressTone(g))}<b>${pct(g.progress)}</b>${g.status !== 'active' ? statusBadge(GSTATUS, g.status) : confBadge(g)}
        ${g.needs_checkin ? badge('Đến hạn check-in', 'orange') : g.next_checkin ? html`<span class="small muted">Check-in kế tiếp ${fmtDate(g.next_checkin)}</span>` : ''}</div>
      <div class="small muted mb">${g.owner_id === store.me.id ? 'Tôi phụ trách' : `Phụ trách: ${userName(g.owner_id)}`}${g.department_name ? `, ${g.department_name}` : ''}</div>
      ${g.krs.length ? html`<div>${g.krs.map(krLine)}</div>` : html`<div class="small muted">Chưa có kết quả then chốt</div>`}
    </div></div>`;
}

async function mainPage(el, ctx) {
  ctx.setTitle('Mục tiêu');
  const q = ctx.query;
  const m = await meta(true);
  loadCss('/css/m-goals.css');
  const tab = ['tree', 'dept', 'mine', 'score'].includes(q.tab) ? q.tab : 'tree';
  const periodId = Number(q.period) || m.current_period_id || null;
  const period = m.periods.find((p) => p.id === periodId);
  const data = periodId ? await api.get('/goals', { period_id: periodId }) : { rows: [] };
  const rows = data.rows;
  const link = (patch) => `#/goals${qs({ ...q, ...patch })}`;
  const text = unaccent(q.q || '').trim();
  const match = (g) => !text || unaccent(`${g.title} ${g.owner_name || ''} ${g.department_name || ''}`).includes(text);
  const byId = new Map(rows.map((g) => [g.id, g]));
  let body; let statRows = rows;

  if (tab === 'tree') {
    if (text) {
      statRows = rows.filter(match);
      body = statRows.length ? html`<div class="card">${treeHead()}${statRows.map((g) => goalRow({ ...g, children: [] }, 0, { note: g.parent_id && byId.get(g.parent_id) ? `căn chỉnh vào: ${byId.get(g.parent_id).title}` : '' }))}</div>`
        : html`<div class="card">${empty('Không có mục tiêu khớp từ khóa', 'target')}</div>`;
    } else {
      const roots = buildTree(rows);
      body = roots.length ? html`<div class="card">${treeHead()}${treeHtml(roots)}</div>`
        : html`<div class="card">${empty(period ? `Chưa có mục tiêu trong ${period.name}` : 'Chưa có kỳ mục tiêu', 'target')}</div>`;
    }
  } else if (tab === 'dept') {
    const dept = q.dept !== undefined ? q.dept : String((store.me.managedDeptIds || [])[0] || store.me.department_id || '');
    const depts = store.depts.filter((d) => (!dept || String(d.id) === dept) && rows.some((g) => g.department_id === d.id));
    statRows = rows.filter((g) => g.department_id && (!dept || String(g.department_id) === dept) && match(g));
    const sections = depts.map((d) => {
      const sub = statRows.filter((g) => g.department_id === d.id);
      if (!sub.length) return '';
      const ids = new Set(sub.map((g) => g.id));
      const notes = new Map(sub.filter((g) => g.parent_id && !ids.has(g.parent_id) && byId.get(g.parent_id)).map((g) => [g.id, `căn chỉnh vào: ${byId.get(g.parent_id).title}`]));
      const avg = sub.reduce((a, g) => a + (Number(g.progress) || 0), 0) / sub.length;
      return html`<section class="card mb"><div class="card-head">${icon('users', 'sm')}<h3>${d.name}</h3><span class="small muted">${sub.length} mục tiêu, tiến độ bình quân ${pct(avg)}</span></div>
        ${treeHead()}${treeHtml(buildTree(sub), 0, notes)}</section>`;
    });
    body = html`<div class="filters"><select data-dept aria-label="Chọn phòng"><option value="">Tất cả phòng</option>${store.depts.map((d) => html`<option value="${d.id}" ${String(d.id) === dept ? raw('selected') : ''}>${d.name}</option>`)}</select>
      <span class="small muted">Mục tiêu cấp phòng và mục tiêu cá nhân của nhân sự trong phòng. Mục tiêu cấp Ban xem ở thẻ Toàn Ban.</span></div>
      ${sections.filter(Boolean).length ? sections : html`<div class="card">${empty('Phòng chưa có mục tiêu trong kỳ này', 'target')}</div>`}`;
  } else if (tab === 'score') {
    const type = q.type === 'dept' ? 'dept' : 'personal';
    let sb = null;
    try { sb = periodId ? await api.get('/goals/scoreboard', { period_id: periodId, type }) : null; } catch (e) { sb = { rows: [], error: e.message }; }
    const srows = sb ? sb.rows.filter((x) => !text || unaccent(`${x.name} ${x.department_name || ''}`).includes(text)) : [];
    statRows = rows.filter((g) => g.level === (type === 'dept' ? 'dept' : 'personal'));
    body = html`<div class="filters"><div class="btn-group"><a class="btn sm ${type === 'personal' ? 'active' : ''}" href="${link({ type: 'personal' })}">Cá nhân</a><a class="btn sm ${type === 'dept' ? 'active' : ''}" href="${link({ type: 'dept' })}">Phòng</a></div>
      <span class="small muted">Điểm mục tiêu = tiến độ × điểm lãnh đạo đánh giá (%), bình quân theo trọng số. Mục tiêu chưa được đánh giá tạm tính ${sb && sb.unreviewed_score !== null ? `${sb.unreviewed_score}%` : 'không tính'}.</span>
      ${srows.length ? html`<button class="btn sm ml-auto" data-act="sbxlsx">${icon('download', 'sm')} Xuất Excel</button>` : ''}${m.perms.manage_periods ? html`<button class="btn sm ghost" data-act="sbcfg" title="Cấu hình">${icon('settings', 'sm')}</button>` : ''}</div>
      ${srows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th class="num">Hạng</th><th>${type === 'dept' ? 'Phòng' : 'Họ và tên'}</th>${type === 'dept' ? '' : html`<th>Phòng</th>`}<th class="num">Số mục tiêu</th><th class="num">Đã đánh giá</th><th>Tiến độ</th><th class="num">Điểm đánh giá bình quân</th><th class="num">Điểm</th></tr></thead>
        <tbody>${srows.map((x) => html`<tr class="clickable" data-sbrow="${x.key}"><td class="num"><b>${x.rank ?? '—'}</b></td><td>${type === 'dept' ? html`<b>${x.name}</b>` : userCell(x.key)}</td>${type === 'dept' ? '' : html`<td class="small">${x.department_name || ''}</td>`}
          <td class="num">${x.goal_count}</td><td class="num">${x.reviewed_count}</td><td style="min-width:150px"><div class="row">${progressBar(x.progress)}<span class="small">${pct(x.progress)}</span></div></td>
          <td class="num">${x.review_avg === null ? '—' : `${fmtNum(x.review_avg, 1)}%`}</td><td class="num"><b>${x.points === null ? '—' : fmtNum(x.points, 1)}</b>${x.provisional ? html`<div class="small muted">tạm tính</div>` : ''}</td></tr>
          <tr data-sbdet="${x.key}" hidden><td></td><td colspan="${type === 'dept' ? 6 : 7}"><div class="small">${x.goals.map((gg) => html`<div class="gx-line"><a href="#/goals/${gg.id}">${gg.title}</a><span>tiến độ ${pct(gg.progress)}, đánh giá ${gg.review_score === null || gg.review_score === undefined ? 'chưa có' : `${fmtNum(gg.review_score, 0)}%`}, điểm ${gg.points === null ? '—' : fmtNum(gg.points, 1)}</span></div>`)}</div></td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty(sb && sb.error ? sb.error : 'Chưa có mục tiêu để xếp hạng trong kỳ này', 'award')}</div>`}`;
  } else {
    statRows = rows.filter((g) => g.mine && match(g));
    body = statRows.length ? html`<div class="grid c2">${statRows.map(mineCard)}</div>`
      : html`<div class="card">${empty('Bạn chưa có mục tiêu hoặc kết quả then chốt nào trong kỳ này. Tạo mục tiêu cá nhân và căn chỉnh vào mục tiêu của phòng.', 'target')}</div>`;
  }

  el.innerHTML = String(html`${pageHead({
    title: 'Mục tiêu', sub: 'Mục tiêu và kết quả then chốt của Ban, các phòng và từng cá nhân; căn chỉnh từ trên xuống, tiến độ tự tính từ dưới lên',
    actions: html`${m.perms.manage_periods ? html`<a class="btn" href="#/goals/periods">${icon('calendar', 'sm')} Kỳ mục tiêu</a>` : ''}
      ${period ? html`<button class="btn" data-act="export">${icon('download', 'sm')} Xuất Excel</button>` : ''}
      ${period && period.status === 'open' && !period.tree_locked ? html`<button class="btn" data-act="import">${icon('upload', 'sm')} Nhập Excel</button>` : ''}
      ${period && period.tree_locked ? '' : html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Tạo mục tiêu</button>`}`,
  })}
    ${tabs([
      { key: 'tree', label: 'Toàn Ban', icon: 'layers', href: link({ tab: 'tree' }) },
      { key: 'dept', label: 'Theo phòng', icon: 'users', href: link({ tab: 'dept' }) },
      { key: 'mine', label: 'Mục tiêu của tôi', icon: 'user', href: link({ tab: 'mine' }), count: rows.filter((g) => g.mine).length },
      { key: 'score', label: 'Bảng điểm, xếp hạng', icon: 'award', href: link({ tab: 'score' }) },
    ], tab)}
    <div class="filters">
      <select data-period aria-label="Kỳ mục tiêu">${m.periods.map((p) => html`<option value="${p.id}" ${p.id === periodId ? raw('selected') : ''}>${p.name}${p.status === 'closed' ? ' (đã đóng)' : ''}</option>`)}</select>
      <input type="search" placeholder="Tìm mục tiêu, người phụ trách…" value="${q.q || ''}" data-q aria-label="Tìm mục tiêu">
      ${tab !== 'mine' ? html`<div class="ml-auto row"><button class="btn sm" data-all="0">Thu gọn tất cả</button><button class="btn sm" data-all="1">Mở rộng tất cả</button></div>` : ''}
    </div>
    ${period ? html`<div class="small muted mb">${period.name}: ${fmtDate(period.start_date)} đến ${fmtDate(period.end_date)}${period.status === 'closed' ? ', kỳ đã đóng (không thêm mục tiêu, không check-in)' : ''}</div>` : ''}
    ${period && period.tree_locked ? html`<div class="card card-body mb gx-lock">${icon('lock', 'sm')} Cây mục tiêu kỳ này đã khóa${period.locked_at ? ` từ ${fmtDateTime(period.locked_at)}` : ''}: không thêm, sửa, xóa mục tiêu và kết quả then chốt; vẫn check-in tiến độ và đánh giá.</div>` : ''}
    ${statsStrip(statRows)}
    ${body}`);

  const per = $('[data-period]', el);
  if (per) per.addEventListener('change', () => ctx.setQuery({ period: per.value }, { replace: true }));
  const qi = $('[data-q]', el);
  qi.addEventListener('change', () => ctx.setQuery({ q: qi.value.trim() }, { replace: true }));
  const dsel = $('[data-dept]', el);
  if (dsel) dsel.addEventListener('change', () => ctx.setQuery({ dept: dsel.value }, { replace: true }));
  const toggle = (b, open) => {
    const kids = $(`[data-kids="${b.dataset.toggle}"]`, el);
    if (!kids) return;
    kids.hidden = !open;
    b.setAttribute('aria-expanded', open ? 'true' : 'false');
    b.innerHTML = String(icon(open ? 'chevron-down' : 'chevron-right', 'sm'));
  };
  on(el, 'click', '[data-toggle]', (e, b) => toggle(b, b.getAttribute('aria-expanded') !== 'true'));
  on(el, 'click', '[data-all]', (e, b) => $$('[data-toggle]', el).forEach((t) => toggle(t, b.dataset.all === '1')));
  on(el, 'click', '[data-act=export]', () => download(`/api/goals/export${qs({ period_id: periodId })}`));
  on(el, 'click', '[data-act=import]', () => importDialog(period, () => ctx.setQuery({}, { replace: true })));
  on(el, 'click', '[data-act=sbxlsx]', () => download(`/api/goals/scoreboard${qs({ period_id: periodId, type: q.type === 'dept' ? 'dept' : 'personal', format: 'xlsx' })}`));
  on(el, 'click', '[data-sbrow]', (e, tr) => { const det = $(`[data-sbdet="${tr.dataset.sbrow}"]`, el); if (det && !e.target.closest('a')) det.hidden = !det.hidden; });
  on(el, 'click', '[data-act=sbcfg]', async () => {
    const cf = await api.get('/goals/ext/config');
    const r = await formModal({ title: 'Cấu hình bảng điểm mục tiêu', size: 'sm', values: { unreviewed_score: cf.unreviewed_score },
      intro: html`<div class="small muted">${cf.note}</div>`,
      fields: [{ name: 'unreviewed_score', label: 'Hệ số tạm tính khi chưa được đánh giá (%)', type: 'number', min: 0, max: 100, full: true, help: 'Để trống: mục tiêu chưa được đánh giá không tính vào bảng điểm' }],
      onSubmit: (v) => api.put('/goals/ext/config', { unreviewed_score: v.unreviewed_score }) });
    if (r) { toast('Đã lưu cấu hình', 'success'); ctx.setQuery({}, { replace: true }); }
  });
  on(el, 'click', '[data-act=new]', async () => {
    const r = await goalForm({ values: { period_id: period && period.status === 'open' ? period.id : m.current_period_id } });
    if (r && r.id) ctx.navigate(`/goals/${r.id}`);
  });
  on(el, 'click', '[data-checkin]', async (e, b) => {
    const g = rows.find((x) => String(x.id) === b.dataset.checkin);
    if (g && await checkinModal(g)) ctx.setQuery({}, { replace: true });
  });
}

// ------------------------------------------------------------------ Chi tiết mục tiêu
async function detailPage(el, ctx) {
  loadCss('/css/m-goals.css');
  const g = await api.get(`/goals/${ctx.params.id}`);
  ctx.setTitle(g.title);
  const p = g.perm;
  const reload = () => ctx.navigate(`/goals/${g.id}`);
  const open = g.period && g.period.status === 'open';
  const act = async (fn, msg) => { try { await fn(); if (msg) toast(msg, 'success'); reload(); } catch (e) { toastError(e); } };

  const krBlock = (k) => html`<div style="padding:14px 18px;border-bottom:1px solid var(--line)">
    <div class="row wrap" style="gap:8px">
      <div style="flex:1 1 280px;min-width:0"><div class="bold">${k.title}</div>
        <div class="small muted">${k.auto_tasks ? 'Tự tính theo công việc' : KIND[k.kind]}${k.weight !== 1 ? `, trọng số ${fmtNum(k.weight, 2)}` : ''}${k.due_date ? `, hạn ${fmtDate(k.due_date)}` : ''}${k.last_checkin_at ? `, cập nhật ${relTime(k.last_checkin_at)}` : ''}</div></div>
      <div style="flex:0 0 180px">${userCell(k.owner_id)}</div>
      <div class="row" style="flex:0 0 200px">${progressBar(k.progress, k.progress >= 100 ? 'green' : '')}<b class="small" style="min-width:42px;text-align:right">${pct(k.progress)}</b></div>
      <div class="row" style="gap:4px">
        ${k.can_update && !k.auto_tasks && p.checkin ? html`<button class="btn xs" data-krci="${k.id}">${icon('edit', 'sm')} Cập nhật</button>` : ''}
        ${p.edit || k.owner_id === store.me.id ? html`<button class="btn xs ghost" data-krmore="${k.id}" aria-label="Thao tác với kết quả then chốt">${icon('more', 'sm')}</button>` : ''}</div>
    </div>
    <div class="small" style="margin-top:4px">${krValueText(k)}</div>
    ${k.tasks.length ? html`<div class="files-list" style="margin-top:8px">${k.tasks.map((t) => html`<div class="file-row">${icon('check-square', 'sm')}
        ${t.can_view ? html`<a class="name" href="#/tasks/${t.id}">${t.title}</a>` : html`<span class="name muted">${t.title}</span>`}
        <span class="small muted nowrap">${userName(t.assignee_id)}${t.due_date ? `, hạn ${fmtDate(t.due_date)}` : ''}</span>
        ${statusBadge(TSTATUS, t.status)}${t.overdue ? badge('Quá hạn', 'red') : ''}
        ${p.edit || k.owner_id === store.me.id ? html`<button class="btn xs ghost" data-unlink="${k.id}:${t.id}" title="Gỡ liên kết" aria-label="Gỡ liên kết công việc">${icon('x', 'sm')}</button>` : ''}</div>`)}</div>` : ''}
  </div>`;

  const checkinItem = (c) => html`<div class="tl-item"><div><b>${c.user_name || 'Hệ thống'}</b> ${c.on_behalf_of ? html`check-in hộ <b>${c.on_behalf_name || ''}</b>` : 'check-in'} ${c.confidence ? statusBadge(CONF, c.confidence) : ''}
      <span class="small">tiến độ ${c.progress_before !== null && c.progress_before !== c.progress_after ? `từ ${pct(c.progress_before)} lên ${pct(c.progress_after)}` : pct(c.progress_after)}</span></div>
    ${c.values.length ? html`<div class="small">${c.values.map((v) => html`<div>${v.kr_title}: ${fmtVal(v.value_before, v)} thành <b>${fmtVal(v.value_after, v)}</b></div>`)}</div>` : ''}
    ${c.note ? html`<div class="pre small" style="margin-top:2px">${textToHtml(c.note)}</div>` : ''}
    <div class="tl-time">${fmtDateTime(c.created_at)}</div></div>`;

  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/goals">Mục tiêu</a> › <a href="#/goals?period=${g.period_id}">${g.period_name}</a>${g.ancestors.map((a) => html` › <a href="#/goals/${a.id}">${a.title}</a>`)}`,
    title: g.title,
    sub: html`${LEVEL[g.level][0]}${g.department_name ? `, ${g.department_name}` : ''}, phụ trách: ${g.owner_name || ''}`,
    actions: html`${p.checkin && g.status === 'active' ? html`<button class="btn primary" data-act="checkin">${icon('check', 'sm')} ${p.proxy_checkin ? 'Check-in hộ' : 'Check-in'}</button>` : ''}
      ${p.review ? html`<button class="btn" data-act="review">${icon('star', 'sm')} Đánh giá</button>` : ''}
      ${p.edit ? html`<button class="btn" data-act="kr">${icon('plus', 'sm')} Thêm kết quả then chốt</button>` : ''}
      <button class="btn ghost" data-act="more" aria-label="Thêm thao tác">${icon('more')}</button>`,
  })}
  ${g.tree_locked ? html`<div class="card card-body mb gx-lock">${icon('lock', 'sm')} Cây mục tiêu kỳ ${g.period_name} đã khóa: không sửa mục tiêu, kết quả then chốt; vẫn check-in và đánh giá.</div>` : ''}
  <div class="grid side"><div class="stack">
    <div class="card card-body">
      <div class="row wrap" style="gap:12px 20px;align-items:flex-end">
        <div><div class="small muted">Tiến độ</div><div style="font-family:var(--font-head);font-size:34px;line-height:1.1;color:var(--brand)">${pct(g.progress)}</div></div>
        <div style="flex:1 1 220px">${progressBar(g.progress, progressTone(g))}</div>
        <div class="row wrap" style="gap:6px">${statusBadge(GSTATUS, g.status)}${confBadge(g)}${g.needs_checkin ? badge('Đến hạn check-in', 'orange') : ''}</div>
      </div>
      <div class="small muted mt">${g.last_checkin_at ? `Check-in gần nhất ${fmtDateTime(g.last_checkin_at)}` : 'Chưa có lần check-in nào'}${g.next_checkin ? `, kỳ check-in kế tiếp ${fmtDate(g.next_checkin)} (${FREQ[g.checkin_freq].toLowerCase()})` : ''}.
        Tiến độ tính ${MODE_TEXT[g.progress_mode] || ''}, theo trọng số.</div>
      ${g.description ? html`<hr><div class="pre">${textToHtml(g.description)}</div>` : ''}
    </div>

    <div class="card"><div class="card-head">${icon('target', 'sm')}<h3>Kết quả then chốt (${g.krs.length})</h3>
      ${p.edit ? html`<div class="actions"><button class="btn sm" data-act="kr">${icon('plus', 'sm')} Thêm</button></div>` : ''}</div>
      ${g.krs.length ? g.krs.map(krBlock) : html`<div class="card-body small muted">Chưa có kết quả then chốt. Mỗi mục tiêu nên có 2 đến 5 kết quả đo được.</div>`}</div>

    <div class="card"><div class="card-head">${icon('git-merge', 'sm')}<h3>Mục tiêu con căn chỉnh vào (${g.children.length})</h3>
      ${p.add_child ? html`<div class="actions"><button class="btn sm" data-act="child">${icon('plus', 'sm')} Thêm mục tiêu con</button></div>` : ''}</div>
      <div class="card-body tight">${g.children.length ? html`<div class="list">${g.children.map((c) => html`<a class="list-item" href="#/goals/${c.id}">
          ${statusBadge(LEVEL, c.level)}<div class="grow"><div class="title">${c.title}</div><div class="small muted">${c.owner_name || ''}${c.department_name ? `, ${c.department_name}` : ''}${c.period_name !== g.period_name ? `, ${c.period_name}` : ''}${c.weight !== 1 ? `, trọng số ${fmtNum(c.weight, 2)}` : ''}</div></div>
          <div style="width:120px">${progressBar(c.progress, progressTone(c))}</div><b class="small" style="width:44px;text-align:right">${pct(c.progress)}</b>
          ${c.status !== 'active' ? statusBadge(GSTATUS, c.status) : confBadge(c)}</a>`)}</div>`
        : html`<div class="small muted" style="padding:10px 18px">Chưa có mục tiêu con. Mục tiêu phòng và cá nhân căn chỉnh vào đây sẽ được tính vào tiến độ.</div>`}</div></div>

    <div class="card"><div class="card-head">${icon('star', 'sm')}<h3>Lãnh đạo đánh giá</h3>${p.review ? html`<div class="actions"><button class="btn sm" data-act="review">${icon('edit', 'sm')} ${g.review ? 'Sửa đánh giá' : 'Đánh giá'}</button></div>` : ''}</div>
      <div class="card-body">${g.review ? html`<div class="row wrap"><b class="gx-score">${fmtNum(g.review.score, 0)}%</b><span>Điểm mục tiêu: <b>${fmtNum((Number(g.progress) || 0) * g.review.score / 100, 1)}</b> (tiến độ ${pct(g.progress)} × ${fmtNum(g.review.score, 0)}%)</span></div>
        ${g.review.comment ? html`<div class="pre small mt">${g.review.comment}</div>` : ''}<div class="small muted mt">${g.review.reviewer_name || ''}, ${fmtDateTime(g.review.updated_at)}</div>`
    : html`<div class="small muted">Chưa được lãnh đạo đánh giá. Điểm mục tiêu trên bảng xếp hạng bằng tiến độ nhân điểm đánh giá (%).</div>`}</div></div>

    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử check-in (${g.checkins.length})</h3></div>
      <div class="card-body" style="max-height:480px;overflow:auto">${g.checkins.length ? html`<div class="timeline">${g.checkins.map(checkinItem)}</div>` : empty('Chưa có lần check-in nào', 'clock')}</div></div>

    <div class="card card-body" data-comments></div>
  </div>
  <div class="stack">
    <div class="card card-body"><div class="detail-grid">
      <div class="k">Kỳ mục tiêu</div><div>${g.period_name}${g.period ? html`<div class="small muted">${fmtDate(g.period.start_date)} – ${fmtDate(g.period.end_date)}${open ? '' : ', đã đóng'}</div>` : ''}</div>
      <div class="k">Cấp</div><div>${statusBadge(LEVEL, g.level)}</div>
      ${g.department_name ? html`<div class="k">Phòng</div><div>${g.department_name}</div>` : ''}
      <div class="k">Người phụ trách</div><div>${userCell(g.owner_id)}</div>
      <div class="k">Người tạo</div><div>${g.creator_name || '—'}<div class="small muted">${relTime(g.created_at)}</div></div>
      <div class="k">Căn chỉnh vào</div><div>${g.ancestors.length ? html`<a href="#/goals/${g.ancestors[g.ancestors.length - 1].id}">${g.ancestors[g.ancestors.length - 1].title}</a>` : html`<span class="muted">Mục tiêu gốc</span>`}</div>
      <div class="k">Trọng số</div><div>${fmtNum(g.weight, 2)}</div>
      <div class="k">Nhắc check-in</div><div>${FREQ[g.checkin_freq] || ''}</div>
      <div class="k">Phạm vi xem</div><div>${VIS[g.visibility] || VIS.public}${(g.viewers || []).length ? html`<div class="small muted">Chia sẻ riêng: ${g.viewers.map((id) => userName(id)).filter(Boolean).join(', ')}</div>` : ''}</div>
    </div></div>
    <div class="card card-body" data-files></div>
  </div></div>`);

  mountComments($('[data-comments]', el), { entity: 'goal', entityId: g.id });
  mountAttachments($('[data-files]', el), { entity: 'goal', entityId: g.id, canUpload: p.checkin });

  on(el, 'click', '[data-act=checkin]', async () => { if (await checkinModal(g)) reload(); });
  on(el, 'click', '[data-act=review]', async () => {
    const r = await formModal({ title: `Đánh giá mục tiêu: ${g.title}`, size: 'sm', values: { score: g.review ? g.review.score : 100, comment: g.review ? g.review.comment : '' },
      intro: html`<div class="small muted">Điểm đánh giá (%) phản ánh chất lượng, hiệu quả kết quả đạt được; điểm mục tiêu = tiến độ (${pct(g.progress)}) × điểm đánh giá.</div>`,
      fields: [{ name: 'score', label: 'Điểm đánh giá (%)', type: 'number', min: 0, max: 100, step: 1, full: true, help: 'Để trống để bỏ đánh giá' }, { name: 'comment', label: 'Nhận xét', type: 'textarea', rows: 3 }],
      onSubmit: (v) => api.put(`/goals/${g.id}/review`, v) });
    if (r) { toast('Đã lưu đánh giá', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=kr]', async () => { if (await krForm(g)) reload(); });
  on(el, 'click', '[data-act=child]', async () => {
    const m = await meta();
    const lv = g.level === 'org' && (m.perms.create_dept_ids === 'all' || (m.perms.create_dept_ids || []).length) ? 'dept'
      : g.level === 'org' && m.perms.create_org ? 'org' : 'personal';
    const r = await goalForm({ values: { parent_id: g.id, period_id: open ? g.period_id : m.current_period_id, level: lv } });
    if (r && r.id) ctx.navigate(`/goals/${r.id}`);
  });
  on(el, 'click', '[data-krci]', async (e, b) => {
    const k = g.krs.find((x) => String(x.id) === b.dataset.krci);
    if (k && await krCheckinModal(g, k)) reload();
  });
  on(el, 'click', '[data-unlink]', async (e, b) => {
    const [kid, tid] = b.dataset.unlink.split(':');
    if (!(await confirmDialog('Gỡ liên kết công việc này khỏi kết quả then chốt? Công việc vẫn được giữ nguyên.', { okText: 'Gỡ liên kết' }))) return;
    act(() => api.del(`/goals/krs/${kid}/tasks/${tid}`), 'Đã gỡ liên kết');
  });
  on(el, 'click', '[data-krmore]', (e, b) => {
    const k = g.krs.find((x) => String(x.id) === b.dataset.krmore);
    if (!k) return;
    dropdownMenu(b, [
      p.edit ? { label: 'Sửa kết quả then chốt', icon: 'edit', onClick: async () => { if (await krForm(g, k)) reload(); } } : null,
      { label: 'Liên kết công việc có sẵn', icon: 'link', onClick: () => linkTasksModal(k, reload) },
      p.create_task ? { label: 'Giao việc mới cho kết quả này', icon: 'plus', onClick: async () => {
        try {
          const { openTaskForm } = await import('./tasks.js');
          const r = await openTaskForm({ title: 'Giao việc cho kết quả then chốt', values: { source_type: 'goal', source_id: g.id } });
          if (r && r.id) act(() => api.post(`/goals/krs/${k.id}/tasks`, { task_id: r.id }), 'Đã giao việc và liên kết với kết quả then chốt');
        } catch (err) { toastError(err); }
      } } : null,
      p.edit ? { sep: true } : null,
      p.edit ? { label: 'Xóa kết quả then chốt', icon: 'trash', danger: true, onClick: async () => {
        if (!(await confirmDialog(`Xóa kết quả then chốt "${k.title}"? Tiến độ mục tiêu sẽ được tính lại.`, { danger: true, okText: 'Xóa' }))) return;
        act(() => api.del(`/goals/krs/${k.id}`), 'Đã xóa');
      } } : null,
    ]);
  });
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    p.edit ? { label: 'Sửa mục tiêu', icon: 'edit', onClick: async () => { if (await goalForm({ goal: g })) reload(); } } : null,
    p.edit && g.status === 'active' ? { label: 'Đánh dấu đã hoàn thành', icon: 'check', onClick: () => act(() => api.put(`/goals/${g.id}`, { status: 'done' }), 'Đã đánh dấu hoàn thành') } : null,
    p.edit && g.status !== 'active' ? { label: 'Mở lại mục tiêu', icon: 'refresh', onClick: () => act(() => api.put(`/goals/${g.id}`, { status: 'active' }), 'Đã mở lại') } : null,
    p.edit && g.status === 'active' ? { label: 'Hủy mục tiêu', icon: 'x', danger: true, onClick: async () => {
      if (!(await confirmDialog('Hủy mục tiêu này? Mục tiêu đã hủy không được tính vào tiến độ mục tiêu cha.', { danger: true, okText: 'Hủy mục tiêu', cancelText: 'Không' }))) return;
      act(() => api.put(`/goals/${g.id}`, { status: 'cancelled' }), 'Đã hủy mục tiêu');
    } } : null,
    p.share ? { label: 'Chia sẻ riêng cho người khác xem', icon: 'users', onClick: async () => {
      const r = await formModal({ title: 'Chia sẻ riêng mục tiêu', size: 'sm', values: { user_ids: g.viewers || [] },
        intro: html`<div class="small muted">Áp dụng khi phạm vi xem là Nội bộ phòng hoặc Hạn chế: người được chọn xem được mục tiêu này.</div>`,
        fields: [{ name: 'user_ids', label: 'Người được xem', type: 'users' }], onSubmit: (v) => api.put(`/goals/${g.id}/viewers`, { user_ids: v.user_ids || [] }) });
      if (r) { toast('Đã lưu chia sẻ', 'success'); reload(); }
    } } : null,
    { label: 'Sao chép liên kết', icon: 'link', onClick: () => { navigator.clipboard.writeText(`${location.origin}/#/goals/${g.id}`); toast('Đã sao chép liên kết', 'success'); } },
    p.delete ? { sep: true } : null,
    p.delete ? { label: 'Xóa mục tiêu', icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog('Xóa mục tiêu này cùng các kết quả then chốt?', { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/goals/${g.id}`); toast('Đã xóa mục tiêu', 'success'); ctx.navigate('/goals'); } catch (err) { toastError(err); }
    } } : null,
  ]));
}

/** Nhập mục tiêu, kết quả then chốt từ Excel: tải mẫu, kiểm tra, ghi. */
function importDialog(period, done) {
  let fileId = null;
  const md = modal({ title: `Nhập mục tiêu, kết quả then chốt từ Excel: ${period.name}`, size: 'lg',
    body: html`<div class="small mb">Tải <a href="#" data-tpl>tệp mẫu</a> (có trang hướng dẫn), mỗi dòng là một mục tiêu hoặc một kết quả then chốt. Hệ thống kiểm tra quyền tạo theo cấp, người phụ trách, mục tiêu cha trước khi ghi.</div>
      <input type="file" accept=".xlsx" data-file><div data-out class="mt small"></div>`,
    footer: html`<button class="btn" data-close>Hủy</button><button class="btn primary" data-go disabled>Nhập vào kỳ</button>` });
  on(md.el, 'click', '[data-tpl]', (e) => { e.preventDefault(); download('/api/goals/import/template'); });
  $('[data-file]', md.el).addEventListener('change', async (e) => {
    const out = $('[data-out]', md.el); const f = e.target.files[0]; if (!f) return;
    try {
      out.textContent = 'Đang kiểm tra…';
      fileId = (await api.upload([f]))[0].id;
      const r = await api.post('/goals/import', { file_id: fileId, period_id: period.id, dry_run: true });
      out.innerHTML = String(r.errors.length ? html`<div class="text-danger">${r.errors.slice(0, 30).map((x) => html`<div>${x}</div>`)}</div>`
        : html`<div class="text-success">${icon('check', 'sm')} Hợp lệ: ${r.goals} mục tiêu, ${r.krs} kết quả then chốt</div>
          <div class="table-wrap mt"><table class="table"><thead><tr><th>Mã</th><th>Cấp</th><th>Mục tiêu</th><th>Phụ trách</th><th class="num">KR</th></tr></thead><tbody>${r.items.map((x) => html`<tr><td>${x.code}</td><td>${LEVEL[x.level][0]}</td><td>${x.title}</td><td>${x.owner}</td><td class="num">${x.krs}</td></tr>`)}</tbody></table></div>`);
      $('[data-go]', md.el).disabled = !!r.errors.length;
    } catch (err) { out.textContent = err.message; }
  });
  on(md.el, 'click', '[data-go]', async (e, btn) => {
    btn.disabled = true;
    try { const r = await api.post('/goals/import', { file_id: fileId, period_id: period.id }); md.close(); toast(`Đã nhập ${r.created_goals} mục tiêu, ${r.created_krs} kết quả then chốt`, 'success'); done(); } catch (err) { toastError(err); btn.disabled = false; }
  });
}

// ------------------------------------------------------------------ Kỳ mục tiêu
async function periodForm(p = null) {
  const y = new Date().getFullYear();
  const v = p ? { ...p } : { kind: 'quarter', year: y, quarter: Math.floor(new Date().getMonth() / 3) + 1, month: new Date().getMonth() + 1 };
  return formModal({
    title: p ? 'Sửa kỳ mục tiêu' : 'Tạo kỳ mục tiêu', size: 'sm', submitText: p ? 'Lưu' : 'Tạo kỳ', values: v,
    fields: [
      { name: 'kind', label: 'Loại kỳ', type: 'select', required: true, options: opts(PKIND), full: true },
      { name: 'year', label: 'Năm', type: 'number', required: true, min: 2000, max: 2100, full: true },
      { name: 'quarter', label: 'Quý', type: 'select', numeric: true, options: [1, 2, 3, 4].map((x) => ({ value: x, label: `Quý ${['I', 'II', 'III', 'IV'][x - 1]}` })), full: true },
      { name: 'month', label: 'Tháng', type: 'number', min: 1, max: 12, full: true },
      { name: 'name', label: 'Tên kỳ (để trống = tự đặt)', full: true },
      { name: 'start_date', label: 'Từ ngày (để trống = theo kỳ)', type: 'date' }, { name: 'end_date', label: 'Đến ngày', type: 'date' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ],
    onChange: (val, form) => { form.show('quarter', val.kind === 'quarter'); form.show('month', val.kind === 'month'); },
    onSubmit: async (data) => {
      for (const k of ['name', 'start_date', 'end_date', 'note']) if (!data[k]) delete data[k];
      if (data.kind !== 'quarter') delete data.quarter;
      if (data.kind !== 'month') delete data.month;
      const r = p ? await api.put(`/goals/periods/${p.id}`, data) : await api.post('/goals/periods', data);
      toast(p ? 'Đã lưu kỳ' : 'Đã tạo kỳ mục tiêu', 'success');
      return r;
    },
  });
}
async function periodsPage(el, ctx) {
  loadCss('/css/m-goals.css');
  ctx.setTitle('Kỳ mục tiêu');
  const m = await meta(true);
  const can = m.perms.manage_periods;
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/goals">Mục tiêu</a>`, title: 'Kỳ mục tiêu', sub: 'Năm, quý, tháng; kỳ đã đóng không thêm mục tiêu và không check-in',
    actions: can ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Tạo kỳ</button>` : '',
  })}
  ${m.periods.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Tên kỳ</th><th>Loại</th><th>Từ ngày</th><th>Đến ngày</th><th class="num">Số mục tiêu</th><th>Trạng thái</th><th></th></tr></thead>
    <tbody>${m.periods.map((p) => html`<tr><td><a class="bold" href="#/goals?period=${p.id}">${p.name}</a>${p.note ? html`<div class="small muted">${p.note}</div>` : ''}</td>
      <td>${PKIND[p.kind] || p.kind}</td><td>${fmtDate(p.start_date)}</td><td>${fmtDate(p.end_date)}</td><td class="num">${p.goal_count}</td>
      <td>${p.status === 'open' ? badge('Đang mở', 'green') : badge('Đã đóng', 'gray')}${p.tree_locked ? html` ${badge('Đã khóa cây', 'violet')}` : ''}${p.id === m.current_period_id ? html` ${badge('Kỳ hiện tại', 'blue')}` : ''}</td>
      <td class="nowrap">${can ? html`<button class="btn xs" data-edit="${p.id}" aria-label="Sửa kỳ ${p.name}">${icon('edit', 'sm')}</button> <button class="btn xs ghost" data-more="${p.id}" aria-label="Thao tác khác">${icon('more', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="card">${empty('Chưa có kỳ mục tiêu', 'calendar')}</div>`}`);
  const reload = () => ctx.setQuery({}, { replace: true });
  on(el, 'click', '[data-act=new]', async () => { if (await periodForm()) reload(); });
  on(el, 'click', '[data-edit]', async (e, b) => { const p = m.periods.find((x) => String(x.id) === b.dataset.edit); if (p && await periodForm(p)) reload(); });
  on(el, 'click', '[data-more]', (e, b) => {
    const p = m.periods.find((x) => String(x.id) === b.dataset.more);
    if (!p) return;
    dropdownMenu(b, [
      { label: p.status === 'open' ? 'Đóng kỳ' : 'Mở lại kỳ', icon: p.status === 'open' ? 'lock' : 'unlock', onClick: async () => {
        try { await api.post(`/goals/periods/${p.id}/status`, { status: p.status === 'open' ? 'closed' : 'open' }); toast(p.status === 'open' ? 'Đã đóng kỳ' : 'Đã mở lại kỳ', 'success'); reload(); } catch (err) { toastError(err); }
      } },
      { label: p.tree_locked ? 'Mở khóa cây mục tiêu' : 'Khóa cây mục tiêu', icon: p.tree_locked ? 'unlock' : 'lock', onClick: async () => {
        if (!(await confirmDialog(p.tree_locked ? `Mở khóa cây mục tiêu kỳ "${p.name}"? Người dùng được thêm, sửa mục tiêu và kết quả then chốt.` : `Khóa cây mục tiêu kỳ "${p.name}"? Không ai thêm, sửa, xóa được mục tiêu và kết quả then chốt; vẫn check-in tiến độ.`, { okText: p.tree_locked ? 'Mở khóa' : 'Khóa' }))) return;
        try { await api.post(`/goals/periods/${p.id}/lock`, { locked: !p.tree_locked }); toast(p.tree_locked ? 'Đã mở khóa' : 'Đã khóa cây mục tiêu', 'success'); reload(); } catch (err) { toastError(err); }
      } },
      { sep: true },
      { label: 'Xóa kỳ', icon: 'trash', danger: true, onClick: async () => {
        if (!(await confirmDialog(`Xóa kỳ "${p.name}"? Chỉ xóa được kỳ chưa có mục tiêu.`, { danger: true, okText: 'Xóa' }))) return;
        try { await api.del(`/goals/periods/${p.id}`); toast('Đã xóa kỳ', 'success'); reload(); } catch (err) { toastError(err); }
      } },
    ]);
  });
}

export default {
  routes: [
    { path: '/goals', render: mainPage },
    { path: '/goals/periods', render: periodsPage },
    { path: '/goals/:id', render: detailPage },
  ],
};
