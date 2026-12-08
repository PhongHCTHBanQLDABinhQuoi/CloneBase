// Giao diện module CÔNG VIỆC: việc của tôi, danh sách/Kanban/Gantt/Lịch tháng, chi tiết công việc, nhân bản, dự án và mốc dự án,
// báo cáo thống kê.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, avatar, avatars, userCell, badge, statusBadge, fmtDate, fmtDateTime, relTime, daysLeft, pageHead, tabs,
  empty, formModal, confirmDialog, promptDialog, toast, toastError, progressBar, textToHtml, download, qs, todayStr, addDays, dropdownMenu, fmtNum,
  ymd, fmtTime,
} from '../core/ui.js';
import { mountAttachments, mountComments, historyTimeline } from '../core/components.js';

export const STATUS = {
  todo: ['Chưa thực hiện', 'gray'], doing: ['Đang thực hiện', 'blue'], review: ['Chờ duyệt kết quả', 'violet'],
  done: ['Hoàn thành', 'green'], cancelled: ['Đã hủy', 'gray'],
};
export const PRIORITY = { low: ['Thấp', 'gray'], normal: ['Bình thường', 'blue'], high: ['Cao', 'orange'], urgent: ['Khẩn', 'red'] };
const PRIORITY_OPTS = Object.entries(PRIORITY).map(([value, [label]]) => ({ value, label }));

function dueLabel(t) {
  if (!t.due_date) return html`<span class="muted">Không thời hạn</span>`;
  const dl = daysLeft(t.due_date);
  const txt = fmtDateTime(t.due_date);
  if (t.overdue) return html`<span class="text-danger bold">${icon('alert', 'sm')} ${txt} (quá ${-dl || 0} ngày)</span>`;
  if (['todo', 'doing'].includes(t.status) && dl !== null && dl <= 1) return html`<span class="text-warning bold">${txt}</span>`;
  return html`<span>${txt}</span>`;
}
function taskStatus(t) { return t.overdue ? html`${statusBadge(STATUS, t.status)} ${badge('Quá hạn', 'red')}` : statusBadge(STATUS, t.status); }

/** Hộp thoại giao việc / sửa công việc — dùng được từ module khác: import { openTaskForm } from './tasks.js' */
export async function openTaskForm({ values = {}, task = null, title } = {}) {
  let projects = [];
  try { projects = (await api.get('/tasks/projects', { status: 'active' })); } catch (_) { /* bỏ qua */ }
  const v = task ? { ...task, due_date: task.due_date } : { priority: 'normal', start_date: todayStr(), require_approval: true, ...values };
  const fields = [
    { name: 'title', label: 'Tên công việc', required: true, full: true, placeholder: 'Nêu rõ nội dung công việc' },
    { name: 'assignee_id', label: 'Người chủ trì thực hiện', type: 'user', required: true, help: 'Mỗi việc giao cho MỘT người chủ trì, chịu trách nhiệm chính' },
    { name: 'priority', label: 'Mức độ ưu tiên', type: 'select', options: PRIORITY_OPTS, required: true },
    { name: 'start_date', label: 'Ngày bắt đầu', type: 'date' },
    { name: 'due_date', label: 'Hạn hoàn thành', type: 'datetime', help: 'Để trống giờ → hạn là 17:00 của ngày đó' },
    { name: 'collaborators', label: 'Người phối hợp', type: 'users' },
    { name: 'followers', label: 'Người theo dõi', type: 'users' },
    { name: 'expected_output', label: 'Sản phẩm đầu ra', full: true, placeholder: 'VD: Dự thảo Tờ trình; Báo cáo; Hồ sơ trình ký…' },
    { name: 'description', label: 'Mô tả, yêu cầu chi tiết', type: 'textarea', rows: 4 },
    projects.length ? { name: 'project_id', label: 'Thuộc dự án / nhóm công việc', type: 'select', numeric: true, options: projects.map((p) => ({ value: p.id, label: p.name })), placeholder: '— Không thuộc dự án —' } : null,
    !task ? { name: 'require_approval', label: 'Duyệt kết quả', type: 'checkbox', checkLabel: 'Người giao duyệt kết quả trước khi hoàn thành' } : null,
    !task ? { name: 'checklist', label: 'Các bước thực hiện (mỗi dòng một bước – không bắt buộc)', type: 'textarea', rows: 3 } : null,
    !task ? { name: 'file_ids', label: 'Tài liệu đính kèm', type: 'files' } : null,
  ].filter(Boolean);
  return formModal({
    title: title || (task ? 'Sửa công việc' : 'Giao việc'), size: 'lg', fields, values: v, submitText: task ? 'Lưu' : 'Giao việc',
    onSubmit: async (data) => {
      if (!task) {
        data.checklist = (data.checklist || '').split('\n').map((s) => s.trim()).filter(Boolean);
        data.require_approval = data.require_approval ? 1 : 0;
        const body = { ...values, ...data };
        const r = await api.post('/tasks', body);
        toast('Đã giao việc', 'success');
        return r;
      }
      await api.put(`/tasks/${task.id}`, data);
      toast('Đã lưu', 'success');
      return { id: task.id };
    },
  });
}

// ------------------------------------------------------------------ Danh sách
function taskRow(t) {
  return html`<tr class="clickable" data-tid="${t.id}">
    <td><div class="bold">${t.title}</div><div class="small muted">${t.project_name ? html`${icon('folder', 'sm')} ${t.project_name}, ` : ''}#${t.id}${t.sub_count ? `, ${t.sub_done}/${t.sub_count} việc con` : ''}${t.check_count ? `, ✓ ${t.check_done}/${t.check_count}` : ''}${t.comment_count ? html`, ${icon('message', 'sm')} ${t.comment_count}` : ''}</div></td>
    <td>${userCell(t.assignee_id)}${t.collaborator_ids.length ? html`<div class="mt0">${avatars(t.collaborator_ids, 4)}</div>` : ''}</td>
    <td class="small">${userCell(t.assigner_id)}</td>
    <td class="nowrap small">${dueLabel(t)}</td>
    <td>${statusBadge(PRIORITY, t.priority)}</td>
    <td style="min-width:110px">${progressBar(t.progress, t.status === 'done' ? 'green' : t.overdue ? 'red' : '')}<div class="small muted">${t.progress}%</div></td>
    <td>${taskStatus(t)}</td></tr>`;
}
function taskTable(rows) {
  if (!rows.length) return html`<div class="card">${empty('Không có công việc nào', 'check-square')}</div>`;
  return html`<div class="table-wrap"><table class="table"><thead><tr><th>Công việc</th><th>Chủ trì / Phối hợp</th><th>Người giao</th><th>Hạn hoàn thành</th><th>Ưu tiên</th><th>Tiến độ</th><th>Trạng thái</th></tr></thead>
    <tbody>${rows.map(taskRow)}</tbody></table></div>`;
}
function kcard(t) {
  return html`<div class="kcard ${t.overdue ? 'overdue' : ''}" draggable="true" data-tid="${t.id}"><div class="kt">${t.title}</div>
    <div class="km">${avatar(t.assignee_id, 'sm')}${t.due_date ? html`<span class="${t.overdue ? 'text-danger' : ''}">${icon('clock', 'sm')} ${fmtDate(t.due_date)}</span>` : ''}
    ${t.priority !== 'normal' ? statusBadge(PRIORITY, t.priority) : ''}${t.comment_count ? html`<span>${icon('message', 'sm')} ${t.comment_count}</span>` : ''}</div>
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
    if (body.status === 'review' || body.status === 'done') { toast('Hãy mở công việc và dùng “Báo cáo kết quả” / “Duyệt hoàn thành”', 'warning'); return; }
    try { await api.post(`/tasks/${dragId}/move`, body); onChanged(); } catch (err) { toastError(err); }
  });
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

function ganttToolbar(zoom, groupBy, { group = true } = {}) {
  return html`<div class="row wrap mb">
    <div class="btn-group" role="group" aria-label="Phóng to, thu nhỏ">${Object.entries(GZOOM).map(([k, z]) => html`<button class="btn sm ${zoom === k ? 'active' : ''}" data-gzoom="${k}" aria-pressed="${zoom === k ? 'true' : 'false'}">${z.label}</button>`)}</div>
    ${group ? html`<label class="row small" style="gap:6px">Nhóm theo <select data-ggroup style="width:auto;min-height:30px;padding:2px 8px">
      <option value="project" ${groupBy === 'project' ? raw('selected') : ''}>Dự án</option><option value="assignee" ${groupBy === 'assignee' ? raw('selected') : ''}>Người chủ trì</option></select></label>` : ''}
    <button class="btn sm" data-gtoday>${icon('clock', 'sm')} Hôm nay</button>
    <span class="small muted">Thanh từ ngày bắt đầu đến hạn hoàn thành, phần tô đậm là tiến độ. Bấm vào thanh để mở công việc.</span></div>`;
}

/**
 * Biểu đồ Gantt: rows = danh sách công việc (API /tasks), milestones = mốc dự án.
 * groupBy: 'project' | 'assignee'; zoom: 'week' | 'month' | 'quarter'.
 */
export function ganttView(rows, { milestones = [], groupBy = 'project', zoom = 'month' } = {}) {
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

  // ---- Thành phần
  const rowStyle = `display:flex;height:${ROW_H}px;border-bottom:1px solid var(--line)`;
  const labelStyle = `position:sticky;left:0;z-index:2;width:${LW}px;flex:none;background:var(--surface);border-right:1px solid var(--line);padding:0 10px;display:flex;align-items:center;gap:8px;min-width:0`;
  const laneStyle = `position:relative;width:${W}px;flex:none`;
  const bar = (it) => {
    const t = it.t;
    const tone = GTONE[t.overdue ? 'overdue' : t.status] || GTONE.todo;
    const x1 = cx(it.a); const x2 = cx(nextDay(it.b || it.a));
    if (x2 <= x1) return '';
    const w = Math.max(6, x2 - x1);
    const pct = t.status === 'done' ? 100 : (t.progress || 0);
    const st = (STATUS[t.status] || [t.status])[0];
    const tip = `${t.title}. ${st}${t.overdue ? ', quá hạn' : ''}. Bắt đầu ${fmtDate(ymd(it.a))}, ${it.b ? `hạn ${fmtDateTime(t.due_date)}` : 'không thời hạn'}. Tiến độ ${pct}%`;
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
    return x2 > x1 ? html`<span title="${g.label}: ${fmtDate(ymd(a))} – ${fmtDate(ymd(b))}" style="position:absolute;top:16px;height:6px;left:${x1}px;width:${x2 - x1}px;background:var(--ink-2);border-radius:3px"></span>` : '';
  };
  const groupRow = (g) => html`<div style="${rowStyle};background:var(--surface-2)"><div style="${labelStyle};background:var(--surface-2);font-weight:600">
      ${icon(g.key === 'ms' ? 'flag' : groupBy === 'assignee' ? 'user' : 'folder', 'sm')}<span class="ellipsis" title="${g.label}">${g.label}</span>
      ${g.items.length ? html`<span class="small muted" style="margin-left:auto;font-weight:400">${g.items.length} việc</span>` : ''}</div><div style="${laneStyle}">${summaryBar(g)}</div></div>`;
  const msRow = (label, ms) => html`<div style="${rowStyle}"><div style="${labelStyle}">${icon('flag', 'sm')}<span class="ellipsis small" title="${label}">${label}</span></div><div style="${laneStyle}">${ms.map(diamond)}</div></div>`;
  const msRows = (g) => {
    if (!g.ms.length) return '';
    if (g.key !== 'ms') return msRow('Mốc dự án', g.ms);
    const byP = new Map();
    g.ms.forEach((m) => { if (!byP.has(m.project_id)) byP.set(m.project_id, { name: m.project_name || 'Dự án', ms: [] }); byP.get(m.project_id).ms.push(m); });
    return [...byP.values()].map((x) => msRow(x.name, x.ms));
  };
  const taskRow = (it) => {
    const t = it.t;
    const sub = groupBy === 'assignee' ? (t.project_name || '') : (t.assignee_name || '');
    return html`<div style="${rowStyle}"><div style="${labelStyle}">${avatar(t.assignee_id, 'sm')}<div style="min-width:0;flex:1;line-height:1.25">
      <a href="#/tasks/${t.id}" class="ellipsis" style="display:block;color:var(--ink);font-size:14px" title="${t.title}">${t.title}</a>
      ${sub ? html`<div class="ellipsis" style="font-size:12px;color:var(--muted)">${sub}</div>` : ''}</div></div><div style="${laneStyle}">${bar(it)}</div></div>`;
  };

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
          ${list.map((g) => html`${groupRow(g)}${msRows(g)}${g.items.map(taskRow)}`)}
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
    </div></div>`;
}
/** Cuộn tới hôm nay, nút "Hôm nay". */
function bindGantt(el) {
  const sc = $('[data-gscroll]', el);
  const go = () => { if (sc) sc.scrollLeft = Math.max(0, Number(sc.dataset.todayX || 0) - 420); };
  if (sc) setTimeout(go, 0);
  on(el, 'click', '[data-gtoday]', go);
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
/** Bấm hình thoi / nút sửa mốc: quản lý dự án → sửa, người khác → xem thông tin. */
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
/** Lưới lịch tháng; moreLink(ngày) → đường dẫn danh sách việc của ngày đó. */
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

// ------------------------------------------------------------------ Nhân bản
async function cloneTask(t, ctx) {
  const r = await formModal({
    title: 'Nhân bản công việc', size: 'sm', submitText: 'Nhân bản',
    intro: html`<div class="small muted">Tạo công việc mới với cùng nội dung, người phối hợp, theo dõi và các bước thực hiện (bỏ đánh dấu hoàn thành). Hạn hoàn thành dời theo cùng số ngày với ngày bắt đầu mới.</div>`,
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
/** Sự kiện chung của Gantt (phóng to, nhóm, hôm nay, mốc) và lịch tháng (chuyển tháng). */
function bindViewExtras(el, ctx, { month, milestones = [] }) {
  const reload = () => ctx.setQuery({}, { replace: true });
  on(el, 'click', '[data-gzoom]', (e, b) => { localStorage.setItem('tasks.gzoom', b.dataset.gzoom); ctx.setQuery({ gzoom: b.dataset.gzoom }, { replace: true }); });
  const gg = $('[data-ggroup]', el);
  if (gg) gg.addEventListener('change', () => ctx.setQuery({ ggroup: gg.value }, { replace: true }));
  on(el, 'click', '[data-cal]', (e, b) => { const n = Number(b.dataset.cal); ctx.setQuery({ month: n === 0 ? '' : shiftMonth(month, n) }, { replace: true }); });
  bindGantt(el);
  bindMilestones(el, milestones, reload);
}

async function listPage(el, ctx) {
  ctx.setTitle('Công việc');
  const q = ctx.query;
  const scope = q.scope || 'mine';
  const view = q.view || localStorage.getItem('tasks.view') || 'list';
  const isManager = store.me.managedDeptIds.length > 0;
  const counts = await api.get('/tasks/counts');
  const scopes = [
    { key: 'mine', label: 'Tôi chủ trì', count: counts.mine }, { key: 'assigned', label: 'Tôi giao', count: counts.assigned },
    { key: 'collab', label: 'Tôi phối hợp', count: counts.collab }, { key: 'follow', label: 'Tôi theo dõi', count: counts.follow },
    isManager ? { key: 'dept', label: 'Phòng tôi quản lý', count: counts.dept } : null,
    store.can('tasks.view_all') ? { key: 'all', label: 'Toàn cơ quan' } : null,
  ].filter(Boolean);
  const month = monthOf(q);
  const cal = view === 'calendar' ? calendarRange(month) : null;
  const gzoom = GZOOM[q.gzoom] ? q.gzoom : (localStorage.getItem('tasks.gzoom') || 'month');
  const ggroup = q.ggroup === 'assignee' ? 'assignee' : 'project';
  const filter = {
    scope: scope === 'all' ? '' : scope, status: q.status ?? (view === 'calendar' ? '' : 'open'), q: q.q, overdue: q.overdue, priority: q.priority,
    assignee_id: q.assignee_id, department_id: q.department_id,
    due_from: cal ? cal.from : q.due_from, due_to: cal ? cal.to : q.due_to, done_from: q.done_from, done_to: q.done_to,
  };
  const [rows, allMs] = await Promise.all([
    api.get('/tasks', filter),
    view === 'gantt' ? api.get('/tasks/milestones').catch(() => []) : Promise.resolve([]),
  ]);
  const projectIds = new Set(rows.map((t) => t.project_id).filter(Boolean));
  const milestones = allMs.filter((m) => projectIds.has(m.project_id));
  const link = (patch) => `#/tasks${qs({ ...q, ...patch })}`;
  // Lọc theo khoảng hạn / khoảng hoàn thành (từ bảng điều hành, lịch tháng)
  const rangeNote = [
    !cal && (q.due_from || q.due_to) ? `hạn hoàn thành ${q.due_from ? `từ ${fmtDate(q.due_from)}` : ''} ${q.due_to ? `đến ${fmtDate(q.due_to)}` : ''}` : '',
    q.done_from || q.done_to ? `hoàn thành ${q.done_from ? `từ ${fmtDate(q.done_from)}` : ''} ${q.done_to ? `đến ${fmtDate(q.done_to)}` : ''}` : '',
  ].filter(Boolean).join(', ');
  const moreLink = (d) => { const base = { ...q, view: 'list', due_from: d, due_to: d, month: '' }; delete base.status; const s = qs(base); return `#/tasks${s}${s ? '&' : '?'}status=${encodeURIComponent(filter.status || '')}`; };
  let body;
  if (view === 'kanban') body = kanban(rows);
  else if (view === 'gantt') body = html`${ganttToolbar(gzoom, ggroup)}${ganttView(rows, { milestones, groupBy: ggroup, zoom: gzoom })}`;
  else if (view === 'calendar') body = html`${calendarToolbar(month)}${calendarView(rows, month, moreLink)}`;
  else body = taskTable(rows);
  el.innerHTML = String(html`${pageHead({
    title: 'Công việc', sub: 'Giao việc – theo dõi tiến độ – duyệt kết quả',
    actions: html`<a class="btn" href="#/tasks/projects">${icon('folder', 'sm')} Dự án</a><a class="btn" href="#/tasks/recurring">${icon('refresh', 'sm')} Việc lặp lại</a><a class="btn" href="#/tasks/report">${icon('bar-chart', 'sm')} Thống kê</a>
      ${store.can('tasks.create') ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Giao việc</button>` : ''}`,
  })}
    ${tabs(scopes.map((s) => ({ ...s, href: link({ scope: s.key }) })), scope)}
    <div class="filters">
      <input type="search" placeholder="Tìm công việc…" value="${q.q || ''}" data-f="q">
      <select data-f="status"><option value="open" ${filter.status === 'open' ? raw('selected') : ''}>Đang mở</option><option value="" ${filter.status === '' ? raw('selected') : ''}>Tất cả trạng thái</option>
        ${Object.entries(STATUS).map(([k, [l]]) => html`<option value="${k}" ${filter.status === k ? raw('selected') : ''}>${l}</option>`)}</select>
      <select data-f="priority"><option value="">Mọi mức ưu tiên</option>${PRIORITY_OPTS.map((o) => html`<option value="${o.value}" ${q.priority === o.value ? raw('selected') : ''}>${o.label}</option>`)}</select>
      ${scope === 'dept' || scope === 'all' ? html`<select data-f="department_id"><option value="">Mọi phòng</option>${store.depts.map((d) => html`<option value="${d.id}" ${String(d.id) === q.department_id ? raw('selected') : ''}>${d.name}</option>`)}</select>` : ''}
      <label class="check"><input type="checkbox" data-f="overdue" ${q.overdue === '1' ? raw('checked') : ''}> Chỉ việc quá hạn</label>
      <div class="ml-auto row"><span class="small muted">${rows.length} công việc</span>
        ${viewSwitch(view, ['list', 'kanban', 'gantt', 'calendar'])}
        <button class="btn sm" data-act="csv" title="Xuất Excel (CSV)">${icon('download', 'sm')}</button></div></div>
    ${rangeNote ? html`<div class="row small mb">${badge(`Đang lọc: ${rangeNote}`, 'blue')}<a href="${link({ due_from: '', due_to: '', done_from: '', done_to: '' })}">Bỏ lọc khoảng ngày</a></div>` : ''}
    <div data-body>${body}</div>`);
  const apply = () => {
    const patch = {};
    $$('[data-f]', el).forEach((i) => { patch[i.dataset.f] = i.type === 'checkbox' ? (i.checked ? '1' : '') : i.value; });
    ctx.setQuery(patch, { replace: true });
  };
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', apply));
  on(el, 'click', '[data-view]', (e, t) => { localStorage.setItem('tasks.view', t.dataset.view); ctx.setQuery({ view: t.dataset.view }, { replace: true }); });
  bindViewExtras(el, ctx, { month, milestones });
  on(el, 'click', '[data-tid]', (e, t) => ctx.navigate(`/tasks/${t.dataset.tid}`));
  on(el, 'click', '[data-act=csv]', () => download(`/api/tasks${qs({ ...filter, format: 'csv' })}`));
  bindKanban(el, () => ctx.setQuery({}, { replace: true }));
  const openNew = async () => { const r = await openTaskForm(); if (r && r.id) ctx.navigate(`/tasks/${r.id}`); };
  on(el, 'click', '[data-act=new]', openNew);
  if (q.new === '1') { history.replaceState(null, '', link({ new: '' })); openNew(); }
}

// ------------------------------------------------------------------ Chi tiết
async function detailPage(el, ctx) {
  const t = await api.get(`/tasks/${ctx.params.id}`);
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
    html`<button class="btn ghost" data-act="more">${icon('more')}</button>`,
  ];
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/tasks">Công việc</a>${t.project_id ? html` › <a href="#/tasks/projects/${t.project_id}">${t.project_name}</a>` : ''}${t.parent ? html` › <a href="#/tasks/${t.parent.id}">${t.parent.title}</a>` : ''}`,
    title: t.title, sub: html`#${t.id}, Giao bởi ${t.assigner_name}, ${relTime(t.created_at)}`, actions,
  })}
  ${pendingExt && p.manage ? html`<div class="card card-body mb" style="border-left:4px solid var(--warning)"><b>${pendingExt.requested_by_name}</b> đề nghị gia hạn đến <b>${fmtDateTime(pendingExt.new_due)}</b>: ${pendingExt.reason}
    <div class="row mt"><button class="btn sm success" data-ext="${pendingExt.id}" data-approve="1">Đồng ý gia hạn</button><button class="btn sm" data-ext="${pendingExt.id}" data-approve="0">Không đồng ý</button></div></div>` : ''}
  <div class="grid side"><div class="stack">
    <div class="card card-body">
      <div class="row wrap mb">${taskStatus(t)} ${statusBadge(PRIORITY, t.priority)} ${t.quality ? badge(`Chất lượng: ${t.quality === 'dat' ? 'Đạt' : 'Không đạt'}`, t.quality === 'dat' ? 'green' : 'red') : ''}
        ${t.on_time !== null ? badge(t.on_time ? 'Đúng hạn' : 'Trễ hạn', t.on_time ? 'green' : 'orange') : ''}</div>
      <div class="row mb">${progressBar(t.progress, t.status === 'done' ? 'green' : t.overdue ? 'red' : '')}<b>${t.progress}%</b></div>
      ${t.expected_output ? html`<div class="mb"><div class="small muted bold">Sản phẩm đầu ra</div><div>${t.expected_output}</div></div>` : ''}
      <div class="small muted bold">Mô tả, yêu cầu</div><div class="pre">${t.description ? textToHtml(t.description) : html`<span class="muted">Không có mô tả</span>`}</div>
      ${t.result ? html`<hr><div class="small muted bold">Báo cáo kết quả (${fmtDateTime(t.submitted_at)})</div><div class="pre">${textToHtml(t.result)}</div>
        ${t.quality_note ? html`<div class="mt small"><b>Nhận xét của người duyệt:</b> ${t.quality_note}</div>` : ''}` : ''}
    </div>
    <div class="card"><div class="card-head">${icon('check', 'sm')}<h3>Các bước thực hiện (${t.checklist.filter((c) => c.done).length}/${t.checklist.length})</h3></div>
      <div class="card-body">${t.checklist.map((c) => html`<div class="row" style="padding:3px 0"><label class="check"><input type="checkbox" data-chk="${c.id}" ${c.done ? raw('checked') : ''} ${p.collaborate ? '' : raw('disabled')}>
        <span style="${c.done ? 'text-decoration:line-through;color:var(--faint)' : ''}">${c.content}</span></label>${p.work ? html`<button class="btn xs ghost ml-auto" data-delchk="${c.id}">${icon('x', 'sm')}</button>` : ''}</div>`)}
        ${p.collaborate && open ? html`<div class="row mt"><input placeholder="Thêm bước…" data-newchk><button class="btn sm" data-act="addchk">Thêm</button></div>` : ''}</div></div>
    <div class="card"><div class="card-head">${icon('git-merge', 'sm')}<h3>Công việc con (${t.subtasks.length})</h3>${p.work && open ? html`<div class="actions"><button class="btn sm" data-act="sub">${icon('plus', 'sm')} Thêm việc con</button></div>` : ''}</div>
      <div class="card-body tight">${t.subtasks.length ? html`<div class="list">${t.subtasks.map((s) => html`<a class="list-item" href="#/tasks/${s.id}">${avatar(s.assignee_id, 'sm')}<div class="grow"><div class="title">${s.title}</div><div class="small muted">${s.assignee_name}, ${s.due_date ? fmtDateTime(s.due_date) : 'không hạn'}</div></div>${taskStatus(s)}</a>`)}</div>` : html`<div class="muted small" style="padding:8px 16px">Chưa có công việc con</div>`}</div></div>
    <div class="card card-body" data-comments></div>
  </div>
  <div class="stack">
    <div class="card card-body"><div class="detail-grid">
      <div class="k">Người giao</div><div>${userCell(t.assigner_id)}</div>
      <div class="k">Người chủ trì</div><div>${userCell(t.assignee_id)}</div>
      <div class="k">Phối hợp</div><div>${t.collaborators.length ? t.collaborators.map((u) => html`<div>${userCell(u)}</div>`) : html`<span class="muted">—</span>`}</div>
      <div class="k">Theo dõi</div><div>${t.followers.length ? avatars(t.followers, 8) : html`<span class="muted">—</span>`}</div>
      <div class="k">Phòng chủ trì</div><div>${t.department_name || '—'}</div>
      <div class="k">Ngày bắt đầu</div><div>${fmtDate(t.start_date) || '—'}</div>
      <div class="k">Hạn hoàn thành</div><div>${dueLabel(t)}${t.original_due_date && t.original_due_date !== t.due_date ? html`<div class="small muted">Hạn ban đầu: ${fmtDateTime(t.original_due_date)}</div>` : ''}</div>
      ${t.completed_at ? html`<div class="k">Hoàn thành lúc</div><div>${fmtDateTime(t.completed_at)}</div>` : ''}
      ${t.sections.length ? html`<div class="k">Nhóm việc</div><div><select data-section ${p.work ? '' : raw('disabled')}><option value="">—</option>${t.sections.map((s) => html`<option value="${s.id}" ${s.id === t.section_id ? raw('selected') : ''}>${s.name}</option>`)}</select></div>` : ''}
      ${t.source_type ? html`<div class="k">Nguồn</div><div>${sourceLink(t)}</div>` : ''}
    </div></div>
    <div class="card card-body" data-files></div>
    ${t.extensions.length ? html`<div class="card"><div class="card-head"><h3>Gia hạn</h3></div><div class="card-body">${t.extensions.map((x) => html`<div class="small mb">${badge(x.status === 'pending' ? 'Chờ duyệt' : x.status === 'approved' ? 'Đồng ý' : 'Không đồng ý', x.status === 'approved' ? 'green' : x.status === 'pending' ? 'orange' : 'red')}
      ${fmtDateTime(x.old_due)} → <b>${fmtDateTime(x.new_due)}</b><div class="muted">${x.requested_by_name}: ${x.reason}</div>${x.note ? html`<div class="muted">Ý kiến: ${x.note}</div>` : ''}</div>`)}</div></div>` : ''}
    <div class="card"><div class="card-head">${icon('clock', 'sm')}<h3>Lịch sử</h3></div><div class="card-body" style="max-height:420px;overflow:auto">${historyTimeline(t.history)}</div></div>
  </div></div>`);

  mountComments($('[data-comments]', el), { entity: 'task', entityId: t.id });
  mountAttachments($('[data-files]', el), { entity: 'task', entityId: t.id, canUpload: p.collaborate || p.manage });

  const act = async (fn, okMsg) => { try { await fn(); if (okMsg) toast(okMsg, 'success'); reload(); } catch (e) { toastError(e); } };
  on(el, 'click', '[data-act=start]', () => act(() => api.post(`/tasks/${t.id}/start`), 'Đã bắt đầu'));
  on(el, 'click', '[data-act=progress]', async () => {
    const r = await formModal({
      title: 'Cập nhật tiến độ', size: 'sm', values: { progress: t.progress },
      fields: [{ name: 'progress', label: 'Tiến độ (%)', type: 'number', min: 0, max: 100, required: true, full: true }, { name: 'note', label: 'Nội dung đã thực hiện', type: 'textarea', rows: 3 }],
      onSubmit: (v) => api.post(`/tasks/${t.id}/progress`, v),
    });
    if (r) { toast('Đã cập nhật', 'success'); reload(); }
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
    if (r) { toast(r.status === 'done' ? 'Đã hoàn thành' : 'Đã trình duyệt kết quả', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=approve]', async () => {
    const r = await formModal({
      title: 'Duyệt hoàn thành công việc', size: 'sm', values: { quality: 'dat' },
      fields: [{ name: 'quality', label: 'Đánh giá chất lượng sản phẩm', type: 'radio', options: [{ value: 'dat', label: 'Đạt yêu cầu' }, { value: 'khong_dat', label: 'Không đạt yêu cầu' }], required: true, full: true },
        { name: 'note', label: 'Nhận xét', type: 'textarea', rows: 3 }],
      intro: html`<div class="small muted">Kết quả đánh giá chất lượng được dùng làm căn cứ chấm điểm tiêu chí “Chất lượng” (QĐ 09/QĐ-BQLDA-HCTH).</div>`,
      onSubmit: (v) => api.post(`/tasks/${t.id}/approve`, v),
    });
    if (r) { toast('Đã duyệt hoàn thành', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=return]', async () => {
    const note = await promptDialog({ title: 'Trả lại kết quả', label: 'Lý do / yêu cầu bổ sung', multiline: true, required: true, okText: 'Trả lại' });
    if (note) act(() => api.post(`/tasks/${t.id}/return`, { note }), 'Đã trả lại');
  });
  on(el, 'click', '[data-ext]', async (e, b) => {
    const approve = b.dataset.approve === '1';
    const note = await promptDialog({ title: approve ? 'Đồng ý gia hạn' : 'Không đồng ý gia hạn', label: 'Ý kiến (không bắt buộc)', multiline: true });
    if (note === null) return;
    act(() => api.post(`/tasks/extensions/${b.dataset.ext}/decide`, { approve, note }), 'Đã xử lý đề nghị gia hạn');
  });
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    p.manage ? { label: 'Sửa công việc', icon: 'edit', onClick: async () => { if (await openTaskForm({ task: t })) reload(); } } : null,
    store.can('tasks.create') ? { label: 'Nhân bản công việc', icon: 'copy', onClick: () => cloneTask(t, ctx) } : null,
    isAssignee && open && !pendingExt ? { label: 'Đề nghị gia hạn', icon: 'clock', onClick: async () => {
      const r = await formModal({ title: 'Đề nghị gia hạn', size: 'sm', values: { new_due: t.due_date ? addDays(t.due_date, 3) : todayStr() },
        fields: [{ name: 'new_due', label: 'Hạn mới đề nghị', type: 'datetime', required: true, full: true }, { name: 'reason', label: 'Lý do', type: 'textarea', required: true, rows: 3 }],
        onSubmit: (v) => api.post(`/tasks/${t.id}/extensions`, v) });
      if (r) { toast('Đã gửi đề nghị gia hạn', 'success'); reload(); }
    } } : null,
    p.manage && open ? { label: 'Hủy công việc', icon: 'x', danger: true, onClick: async () => {
      const reason = await promptDialog({ title: 'Hủy công việc', label: 'Lý do hủy', required: true, multiline: true, okText: 'Hủy công việc' });
      if (reason) act(() => api.post(`/tasks/${t.id}/cancel`, { reason }), 'Đã hủy');
    } } : null,
    p.manage && ['done', 'cancelled'].includes(t.status) ? { label: 'Mở lại công việc', icon: 'refresh', onClick: () => act(() => api.post(`/tasks/${t.id}/reopen`), 'Đã mở lại') } : null,
    p.manage && t.status === 'done' ? { label: 'Trả lại (yêu cầu làm lại)', icon: 'undo', onClick: async () => {
      const note = await promptDialog({ title: 'Trả lại kết quả', label: 'Lý do', multiline: true, required: true });
      if (note) act(() => api.post(`/tasks/${t.id}/return`, { note }), 'Đã trả lại');
    } } : null,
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
  const map = { doc_incoming: ['Văn bản đến', '/docs/incoming/'], meeting: ['Cuộc họp', '/meetings/'], workflow: ['Quy trình', '/workflow/jobs/'], request: ['Đề xuất', '/requests/'], goal: ['Mục tiêu', '/goals/'], onboarding: ['Hội nhập – nghỉ việc', '/onboarding/'] };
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
async function projectsPage(el, ctx) {
  ctx.setTitle('Dự án / Nhóm công việc');
  const status = ctx.query.status || 'active';
  const rows = await api.get('/tasks/projects', { status });
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/tasks">Công việc</a>`, title: 'Dự án / Nhóm công việc', sub: 'Tổ chức công việc theo dự án, chuyên đề, kế hoạch',
    actions: store.can('tasks.project.create') ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Tạo dự án</button>` : '',
  })}${tabs([{ key: 'active', label: 'Đang thực hiện', href: '#/tasks/projects' }, { key: 'closed', label: 'Đã đóng', href: '#/tasks/projects?status=closed' }], status)}
    ${rows.length ? html`<div class="grid c3">${rows.map((p) => html`<a class="card card-body" href="#/tasks/projects/${p.id}" style="color:inherit;text-decoration:none">
      <div class="row mb"><span class="avatar" style="background:${/^#[0-9a-f]{3,8}$/i.test(p.color || '') ? p.color : 'var(--brand)'};border-radius:8px">${icon('folder', 'sm')}</span><div class="grow" style="min-width:0"><div class="bold ellipsis">${p.name}</div><div class="small muted">${p.department_name || ''}</div></div></div>
      <div class="row mb">${progressBar(p.task_count ? Math.round((p.done_count / p.task_count) * 100) : 0, 'green')}<span class="small nowrap">${p.done_count}/${p.task_count}</span></div>
      <div class="row small muted">${icon('users', 'sm')} ${p.member_count} thành viên${p.overdue_count ? html`, <span class="text-danger">${p.overdue_count} quá hạn</span>` : ''}<span class="ml-auto">${p.owner_name || ''}</span></div></a>`)}</div>`
    : html`<div class="card">${empty('Chưa có dự án', 'folder')}</div>`}`);
  on(el, 'click', '[data-act=new]', async () => {
    const r = await formModal({ title: 'Tạo dự án / nhóm công việc', size: 'lg', fields: await projectFields(), values: { visibility: 'members', owner_id: store.me.id, department_id: store.me.department_id },
      onSubmit: (v) => api.post('/tasks/projects', { ...v, sections: (v.sections_text || '').split('\n').map((s) => s.trim()).filter(Boolean) }) });
    if (r) ctx.navigate(`/tasks/projects/${r.id}`);
  });
}
async function projectPage(el, ctx) {
  const pid = ctx.params.id;
  const [p, rows] = await Promise.all([api.get(`/tasks/projects/${pid}`), api.get('/tasks', { project_id: pid, status: ctx.query.status || '' })]);
  ctx.setTitle(p.name);
  const q = ctx.query;
  const view = ['kanban', 'list', 'gantt', 'calendar'].includes(q.view) ? q.view : 'kanban';
  const top = rows.filter((t) => !t.parent_id);
  const ms = (p.milestones || []).map((m) => ({ ...m, project_name: p.name, can_manage: p.can_manage }));
  const month = monthOf(q);
  const gzoom = GZOOM[q.gzoom] ? q.gzoom : (localStorage.getItem('tasks.gzoom') || 'month');
  const ggroup = q.ggroup === 'assignee' ? 'assignee' : 'project';
  let body;
  if (view === 'kanban') body = kanban(top, p.sections);
  else if (view === 'gantt') body = html`${ganttToolbar(gzoom, ggroup)}${ganttView(top, { milestones: ms, groupBy: ggroup, zoom: gzoom })}`;
  else if (view === 'calendar') {
    const rg = calendarRange(month);
    const inMonth = top.filter((t) => t.due_date && t.due_date.slice(0, 10) >= rg.from && t.due_date.slice(0, 10) <= rg.to);
    body = html`${calendarToolbar(month)}${calendarView(inMonth, month, () => `#/tasks/projects/${p.id}?view=list`)}`;
  } else body = taskTable(top);
  const nextMs = ms.find((m) => m.status === 'pending' && m.date >= todayStr());
  const lateMs = ms.filter(msOverdue).length;
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/tasks">Công việc</a> › <a href="#/tasks/projects">Dự án</a>`, title: p.name,
    sub: html`${p.department_name || ''}${p.status === 'closed' ? html`, ${badge('Đã đóng', 'gray')}` : ''}, ${p.members.length} thành viên ${avatars(p.members.map((m) => m.user_id), 8)}`,
    actions: html`${viewSwitch(view, ['kanban', 'list', 'gantt', 'calendar'])}
      ${p.status === 'active' ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Thêm công việc</button>` : ''}
      ${p.can_manage ? html`<button class="btn ghost" data-act="more" aria-label="Thêm thao tác">${icon('more')}</button>` : ''}`,
  })}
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
  <div data-body>${body}</div>`);
  on(el, 'click', '[data-view]', (e, t) => ctx.setQuery({ view: t.dataset.view }, { replace: true }));
  on(el, 'click', '[data-tid]', (e, t) => ctx.navigate(`/tasks/${t.dataset.tid}`));
  bindKanban(el, () => ctx.setQuery({}, { replace: true }));
  bindViewExtras(el, ctx, { month, milestones: ms });
  const addMs = async (e) => { if (e) { e.preventDefault(); e.stopPropagation(); } if (await milestoneForm(p.id)) ctx.setQuery({}, { replace: true }); };
  on(el, 'click', '[data-act=ms-new]', addMs);
  on(el, 'click', '[data-act=new]', async () => { const r = await openTaskForm({ values: { project_id: p.id } }); if (r) ctx.setQuery({}, { replace: true }); });
  on(el, 'click', '[data-act=more]', (e, b) => dropdownMenu(b, [
    { label: 'Thêm mốc dự án', icon: 'flag', onClick: () => addMs() },
    { label: 'Sửa thông tin, thành viên', icon: 'edit', onClick: async () => {
      const vals = { ...p, members: p.members.filter((m) => m.role !== 'manager').map((m) => m.user_id), managers: p.members.filter((m) => m.role === 'manager').map((m) => m.user_id) };
      if (await formModal({ title: 'Sửa dự án', size: 'lg', fields: await projectFields(p), values: vals, onSubmit: (v) => api.put(`/tasks/projects/${p.id}`, v) })) ctx.setQuery({}, { replace: true });
    } },
    { label: 'Thêm nhóm việc', icon: 'plus', onClick: async () => { const name = await promptDialog({ title: 'Thêm nhóm việc', label: 'Tên nhóm việc / giai đoạn', required: true }); if (name) { await api.post(`/tasks/projects/${p.id}/sections`, { name }); ctx.setQuery({}, { replace: true }); } } },
    ...p.sections.map((s) => ({ label: `Đổi tên / xóa “${s.name}”`, icon: 'edit', onClick: async () => {
      const r = await formModal({ title: 'Nhóm việc', size: 'sm', fields: [{ name: 'name', label: 'Tên', required: true, full: true }], values: s, deleteText: 'Xóa nhóm', onDelete: () => api.del(`/tasks/sections/${s.id}`), onSubmit: (v) => api.put(`/tasks/sections/${s.id}`, v) });
      if (r) ctx.setQuery({}, { replace: true });
    } })),
    { sep: true },
    { label: p.status === 'active' ? 'Đóng dự án' : 'Mở lại dự án', icon: 'archive', onClick: async () => { await api.post(`/tasks/projects/${p.id}/status`, { status: p.status === 'active' ? 'closed' : 'active' }); ctx.setQuery({}, { replace: true }); } },
    { label: 'Xóa dự án', icon: 'trash', danger: true, onClick: async () => {
      if (!(await confirmDialog('Xóa dự án này?', { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/tasks/projects/${p.id}`); ctx.navigate('/tasks/projects'); } catch (err) { toastError(err); }
    } },
  ]));
}

// ------------------------------------------------------------------ Báo cáo thống kê
async function reportPage(el, ctx) {
  ctx.setTitle('Thống kê công việc');
  const d = new Date();
  const from = ctx.query.from || `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  const eom = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  const to = ctx.query.to || `${eom.getFullYear()}-${String(eom.getMonth() + 1).padStart(2, '0')}-${String(eom.getDate()).padStart(2, '0')}`;
  const dept = ctx.query.department_id || '';
  const data = await api.get('/tasks/report', { from, to, department_id: dept });
  const sum = (k) => data.rows.reduce((a, r) => a + (r[k] || 0), 0);
  const pct = (a, b) => (b ? `${fmtNum((a / b) * 100, 1)}%` : '—');
  el.innerHTML = String(html`${pageHead({ crumbs: html`<a href="#/tasks">Công việc</a>`, title: 'Thống kê kết quả thực hiện công việc', sub: 'Theo công việc có hạn hoàn thành trong kỳ — căn cứ chấm điểm Số lượng, Tiến độ, Chất lượng (QĐ 09)',
    actions: html`<button class="btn" data-act="csv">${icon('download', 'sm')} Xuất Excel (CSV)</button><button class="btn" data-act="print">${icon('printer', 'sm')} In</button>` })}
    <div class="filters"><label>Từ <input type="date" value="${from}" data-f="from"></label><label>Đến <input type="date" value="${to}" data-f="to"></label>
      <select data-f="department_id"><option value="">Tất cả phòng được xem</option>${store.depts.map((x) => html`<option value="${x.id}" ${String(x.id) === dept ? raw('selected') : ''}>${x.name}</option>`)}</select></div>
    <div class="grid c4 mb">
      <div class="card stat"><div class="ic">${icon('list')}</div><div><div class="val">${sum('total')}</div><div class="lbl">Tổng công việc trong kỳ</div></div></div>
      <div class="card stat tone-green"><div class="ic">${icon('check')}</div><div><div class="val">${pct(sum('completed'), sum('total'))}</div><div class="lbl">Tỷ lệ hoàn thành (${sum('completed')})</div></div></div>
      <div class="card stat tone-cyan"><div class="ic">${icon('clock')}</div><div><div class="val">${pct(sum('onTime'), sum('total'))}</div><div class="lbl">Tỷ lệ đúng hạn (${sum('onTime')})</div></div></div>
      <div class="card stat tone-red"><div class="ic">${icon('alert')}</div><div><div class="val">${sum('overdueOpen')}</div><div class="lbl">Quá hạn chưa hoàn thành</div></div></div></div>
    <div class="table-wrap"><table class="table"><thead><tr><th>Họ và tên</th><th>Phòng</th><th class="num">Tổng</th><th class="num">Hoàn thành</th><th class="num">Đúng hạn</th><th class="num">Vượt tiến độ</th><th class="num">Quá hạn</th><th class="num">CL đạt</th><th class="num">% Hoàn thành</th><th class="num">% Đúng hạn</th><th class="num">% Chất lượng</th></tr></thead>
    <tbody>${data.rows.map((r) => html`<tr class="clickable" data-uid="${r.id}"><td>${userCell(r.id)}</td><td class="small">${r.department_name || ''}</td><td class="num">${r.total}</td><td class="num">${r.completed}</td><td class="num">${r.onTime}</td><td class="num">${r.early}</td>
      <td class="num ${r.overdueOpen ? 'text-danger bold' : ''}">${r.overdueOpen}</td><td class="num">${r.qualityOk}</td><td class="num">${r.completionRate ?? '—'}</td><td class="num">${r.onTimeRate ?? '—'}</td><td class="num">${r.qualityRate ?? '—'}</td></tr>`)}</tbody></table></div>
    <p class="small muted mt">Ghi chú: “Đúng hạn” = báo cáo kết quả trước hoặc đúng hạn (sau gia hạn được duyệt). “Vượt tiến độ” = hoàn thành trước ngày hạn. “Chất lượng” theo đánh giá Đạt/Không đạt của người giao khi duyệt.</p>`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-act=csv]', () => download(`/api/tasks/report${qs({ from, to, department_id: dept, format: 'csv' })}`));
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-uid]', (e, t) => ctx.navigate(`/tasks?scope=all&assignee_id=${t.dataset.uid}&status=`));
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
    isNew ? { name: 'assignees', label: 'Người chủ trì (chọn nhiều người → mỗi người một việc lặp lại riêng)', type: 'users', required: true }
      : { name: 'assignee_id', label: 'Người chủ trì', type: 'user', required: true },
    { type: 'section', label: 'Chu kỳ' },
    { name: 'frequency', label: 'Lặp lại', type: 'select', options: FREQ_OPTS, required: true },
    { name: 'weekday', label: 'Thứ trong tuần (chu kỳ tuần)', type: 'select', numeric: true, options: WEEKDAY_OPTS },
    { name: 'day_of_month', label: 'Ngày bắt đầu trong kỳ (tháng/quý/năm)', type: 'number', min: 1, max: 31, help: 'VD: 1 = ngày 01 của tháng' },
    { name: 'month_of_year', label: 'Tháng (chu kỳ năm)', type: 'number', min: 1, max: 12 },
    { name: 'due_rule', label: 'Hạn hoàn thành', type: 'select', required: true, options: [{ value: 'period_end', label: 'Cuối kỳ (cuối tuần/tháng/quý/năm)' }, { value: 'days_after', label: 'Sau số ngày làm việc kể từ ngày bắt đầu' }] },
    { name: 'due_days', label: 'Số ngày làm việc', type: 'number', min: 1, max: 365 },
    { name: 'create_days_before', label: 'Tạo trước (ngày)', type: 'number', min: 0, max: 30, help: '0 = tạo đúng ngày bắt đầu kỳ' },
    { name: 'start_date', label: 'Áp dụng từ ngày', type: 'date' }, { name: 'end_date', label: 'Đến ngày (để trống = không thời hạn)', type: 'date' },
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
    title: isNew ? 'Tạo công việc lặp lại' : `Sửa công việc lặp lại`, size: 'lg', fields, values, submitText: isNew ? 'Tạo' : 'Lưu',
    intro: html`<div class="small muted">Hệ thống tự tạo công việc vào đầu mỗi kỳ (06:00), giao cho người chủ trì với hạn theo cấu hình — dùng cho phân công nhiệm vụ thường xuyên theo vị trí việc làm.</div>`,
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
      <td class="nowrap">${r.can_manage ? html`<button class="btn xs" data-edit="${r.id}">${icon('edit', 'sm')}</button> <button class="btn xs ghost" data-more="${r.id}">${icon('more', 'sm')}</button>` : ''}</td></tr>`)}</tbody></table></div>`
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
    { path: '/tasks/:id', render: detailPage },
  ],
};
