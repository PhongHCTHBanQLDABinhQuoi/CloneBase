// Giao diện module DỰ ÁN ĐẦU TƯ: danh mục dự án (quyết định chủ trương, phê duyệt, điều chỉnh, cơ cấu tổng mức đầu tư),
// hồ sơ pháp lý theo giai đoạn, gói thầu – kế hoạch và kết quả lựa chọn nhà thầu, danh mục nhà thầu và đánh giá,
// hợp đồng (phụ lục, bảo lãnh, tạm ứng, thanh toán, nghiệm thu, bảo hành), kế hoạch vốn và giải ngân (biểu đồ, cảnh báo),
// tiến độ, báo cáo (xuất Excel, in), cấu hình danh mục và mẫu báo cáo.
// Số tiền chỉ hiện khi máy chủ trả về (người được cấp quyền ipm.manage hoặc ipm.finance).
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, badge, fmtDate, fmtNum, pageHead, tabs, empty, modal, formModal, confirmDialog, toast, toastError,
  download, qs, todayStr, progressBar, loadCss, pager, debounce,
} from '../core/ui.js';
import { mountAttachments, mountComments, historyTimeline } from '../core/components.js';

// ------------------------------------------------------------------ Tiện ích chung
let metaCache = null;
async function meta(force = false) {
  if (!metaCache || force) metaCache = await api.get('/ipm/meta');
  return metaCache;
}
const css = () => loadCss('/css/m-ipm.css');
const P_COLOR = { active: 'blue', paused: 'orange', done: 'green', cancelled: 'gray' };
const PHASE_COLOR = { prepare: 'violet', execute: 'cyan', close: 'green' };
const LEGAL_COLOR = { todo: 'gray', doing: 'blue', done: 'green', na: 'gray' };
const PKG_COLOR = { planned: 'gray', selecting: 'orange', awarded: 'green', cancelled: 'gray' };
const CT_COLOR = { active: 'blue', accepted: 'green', liquidated: 'gray', terminated: 'red' };
const RATING_COLOR = { good: 'green', pass: 'blue', fail: 'red' };

const isNum = (v) => v !== null && v !== undefined && v !== '';
const money = (v) => (isNum(v) ? fmtNum(v) : '—');
const pctText = (v) => (isNum(v) ? `${fmtNum(v, 1)}%` : '—');
const opts = (list) => (list || []).map((x) => ({ value: x.code, label: x.name }));
const nameIn = (list, code) => { const it = (list || []).find((x) => x.code === code); return it ? it.name : (code || ''); };
const mapOpts = (obj) => Object.entries(obj || {}).map(([value, label]) => ({ value, label }));
const thisYear = () => new Date().getFullYear();
const yearList = () => { const y = thisYear(); return Array.from({ length: 10 }, (_, i) => y + 2 - i); };
const vnRange = (a, b) => [a, b].filter(Boolean).join('–');

function table(cols, rows, { rowAttr, emptyText = 'Chưa có dữ liệu', foot = '' } = {}) {
  if (!rows || !rows.length) return html`<div class="card">${empty(emptyText)}</div>`;
  return html`<div class="table-wrap"><table class="table"><thead><tr>${cols.map((c) => html`<th class="${c.cls || ''}">${c.label}</th>`)}</tr></thead>
    <tbody>${rows.map((r) => html`<tr ${rowAttr ? raw(rowAttr(r)) : ''}>${cols.map((c) => html`<td class="${c.cls || ''}">${c.render ? c.render(r) : (r[c.key] ?? '')}</td>`)}</tr>`)}</tbody>${foot}</table></div>`;
}
function slicePage(rows, page, size = 30) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(1, Number(page) || 1), pages);
  return { rows: rows.slice((p - 1) * size, p * size), page: p, size, total: rows.length };
}
const pagerIf = (pg) => (pg.total > pg.size ? pager(pg) : '');
function go(el, ctx) {
  on(el, 'click', 'tr[data-go]', (e, t) => { if (e.target.closest('button, a, input, select')) return; ctx.navigate(t.dataset.go); });
}
const actBtn = (act, id, label, ic, cls = '') => html`<button class="btn xs ghost ${cls}" data-act="${act}" data-id="${id}" title="${label}" aria-label="${label}">${icon(ic, 'sm')}</button>`;
async function confirmDel(what) { return confirmDialog(`Xóa ${what}? Thao tác này không hoàn tác trên giao diện.`, { danger: true, okText: 'Xóa', title: 'Xác nhận xóa' }); }

/** Danh sách dự án (dùng cho ô chọn), có bộ nhớ đệm trong một lần hiển thị. */
async function projectOptions() {
  const list = await api.get('/ipm/projects');
  return list.map((p) => ({ value: p.id, label: `${p.code}: ${p.name}` }));
}

function shell(m, active, { title = 'Dự án đầu tư', sub, actions = '', crumbs } = {}) {
  const t = [
    { key: 'projects', label: 'Dự án', href: '#/ipm', icon: 'layers' },
    { key: 'packages', label: 'Gói thầu', href: '#/ipm/packages', icon: 'clipboard' },
    { key: 'contracts', label: 'Hợp đồng', href: '#/ipm/contracts', icon: 'file-text' },
    { key: 'contractors', label: 'Nhà thầu', href: '#/ipm/contractors', icon: 'briefcase' },
    m.perms.finance ? { key: 'capital', label: 'Vốn và giải ngân', href: '#/ipm/capital', icon: 'bar-chart' } : null,
    { key: 'reports', label: 'Báo cáo', href: '#/ipm/reports', icon: 'printer' },
    { key: 'settings', label: 'Cấu hình', href: '#/ipm/settings', icon: 'settings' },
  ].filter(Boolean);
  return html`<div class="no-print">${pageHead({ title, sub: sub ?? 'Danh mục dự án, hồ sơ pháp lý, lựa chọn nhà thầu, hợp đồng, vốn và giải ngân, tiến độ thực hiện', actions, crumbs })}${tabs(t, active)}</div>`;
}
const noAccess = (el, e) => { el.innerHTML = String(html`${pageHead({ title: 'Dự án đầu tư' })}<div class="card">${empty(e && e.status === 403 ? 'Bạn chưa được cấp quyền xem module Dự án đầu tư' : (e && e.message) || 'Không tải được dữ liệu', 'lock')}</div>`); };

// ------------------------------------------------------------------ Biểu đồ giải ngân theo tháng (SVG, màu qua biến CSS)
function disbChart(ch, { title = 'Tỷ lệ giải ngân lũy kế so với kế hoạch vốn năm' } = {}) {
  if (!ch || !ch.plan) return html`<div class="muted small">Chưa có kế hoạch vốn năm ${ch ? ch.year : ''} để vẽ biểu đồ.</div>`;
  const W = 760; const H = 280; const L = 46; const R = 16; const T = 18; const B = 40;
  const months = ch.months;
  const monthPct = months.map((x) => (ch.plan ? (x.amount / ch.plan) * 100 : 0));
  const maxY = Math.max(100, ...months.map((x) => x.rate), ...months.map((x) => x.target), ...monthPct);
  const top = Math.ceil(maxY / 25) * 25;
  const cw = (W - L - R) / 12;
  const x = (i) => L + cw * i + cw / 2;
  const y = (p) => T + (H - T - B) * (1 - p / top);
  const grid = [];
  for (let g = 0; g <= top; g += 25) grid.push(g);
  const refIdx = ch.ref_month ? ch.ref_month - 1 : 11;
  const line = months.slice(0, refIdx + 1).map((mm, i) => `${x(i).toFixed(1)},${y(mm.rate).toFixed(1)}`).join(' ');
  const tline = months.map((mm, i) => `${x(i).toFixed(1)},${y(mm.target).toFixed(1)}`).join(' ');
  const svg = `<svg class="ipm-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}">
    ${grid.map((g) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(g).toFixed(1)}" y2="${y(g).toFixed(1)}"/><text class="axis" x="${L - 6}" y="${(y(g) + 4).toFixed(1)}" text-anchor="end">${g}%</text>`).join('')}
    ${months.map((mm, i) => `<rect class="bar" x="${(x(i) - cw * 0.3).toFixed(1)}" y="${y(monthPct[i]).toFixed(1)}" width="${(cw * 0.6).toFixed(1)}" height="${Math.max(0, y(0) - y(monthPct[i])).toFixed(1)}"><title>Tháng ${mm.m}: giải ngân ${fmtNum(mm.amount)} đồng (${fmtNum(monthPct[i], 1)}% kế hoạch)</title></rect>
      <text class="axis" x="${x(i).toFixed(1)}" y="${H - B + 18}" text-anchor="middle">T${mm.m}</text>`).join('')}
    <polyline class="target" points="${tline}"/>
    ${line ? `<polyline class="line" points="${line}"/>` : ''}
    ${months.slice(0, refIdx + 1).map((mm, i) => `<circle class="dot" cx="${x(i).toFixed(1)}" cy="${y(mm.rate).toFixed(1)}" r="3.5"><title>Lũy kế đến T${mm.m}: ${fmtNum(mm.rate, 1)}% (chỉ tiêu ${mm.target}%)</title></circle>`).join('')}
  </svg>`;
  return html`<div class="ipm-chart-wrap">${raw(svg)}
    <div class="ipm-legend small"><span><i class="lg-bar"></i> Giải ngân trong tháng (% kế hoạch)</span><span><i class="lg-line"></i> Tỷ lệ giải ngân lũy kế</span><span><i class="lg-target"></i> Chỉ tiêu lũy kế</span></div></div>`;
}
function monthTable(ch) {
  if (!ch || !ch.months) return '';
  return html`<details class="mt"><summary class="small muted">Số liệu theo tháng</summary>
    <div class="table-wrap mt"><table class="table"><thead><tr><th>Tháng</th><th class="num">Giải ngân trong tháng (đồng)</th><th class="num">Lũy kế (đồng)</th><th class="num">Tỷ lệ lũy kế</th><th class="num">Chỉ tiêu</th></tr></thead>
    <tbody>${ch.months.map((x) => html`<tr><td>Tháng ${x.m}</td><td class="num">${money(x.amount)}</td><td class="num">${money(x.cum)}</td><td class="num">${pctText(x.rate)}</td><td class="num">${x.target}%</td></tr>`)}</tbody></table></div></details>`;
}
const lateBadge = (o) => (o && o.late ? badge(`Chậm giải ngân (chỉ tiêu ${o.target}%)`, 'red') : '');

// =====================================================================================================
// BIỂU MẪU
// =====================================================================================================
async function projectForm(m, p = null) {
  const c = m.catalogs;
  let taskOpts = [];
  if (m.has_tasks && store.hasModule('tasks')) {
    try { taskOpts = (await api.get('/tasks/projects')).map((x) => ({ value: x.id, label: x.name })); } catch (_) { taskOpts = []; }
  }
  const qlct = store.depts.find((d) => d.code === 'QLCTXD');
  const fields = [
    { type: 'section', label: 'Thông tin chung' },
    { name: 'code', label: 'Mã dự án', required: true, placeholder: 'VD: DA-2026-01', maxlength: 40 },
    { name: 'group_code', label: 'Nhóm dự án', type: 'select', options: opts(c.groups) },
    { name: 'name', label: 'Tên dự án', required: true, full: true, maxlength: 500 },
    { name: 'work_type', label: 'Loại công trình', type: 'select', options: opts(c.work_types) },
    { name: 'work_level', label: 'Cấp công trình', type: 'select', options: opts(c.work_levels) },
    { name: 'location', label: 'Địa điểm xây dựng', full: true },
    { name: 'scale', label: 'Quy mô đầu tư', type: 'textarea', rows: 2 },
    { name: 'investor', label: 'Chủ đầu tư', placeholder: 'Để trống: Ban QLDA ĐTXD phường Bình Quới' },
    { name: 'decision_level', label: 'Cấp quyết định đầu tư', type: 'select', options: opts(c.decision_levels) },
    { name: 'funding_sources', label: 'Nguồn vốn', type: 'checks', options: opts(c.funding_sources) },
    { name: 'start_year', label: 'Năm bắt đầu thực hiện', type: 'number', min: 2000, max: 2100 },
    { name: 'end_year', label: 'Năm hoàn thành', type: 'number', min: 2000, max: 2100 },
    { type: 'section', label: 'Giai đoạn, phụ trách' },
    { name: 'phase', label: 'Giai đoạn', type: 'select', options: mapOpts(m.phases), required: true },
    { name: 'status', label: 'Trạng thái', type: 'select', options: mapOpts(m.statuses), required: true },
    { name: 'department_id', label: 'Phòng phụ trách', type: 'department' },
    { name: 'officer_id', label: 'Cán bộ phụ trách', type: 'user' },
    taskOpts.length ? { name: 'task_project_id', label: 'Liên kết dự án bên Công việc (tùy chọn)', type: 'select', options: taskOpts, numeric: true, full: true } : null,
    { name: 'description', label: 'Ghi chú', type: 'textarea', rows: 2 },
  ].filter(Boolean);
  const values = p ? { ...p } : { phase: 'prepare', status: 'active', department_id: qlct ? qlct.id : null, funding_sources: [] };
  return formModal({
    title: p ? `Sửa dự án ${p.code}` : 'Thêm dự án đầu tư', size: 'lg', fields, values, submitText: p ? 'Lưu' : 'Thêm dự án',
    onChange: (v, form) => {
      if (v.start_year && v.end_year && v.end_year < v.start_year) form.container.querySelector('[data-field=end_year] .err').textContent = 'Năm hoàn thành phải từ năm bắt đầu trở đi';
    },
    onSubmit: async (v) => {
      const body = { ...v };
      for (const k of ['group_code', 'work_type', 'work_level', 'decision_level', 'location', 'scale', 'description']) if (body[k] === null) body[k] = '';
      if (!body.investor) { if (p) body.investor = ''; else delete body.investor; }
      if (p) { await api.put(`/ipm/projects/${p.id}`, body); toast('Đã lưu dự án', 'success'); return { id: p.id }; }
      const r = await api.post('/ipm/projects', body);
      toast('Đã thêm dự án', 'success');
      return r;
    },
  });
}

function decisionForm(m, project, d = null) {
  const vals = m.perms.values;
  const fields = [
    { name: 'kind', label: 'Loại quyết định', type: 'select', options: mapOpts(m.decision_kinds), required: true },
    { name: 'number', label: 'Số quyết định', required: true, placeholder: 'VD: 1234/QĐ-UBND' },
    { name: 'date', label: 'Ngày quyết định', type: 'date', required: true },
    { name: 'authority', label: 'Cơ quan, người ban hành' },
    ...(vals ? [
      { type: 'section', label: 'Tổng mức đầu tư và cơ cấu (đồng)' },
      { name: 'total', label: 'Tổng mức đầu tư', type: 'number', min: 0, step: 1, help: 'Để trống: tự cộng các khoản chi phí bên dưới' },
      ...m.cost_fields.map((c) => ({ name: c.key, label: `Chi phí ${c.label.toLowerCase()}`, type: 'number', min: 0, step: 1 })),
    ] : []),
    { name: 'content', label: 'Nội dung chính, nội dung điều chỉnh', type: 'textarea', rows: 3 },
  ];
  return formModal({
    title: d ? `Sửa quyết định số ${d.number}` : `Thêm quyết định (dự án ${project.code})`, size: 'lg', fields,
    values: d || { kind: project.decisions && project.decisions.some((x) => x.kind === 'approve') ? 'adjust' : (project.decisions && project.decisions.length ? 'approve' : 'policy') },
    onSubmit: async (v) => {
      if (d) await api.put(`/ipm/decisions/${d.id}`, v); else await api.post(`/ipm/projects/${project.id}/decisions`, v);
      toast('Đã lưu quyết định', 'success');
    },
  });
}

function legalForm(m, projectId, l = null, phase = 'prepare') {
  return formModal({
    title: l ? 'Cập nhật hồ sơ pháp lý' : 'Thêm thủ tục, hồ sơ pháp lý', size: 'lg',
    fields: [
      { name: 'phase', label: 'Giai đoạn', type: 'select', options: mapOpts(m.phases), required: true },
      { name: 'status', label: 'Trạng thái', type: 'select', options: mapOpts(m.legal_status), required: true },
      { name: 'name', label: 'Tên thủ tục, hồ sơ', required: true, full: true },
      { name: 'basis', label: 'Căn cứ', full: true },
      { name: 'doc_no', label: 'Số văn bản' },
      { name: 'doc_date', label: 'Ngày văn bản', type: 'date' },
      { name: 'issuer', label: 'Cơ quan ban hành' },
      { name: 'due_date', label: 'Hạn hoàn thành', type: 'date' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ],
    values: l || { phase, status: 'todo' },
    onSubmit: async (v) => {
      if (l) await api.put(`/ipm/legal/${l.id}`, v); else await api.post(`/ipm/projects/${projectId}/legal`, v);
      toast('Đã lưu hồ sơ pháp lý', 'success');
    },
  });
}

async function packageForm(m, g = null, preset = {}) {
  const projects = await projectOptions();
  if (!projects.length) { toast('Chưa có dự án nào', 'warning'); return null; }
  const c = m.catalogs;
  return formModal({
    title: g ? `Sửa gói thầu` : 'Thêm gói thầu vào kế hoạch lựa chọn nhà thầu', size: 'lg',
    fields: [
      { name: 'project_id', label: 'Dự án', type: 'select', options: projects, numeric: true, required: true, full: true },
      { name: 'name', label: 'Tên gói thầu', required: true, full: true },
      { name: 'field', label: 'Lĩnh vực', type: 'select', options: opts(c.package_fields) },
      m.perms.values ? { name: 'price', label: 'Giá gói thầu (đồng)', type: 'number', min: 0, step: 1 } : null,
      { name: 'funding_source', label: 'Nguồn vốn', type: 'select', options: opts(c.funding_sources) },
      { name: 'selection_method', label: 'Hình thức lựa chọn nhà thầu', type: 'select', options: opts(c.selection_methods) },
      { name: 'procurement_mode', label: 'Phương thức lựa chọn nhà thầu', type: 'select', options: opts(c.procurement_modes) },
      { name: 'online', label: 'Lựa chọn nhà thầu qua mạng', type: 'checkbox', checkLabel: 'Có' },
      { name: 'org_time', label: 'Thời gian tổ chức lựa chọn nhà thầu', placeholder: 'VD: Quý I năm 2027' },
      { name: 'contract_type', label: 'Loại hợp đồng', type: 'select', options: opts(c.contract_types) },
      { name: 'duration', label: 'Thời gian thực hiện hợp đồng', placeholder: 'VD: 180 ngày' },
      { name: 'plan_decision_no', label: 'Số QĐ phê duyệt KHLCNT' },
      { name: 'plan_decision_date', label: 'Ngày QĐ phê duyệt KHLCNT', type: 'date' },
      { name: 'status', label: 'Trạng thái', type: 'select', options: mapOpts(m.package_status), required: true },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ].filter(Boolean),
    values: g || { status: 'planned', ...preset },
    onSubmit: async (v) => {
      const body = { ...v, online: !!v.online };
      if (g) { await api.put(`/ipm/packages/${g.id}`, body); toast('Đã lưu gói thầu', 'success'); return { id: g.id }; }
      const r = await api.post('/ipm/packages', body); toast('Đã thêm gói thầu', 'success'); return r;
    },
  });
}

async function resultForm(m, g) {
  const ks = await api.get('/ipm/contractors');
  if (!ks.length) { toast('Danh mục nhà thầu đang trống. Thêm nhà thầu ở thẻ Nhà thầu trước.', 'warning'); return null; }
  return formModal({
    title: `Kết quả lựa chọn nhà thầu: ${g.name}`, intro: html`<div class="small muted">Nhà thầu chưa có trong danh mục: thêm ở thẻ Nhà thầu rồi cập nhật kết quả.</div>`,
    fields: [
      { name: 'contractor_id', label: 'Nhà thầu trúng thầu', type: 'select', options: ks.map((k) => ({ value: k.id, label: `${k.name}${k.tax_code ? ` (MST ${k.tax_code})` : ''}` })), numeric: true, required: true, full: true },
      m.perms.values ? { name: 'award_price', label: 'Giá trúng thầu (đồng)', type: 'number', min: 0, step: 1 } : null,
      { name: 'award_decision_no', label: 'Số QĐ phê duyệt kết quả', required: true },
      { name: 'award_decision_date', label: 'Ngày quyết định', type: 'date', required: true },
    ].filter(Boolean),
    values: g,
    onSubmit: async (v) => { await api.put(`/ipm/packages/${g.id}/result`, v); toast('Đã cập nhật kết quả lựa chọn nhà thầu', 'success'); },
  });
}

function contractorForm(k = null) {
  return formModal({
    title: k ? `Sửa nhà thầu` : 'Thêm nhà thầu', size: 'lg',
    fields: [
      { name: 'name', label: 'Tên nhà thầu', required: true, full: true },
      { name: 'tax_code', label: 'Mã số thuế', placeholder: '10 hoặc 13 chữ số' },
      { name: 'phone', label: 'Điện thoại' },
      { name: 'address', label: 'Địa chỉ', full: true },
      { name: 'representative', label: 'Người đại diện theo pháp luật' },
      { name: 'rep_title', label: 'Chức vụ' },
      { name: 'email', label: 'Thư điện tử', type: 'email' },
      { name: 'note', label: 'Ghi chú (năng lực, lĩnh vực…)', type: 'textarea', rows: 2 },
    ],
    values: k || {},
    onSubmit: async (v) => {
      if (k) { await api.put(`/ipm/contractors/${k.id}`, v); toast('Đã lưu nhà thầu', 'success'); return { id: k.id }; }
      const r = await api.post('/ipm/contractors', v); toast('Đã thêm nhà thầu', 'success'); return r;
    },
  });
}

async function contractForm(m, ct = null, preset = {}) {
  const [projects, pkgs, ks] = await Promise.all([projectOptions(), api.get('/ipm/packages'), api.get('/ipm/contractors')]);
  if (!projects.length) { toast('Chưa có dự án nào', 'warning'); return null; }
  if (!ks.length) { toast('Danh mục nhà thầu đang trống. Thêm nhà thầu ở thẻ Nhà thầu trước.', 'warning'); return null; }
  const pkgOpts = pkgs.map((g) => ({ value: g.id, label: `${g.name} (${g.project_code})`, project_id: g.project_id }));
  return formModal({
    title: ct ? `Sửa hợp đồng số ${ct.number}` : 'Thêm hợp đồng', size: 'lg',
    fields: [
      { name: 'project_id', label: 'Dự án', type: 'select', options: projects, numeric: true, required: true, full: true },
      { name: 'package_id', label: 'Gói thầu', type: 'select', options: pkgOpts, numeric: true, full: true, placeholder: '— Không gắn gói thầu —' },
      { name: 'contractor_id', label: 'Nhà thầu', type: 'select', options: ks.map((k) => ({ value: k.id, label: k.name })), numeric: true, required: true, full: true },
      { name: 'number', label: 'Số hợp đồng', required: true },
      { name: 'sign_date', label: 'Ngày ký', type: 'date', required: true },
      { name: 'name', label: 'Tên, nội dung hợp đồng', full: true },
      m.perms.values ? { name: 'value', label: 'Giá trị hợp đồng (đồng)', type: 'number', min: 0, step: 1 } : null,
      { name: 'contract_type', label: 'Loại hợp đồng', type: 'select', options: opts(m.catalogs.contract_types) },
      { name: 'start_date', label: 'Ngày bắt đầu thực hiện', type: 'date' },
      { name: 'end_date', label: 'Ngày kết thúc thực hiện', type: 'date' },
      { name: 'status', label: 'Trạng thái', type: 'select', options: mapOpts(m.contract_status), required: true },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ].filter(Boolean),
    values: ct || { status: 'active', ...preset },
    onChange: (v, form) => {
      // Gói thầu: chỉ hiện các gói của dự án đã chọn
      const sel = form.container.querySelector('select[name=package_id]');
      if (!sel) return;
      for (const o of sel.options) { if (!o.value) continue; const g = pkgOpts.find((x) => String(x.value) === o.value); o.hidden = !!(v.project_id && g && g.project_id !== v.project_id); }
      if (sel.value && sel.selectedOptions[0] && sel.selectedOptions[0].hidden) sel.value = '';
    },
    onSubmit: async (v) => {
      if (ct) { await api.put(`/ipm/contracts/${ct.id}`, v); toast('Đã lưu hợp đồng', 'success'); return { id: ct.id }; }
      const r = await api.post('/ipm/contracts', v); toast('Đã thêm hợp đồng', 'success'); return r;
    },
  });
}

function planForm(m, projects, x = null, preset = {}) {
  return formModal({
    title: x ? 'Sửa kế hoạch vốn' : 'Thêm kế hoạch vốn năm', size: 'lg',
    fields: [
      { name: 'project_id', label: 'Dự án', type: 'select', options: projects, numeric: true, required: true, full: true },
      { name: 'year', label: 'Năm kế hoạch', type: 'number', min: 2000, max: 2100, required: true },
      { name: 'funding_source', label: 'Nguồn vốn', type: 'select', options: opts(m.catalogs.funding_sources), required: true },
      { name: 'kind', label: 'Loại', type: 'select', options: mapOpts(m.plan_kinds), required: true },
      { name: 'amount', label: 'Số vốn (đồng)', type: 'number', step: 1, required: true, help: 'Điều chỉnh giảm: nhập số âm' },
      { name: 'decision_no', label: 'Số quyết định giao vốn' },
      { name: 'decision_date', label: 'Ngày quyết định', type: 'date' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ],
    values: x || { year: thisYear(), kind: 'initial', ...preset },
    onSubmit: async (v) => {
      if (x) await api.put(`/ipm/capital/plans/${x.id}`, v); else await api.post('/ipm/capital/plans', v);
      toast('Đã lưu kế hoạch vốn', 'success');
    },
  });
}

async function disbForm(m, x = null, preset = {}) {
  const [projects, cts] = await Promise.all([projectOptions(), api.get('/ipm/contracts')]);
  if (!projects.length) { toast('Chưa có dự án nào', 'warning'); return null; }
  const ctOpts = cts.map((c) => ({ value: c.id, label: `HĐ ${c.number}, ${c.contractor_name || ''} (${c.project_code})`, project_id: c.project_id }));
  return formModal({
    title: x ? 'Sửa lần giải ngân' : 'Ghi nhận giải ngân', size: 'lg',
    fields: [
      { name: 'project_id', label: 'Dự án', type: 'select', options: projects, numeric: true, required: true, full: true },
      { name: 'kind', label: 'Loại', type: 'select', options: mapOpts(m.disb_kinds), required: true },
      { name: 'contract_id', label: 'Hợp đồng', type: 'select', options: ctOpts, numeric: true, full: true, placeholder: '— Không gắn hợp đồng —', help: 'Bắt buộc với tạm ứng, thanh toán' },
      { name: 'pay_date', label: 'Ngày giải ngân', type: 'date', required: true },
      { name: 'plan_year', label: 'Thuộc kế hoạch vốn năm', type: 'number', min: 2000, max: 2100, help: 'Để trống: theo năm của ngày giải ngân' },
      { name: 'amount', label: 'Số tiền giải ngân (đồng)', type: 'number', min: 1, step: 1, required: true },
      { name: 'advance_recovered', label: 'Thu hồi tạm ứng trong lần thanh toán (đồng)', type: 'number', min: 0, step: 1 },
      { name: 'funding_source', label: 'Nguồn vốn', type: 'select', options: opts(m.catalogs.funding_sources) },
      { name: 'voucher_no', label: 'Số chứng từ (giấy rút vốn, ủy nhiệm chi…)' },
      { name: 'content', label: 'Nội dung', type: 'textarea', rows: 2, full: true },
    ],
    values: x || { kind: 'payment', pay_date: todayStr(), ...preset },
    onChange: (v, form) => {
      form.show('advance_recovered', v.kind === 'payment');
      const sel = form.container.querySelector('select[name=contract_id]');
      if (sel) {
        for (const o of sel.options) { if (!o.value) continue; const c = ctOpts.find((y) => String(y.value) === o.value); o.hidden = !!(v.project_id && c && c.project_id !== v.project_id); }
        if (sel.value && sel.selectedOptions[0] && sel.selectedOptions[0].hidden) sel.value = '';
      }
    },
    onSubmit: async (v) => {
      const body = { ...v };
      if (body.kind !== 'payment') body.advance_recovered = 0;
      if (x) await api.put(`/ipm/disbursements/${x.id}`, body); else await api.post('/ipm/disbursements', body);
      toast('Đã lưu giải ngân', 'success');
    },
  });
}

function guaranteeForm(m, contractId, g = null) {
  return formModal({
    title: g ? 'Sửa bảo lãnh' : 'Thêm bảo lãnh', size: 'lg',
    fields: [
      { name: 'kind', label: 'Loại bảo lãnh', type: 'select', options: mapOpts(m.guarantee_kinds), required: true },
      { name: 'bank', label: 'Ngân hàng, tổ chức bảo lãnh', required: true },
      { name: 'number', label: 'Số thư bảo lãnh' },
      { name: 'value', label: 'Giá trị bảo lãnh (đồng)', type: 'number', min: 0, step: 1 },
      { name: 'issue_date', label: 'Ngày phát hành', type: 'date' },
      { name: 'expiry_date', label: 'Hiệu lực đến ngày', type: 'date', required: true },
      { name: 'status', label: 'Trạng thái', type: 'select', options: mapOpts(m.guarantee_status), required: true },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ],
    values: g || { kind: 'performance', status: 'active' },
    onSubmit: async (v) => {
      if (g) await api.put(`/ipm/guarantees/${g.id}`, v); else await api.post(`/ipm/contracts/${contractId}/guarantees`, v);
      toast('Đã lưu bảo lãnh', 'success');
    },
  });
}

function filesModal(entity, id, title, canUpload, onClose) {
  const mm = modal({ title, size: 'lg', body: html`<div data-files></div>`, footer: html`<button class="btn" data-close>Đóng</button>`, onClose });
  mountAttachments($('[data-files]', mm.el), { entity, entityId: id, canUpload });
}

// =====================================================================================================
// DANH MỤC DỰ ÁN
// =====================================================================================================
async function projectsPage(el, ctx) {
  css();
  ctx.setTitle('Dự án đầu tư');
  let m;
  try { m = await meta(); } catch (e) { noAccess(el, e); return; }
  const q = ctx.query;
  const year = Number(q.year) || thisYear();
  const rows = await api.get('/ipm/projects', { q: q.q, phase: q.phase, status: q.status || 'open', group: q.group, source: q.source, mine: q.mine, year });
  const pg = slicePage(rows, q.page, 30);
  const fin = m.perms.finance;
  const byPhase = (ph) => rows.filter((p) => p.phase === ph).length;
  const planSum = rows.reduce((t, p) => t + (p.year_plan || 0), 0);
  const disbSum = rows.reduce((t, p) => t + (p.year_disbursed || 0), 0);
  const cols = [
    { label: 'Mã', render: (p) => html`<b>${p.code}</b>` },
    { label: 'Tên dự án', render: (p) => html`<div class="ipm-name">${p.name}</div><div class="small muted">${[p.location, p.group_name].filter(Boolean).join(', ')}</div>` },
    { label: 'Giai đoạn', render: (p) => badge(p.phase_name, PHASE_COLOR[p.phase]) },
    { label: 'Trạng thái', render: (p) => badge(p.status_name, P_COLOR[p.status]) },
    m.perms.values ? { label: 'Tổng mức đầu tư (đồng)', cls: 'num', render: (p) => money(p.total) } : null,
    { label: 'Khối lượng', render: (p) => html`<div class="ipm-prog">${progressBar(p.progress_pct)}<span class="small">${fmtNum(p.progress_pct, 1)}%</span></div>` },
    fin ? { label: `Giải ngân năm ${year}`, cls: 'num', render: (p) => (p.year_plan ? html`<div>${pctText(p.rate)}</div>${p.late ? badge('Chậm', 'red') : ''}` : html`<span class="muted small">Chưa giao vốn</span>`) } : null,
    { label: 'Phụ trách', render: (p) => html`<span class="small">${p.officer_name || '—'}</span>` },
  ].filter(Boolean);
  el.innerHTML = String(html`${shell(m, 'projects', { actions: m.perms.manage ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Thêm dự án</button>` : '' })}
    <div class="grid c4 mb">
      <div class="card stat"><span class="val">${rows.length}</span><span class="lbl">Dự án theo bộ lọc</span></div>
      <div class="card stat"><span class="val">${byPhase('prepare')}</span><span class="lbl">Chuẩn bị dự án</span></div>
      <div class="card stat"><span class="val">${byPhase('execute')}</span><span class="lbl">Thực hiện dự án</span></div>
      ${fin ? html`<a class="card stat ${rows.some((p) => p.late) ? 'tone-orange' : ''}" href="#/ipm/capital?year=${year}"><span class="val">${planSum ? pctText(Math.round((disbSum / planSum) * 1000) / 10) : '—'}</span><span class="lbl">Giải ngân năm ${year}: ${money(disbSum)} / ${money(planSum)} đồng</span></a>`
    : html`<div class="card stat"><span class="val">${byPhase('close')}</span><span class="lbl">Kết thúc xây dựng</span></div>`}
    </div>
    <div class="filters ipm-filters">
      <input type="search" placeholder="Tìm mã, tên dự án, địa điểm" value="${q.q || ''}" data-f="q" aria-label="Tìm dự án">
      <select data-f="phase" aria-label="Giai đoạn"><option value="">Mọi giai đoạn</option>${mapOpts(m.phases).map((o) => html`<option value="${o.value}" ${q.phase === o.value ? raw('selected') : ''}>${o.label}</option>`)}</select>
      <select data-f="status" aria-label="Trạng thái"><option value="open" ${!q.status || q.status === 'open' ? raw('selected') : ''}>Đang triển khai, tạm dừng</option><option value="all" ${q.status === 'all' ? raw('selected') : ''}>Mọi trạng thái</option>${mapOpts(m.statuses).map((o) => html`<option value="${o.value}" ${q.status === o.value ? raw('selected') : ''}>${o.label}</option>`)}</select>
      <select data-f="group" aria-label="Nhóm dự án"><option value="">Mọi nhóm</option>${opts(m.catalogs.groups).map((o) => html`<option value="${o.value}" ${q.group === o.value ? raw('selected') : ''}>${o.label}</option>`)}</select>
      <select data-f="source" aria-label="Nguồn vốn"><option value="">Mọi nguồn vốn</option>${opts(m.catalogs.funding_sources).map((o) => html`<option value="${o.value}" ${q.source === o.value ? raw('selected') : ''}>${o.label}</option>`)}</select>
      ${fin ? html`<select data-f="year" aria-label="Năm giải ngân">${yearList().map((y) => html`<option value="${y}" ${y === year ? raw('selected') : ''}>Năm ${y}</option>`)}</select>` : ''}
      <label class="check"><input type="checkbox" data-f="mine" ${q.mine === '1' ? raw('checked') : ''}> Tôi phụ trách</label>
    </div>
    ${table(cols, pg.rows, { rowAttr: (p) => `class="clickable" data-go="/ipm/projects/${Number(p.id)}"`, emptyText: rows.length ? '' : 'Chưa có dự án phù hợp bộ lọc' })}
    ${pagerIf(pg)}`);
  go(el, ctx);
  const setQ = (patch) => ctx.setQuery({ ...patch, page: null });
  on(el, 'input', '[data-f=q]', debounce((e, t) => setQ({ q: (t || e.target).value }), 400));
  on(el, 'change', 'select[data-f]', (e, t) => setQ({ [t.dataset.f]: t.value === 'all' && t.dataset.f === 'status' ? 'all' : t.value }));
  on(el, 'change', '[data-f=mine]', (e, t) => setQ({ mine: t.checked ? '1' : null }));
  on(el, 'click', '[data-page]', (e, t) => ctx.setQuery({ page: t.dataset.page }));
  on(el, 'click', '[data-act=new]', async () => { const r = await projectForm(m); if (r && r.id) ctx.navigate(`/ipm/projects/${r.id}`); });
}

// =====================================================================================================
// CHI TIẾT DỰ ÁN
// =====================================================================================================
async function projectPage(el, ctx) {
  css();
  let m;
  try { m = await meta(); } catch (e) { noAccess(el, e); return; }
  const id = Number(ctx.params.id);
  const tab = ctx.query.tab || 'info';
  let p;
  try { p = await api.get(`/ipm/projects/${id}`); } catch (e) { el.innerHTML = String(html`${shell(m, 'projects')}<div class="card">${empty(e.message, 'alert')}</div>`); return; }
  ctx.setTitle(`Dự án ${p.code}`);
  const perms = p.perms;
  const tabItems = [
    { key: 'info', label: 'Thông tin chung', href: `#/ipm/projects/${id}` },
    { key: 'decisions', label: 'Quyết định', href: `#/ipm/projects/${id}?tab=decisions`, count: p.decisions.length },
    { key: 'legal', label: 'Hồ sơ pháp lý', href: `#/ipm/projects/${id}?tab=legal`, count: p.counts.legal ? `${p.counts.legal_done}/${p.counts.legal}` : null },
    { key: 'packages', label: 'Gói thầu', href: `#/ipm/projects/${id}?tab=packages`, count: p.counts.packages },
    { key: 'contracts', label: 'Hợp đồng', href: `#/ipm/projects/${id}?tab=contracts`, count: p.counts.contracts },
    perms.finance ? { key: 'finance', label: 'Vốn và giải ngân', href: `#/ipm/projects/${id}?tab=finance` } : null,
    { key: 'progress', label: 'Tiến độ', href: `#/ipm/projects/${id}?tab=progress` },
    p.gpmb ? { key: 'gpmb', label: 'Giải phóng mặt bằng', href: `#/ipm/projects/${id}?tab=gpmb` } : null,
  ].filter(Boolean);
  const head = html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/ipm">Dự án đầu tư</a> › ${p.code}`, title: p.name,
    sub: html`${badge(p.phase_name, PHASE_COLOR[p.phase])} ${badge(p.status_name, P_COLOR[p.status])} ${p.officer_name ? html`<span class="small muted">Phụ trách: ${p.officer_name}</span>` : ''}`,
    actions: perms.manage ? html`<button class="btn" data-act="edit">${icon('edit', 'sm')} Sửa</button><button class="btn danger" data-act="delete">${icon('trash', 'sm')} Xóa</button>` : '',
  })}${tabs(tabItems, tab)}</div>`;
  el.innerHTML = String(html`${head}<div data-tab></div>`);
  const box = $('[data-tab]', el);
  const reload = () => ctx.navigate(`/ipm/projects/${id}${tab !== 'info' ? `?tab=${tab}` : ''}`);
  on(el, 'click', '[data-act=edit]', async () => { const r = await projectForm(m, p); if (r) reload(); });
  on(el, 'click', '[data-act=delete]', async () => {
    if (!(await confirmDel(`dự án ${p.code}`))) return;
    try { await api.del(`/ipm/projects/${id}`); toast('Đã xóa dự án', 'success'); ctx.navigate('/ipm'); } catch (e) { toastError(e); }
  });
  const renderers = { info: infoTab, decisions: decisionsTab, legal: legalTab, packages: packagesTab, contracts: contractsTab, finance: financeTab, progress: progressTab, gpmb: gpmbTab };
  const fn = renderers[tab] || infoTab;
  await fn(box, { m, p, ctx, reload });
}

async function infoTab(box, { m, p }) {
  const row = (k, v) => html`<div class="k">${k}</div><div>${v || html`<span class="muted">—</span>`}</div>`;
  const cur = p.decisions.filter((d) => d.kind !== 'policy').slice(-1)[0];
  box.innerHTML = String(html`<div class="grid side">
    <div class="stack">
      <div class="card"><div class="card-head">${icon('layers')}<h3>Thông tin dự án</h3></div><div class="card-body"><div class="detail-grid">
        ${row('Mã dự án', p.code)}${row('Nhóm dự án', p.group_name)}${row('Loại công trình', p.work_type_name)}${row('Cấp công trình', p.work_level_name)}
        ${row('Địa điểm', p.location)}${row('Quy mô', p.scale ? html`<span class="pre">${p.scale}</span>` : '')}${row('Chủ đầu tư', p.investor)}
        ${row('Cấp quyết định đầu tư', p.decision_level_name)}
        ${row('QĐ chủ trương đầu tư', p.policy_no ? `${p.policy_no}, ngày ${fmtDate(p.policy_date)}` : '')}
        ${row('QĐ phê duyệt hiện hành', cur ? `${cur.number}, ngày ${fmtDate(cur.date)}${p.adjust_count ? ` (đã điều chỉnh ${p.adjust_count} lần)` : ''}` : '')}
        ${row('Nguồn vốn', p.sources_text)}${row('Thời gian thực hiện', vnRange(p.start_year, p.end_year))}
        ${row('Phòng phụ trách', p.department_name)}${row('Cán bộ phụ trách', p.officer_name)}
        ${row('Dự án bên Công việc', !p.task_project ? '' : p.task_project.name
    ? html`<a href="#/tasks/projects/${p.task_project.id}">${p.task_project.name}</a>`
    : html`<span class="muted">Đã liên kết (bạn không có quyền xem dự án này bên Công việc)</span>`)}
        ${row('Ghi chú', p.description ? html`<span class="pre">${p.description}</span>` : '')}
      </div></div></div>
      ${p.values_hidden ? '' : html`<div class="card"><div class="card-head">${icon('pie-chart')}<h3>Tổng mức đầu tư và cơ cấu</h3></div><div class="card-body">
        ${isNum(p.total) ? html`<div class="ipm-total"><span class="val">${money(p.total)}</span> <span class="muted">đồng</span></div>
          ${p.costs ? html`<div class="mt">${m.cost_fields.map((c) => { const v = p.costs[c.key]; const share = p.total && v ? Math.round((v / p.total) * 1000) / 10 : 0; return html`<div class="bar-row"><span>${c.label}</span>${progressBar(share)}<span class="num small">${money(v)}</span></div>`; })}</div>` : ''}`
    : html`<div class="muted">Chưa nhập quyết định phê duyệt có tổng mức đầu tư.</div>`}</div></div>`}
      <div class="card"><div class="card-body" data-files></div></div>
      <div class="card"><div class="card-body" data-comments></div></div>
    </div>
    <div class="stack">
      <div class="card"><div class="card-head">${icon('activity')}<h3>Tóm tắt</h3></div><div class="card-body tight"><div class="list">
        <a class="list-item" href="#/ipm/projects/${p.id}?tab=legal"><span class="grow">Hồ sơ pháp lý hoàn thành</span><b>${p.counts.legal_done}/${p.counts.legal}</b>${p.counts.legal_overdue ? badge(`${p.counts.legal_overdue} quá hạn`, 'red') : ''}</a>
        <a class="list-item" href="#/ipm/projects/${p.id}?tab=packages"><span class="grow">Gói thầu</span><b>${p.counts.packages}</b></a>
        <a class="list-item" href="#/ipm/projects/${p.id}?tab=contracts"><span class="grow">Hợp đồng</span><b>${p.counts.contracts}</b></a>
        <a class="list-item" href="#/ipm/projects/${p.id}?tab=progress"><span class="grow">Khối lượng hoàn thành</span><b>${fmtNum(p.progress_pct, 1)}%</b></a>
        ${p.finance ? html`<a class="list-item" href="#/ipm/projects/${p.id}?tab=finance"><span class="grow">Giải ngân năm ${p.finance.year}</span><b>${p.finance.plan ? pctText(p.finance.rate) : '—'}</b>${p.finance.late ? badge('Chậm', 'red') : ''}</a>
          <div class="list-item"><span class="grow small muted">Lũy kế giải ngân từ khởi công</span><b class="small">${money(p.finance.cumulative)} đồng</b></div>` : ''}
        ${p.gpmb ? html`<a class="list-item" href="#/ipm/projects/${p.id}?tab=gpmb"><span class="grow">Hồ sơ GPMB đã bàn giao mặt bằng</span><b>${p.gpmb.handed}/${p.gpmb.total}</b></a>` : ''}
      </div></div></div>
    </div></div>`);
  mountAttachments($('[data-files]', box), { entity: 'ipm_project', entityId: p.id, canUpload: m.perms.manage, title: 'Tài liệu dự án' });
  mountComments($('[data-comments]', box), { entity: 'ipm_project', entityId: p.id });
}

async function decisionsTab(box, { m, p, reload }) {
  const can = p.perms.manage;
  const cols = [
    { label: 'Loại', render: (d) => badge(d.kind_name, d.kind === 'policy' ? 'violet' : d.kind === 'approve' ? 'blue' : 'orange') },
    { label: 'Số quyết định', render: (d) => html`<b>${d.number}</b>` },
    { label: 'Ngày', render: (d) => fmtDate(d.date) },
    { label: 'Cơ quan ban hành', key: 'authority' },
    p.values_hidden ? null : { label: 'Tổng mức đầu tư (đồng)', cls: 'num', render: (d) => money(d.total) },
    { label: 'Nội dung', render: (d) => html`<span class="small pre">${d.content || ''}</span>` },
    can ? { label: '', cls: 'nowrap', render: (d) => html`${actBtn('edit-dec', d.id, 'Sửa', 'edit')}${actBtn('del-dec', d.id, 'Xóa', 'trash')}` } : null,
  ].filter(Boolean);
  box.innerHTML = String(html`<div class="row between mb"><div class="small muted">Quyết định chủ trương đầu tư, phê duyệt dự án và các lần điều chỉnh (tổng mức hiện hành lấy theo quyết định phê duyệt/điều chỉnh mới nhất).</div>
    ${can ? html`<button class="btn primary" data-act="add-dec">${icon('plus', 'sm')} Thêm quyết định</button>` : ''}</div>
    ${table(cols, p.decisions, { emptyText: 'Chưa có quyết định nào' })}`);
  on(box, 'click', '[data-act=add-dec]', async () => { if (await decisionForm(m, p)) reload(); });
  on(box, 'click', '[data-act=edit-dec]', async (e, t) => { const d = p.decisions.find((x) => x.id === Number(t.dataset.id)); if (d && await decisionForm(m, p, d)) reload(); });
  on(box, 'click', '[data-act=del-dec]', async (e, t) => {
    const d = p.decisions.find((x) => x.id === Number(t.dataset.id));
    if (!d || !(await confirmDel(`quyết định số ${d.number}`))) return;
    try { await api.del(`/ipm/decisions/${d.id}`); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
  });
}

async function legalTab(box, { m, p, reload }) {
  const rows = await api.get(`/ipm/projects/${p.id}/legal`);
  const can = p.perms.manage;
  const cols = [
    { label: 'Thủ tục, hồ sơ', render: (l) => html`<div>${l.name}</div>${l.basis ? html`<div class="small muted">${l.basis}</div>` : ''}` },
    { label: 'Trạng thái', render: (l) => html`${badge(l.status_name, LEGAL_COLOR[l.status])} ${l.overdue ? badge('Quá hạn', 'red') : ''}` },
    { label: 'Văn bản', render: (l) => (l.doc_no ? html`<div>${l.doc_no}${l.doc_date ? `, ${fmtDate(l.doc_date)}` : ''}</div><div class="small muted">${l.issuer || ''}</div>` : html`<span class="muted">—</span>`) },
    { label: 'Hạn', render: (l) => (l.due_date ? fmtDate(l.due_date) : '') },
    { label: 'Tệp', render: (l) => html`<button class="btn xs" data-act="files" data-id="${l.id}">${icon('paperclip', 'sm')} ${l.file_count}</button>` },
    can ? { label: '', cls: 'nowrap', render: (l) => html`${actBtn('edit-legal', l.id, 'Cập nhật', 'edit')}${actBtn('del-legal', l.id, 'Xóa', 'trash')}` } : null,
  ].filter(Boolean);
  const phases = Object.keys(m.phases);
  box.innerHTML = String(html`<div class="row between mb wrap"><div class="small muted">Theo dõi thủ tục, hồ sơ pháp lý theo giai đoạn: trạng thái, số, ngày văn bản, tệp, hạn hoàn thành.</div>
    ${can ? html`<div class="row"><button class="btn" data-act="template">${icon('copy', 'sm')} Nạp danh mục thủ tục mẫu</button><button class="btn primary" data-act="add-legal">${icon('plus', 'sm')} Thêm thủ tục</button></div>` : ''}</div>
    ${rows.length ? phases.map((ph) => {
    const list = rows.filter((l) => l.phase === ph);
    if (!list.length) return '';
    const done = list.filter((l) => l.status === 'done').length; const all = list.filter((l) => l.status !== 'na').length;
    return html`<div class="card mb"><div class="card-head">${icon('folder')}<h3>${m.phases[ph]}</h3><div class="actions small muted">${done}/${all} hoàn thành</div></div>${table(cols, list)}</div>`;
  }) : html`<div class="card">${empty(can ? 'Chưa có hồ sơ pháp lý. Bấm “Nạp danh mục thủ tục mẫu” để tạo nhanh theo danh mục cấu hình.' : 'Chưa có hồ sơ pháp lý')}</div>`}`);
  const find = (t) => rows.find((x) => x.id === Number(t.dataset.id));
  on(box, 'click', '[data-act=add-legal]', async () => { if (await legalForm(m, p.id, null, p.phase)) reload(); });
  on(box, 'click', '[data-act=edit-legal]', async (e, t) => { const l = find(t); if (l && await legalForm(m, p.id, l)) reload(); });
  on(box, 'click', '[data-act=del-legal]', async (e, t) => {
    const l = find(t); if (!l || !(await confirmDel(`hồ sơ “${l.name}”`))) return;
    try { await api.del(`/ipm/legal/${l.id}`); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(box, 'click', '[data-act=files]', (e, t) => { const l = find(t); if (l) filesModal('ipm_legal', l.id, `Tệp: ${l.name}`, can, reload); });
  on(box, 'click', '[data-act=template]', async () => {
    const r = await formModal({
      title: 'Nạp danh mục thủ tục mẫu', size: 'sm', submitText: 'Nạp',
      fields: [{ name: 'phase', label: 'Giai đoạn', type: 'select', options: [{ value: '', label: 'Tất cả giai đoạn' }, ...mapOpts(m.phases)], full: true, help: 'Thủ tục đã có cùng tên sẽ được bỏ qua' }],
      values: { phase: '' },
      onSubmit: async (v) => api.post(`/ipm/projects/${p.id}/legal/template`, { phase: v.phase || null }),
    });
    if (r) { toast(`Đã nạp ${r.added} thủ tục`, 'success'); reload(); }
  });
}

function packagesTable(m, rows, { showProject = true, can = false } = {}) {
  const cols = [
    showProject ? { label: 'Dự án', render: (g) => html`<a href="#/ipm/projects/${g.project_id}?tab=packages">${g.project_code}</a>` } : null,
    { label: 'Tên gói thầu', render: (g) => html`<div>${g.name}</div><div class="small muted">${[g.field_name, g.plan_decision_no ? `KHLCNT: ${g.plan_decision_no}${g.plan_decision_date ? `, ${fmtDate(g.plan_decision_date)}` : ''}` : ''].filter(Boolean).join('; ')}</div>` },
    m.perms.values ? { label: 'Giá gói thầu (đồng)', cls: 'num', render: (g) => money(g.price) } : null,
    { label: 'Hình thức, phương thức', render: (g) => html`<div class="small">${g.method_name || '—'}</div><div class="small muted">${g.mode_name || ''}${g.online ? ', qua mạng' : ''}</div>` },
    { label: 'Thời gian tổ chức', render: (g) => html`<span class="small">${g.org_time || ''}</span>` },
    { label: 'Loại HĐ, thời gian thực hiện', render: (g) => html`<div class="small">${g.contract_type_name || ''}</div><div class="small muted">${g.duration || ''}</div>` },
    { label: 'Nguồn vốn', render: (g) => html`<span class="small">${g.source_name || ''}</span>` },
    { label: 'Trạng thái, kết quả', render: (g) => html`${badge(g.status_name, PKG_COLOR[g.status])}${g.contractor_name ? html`<div class="small mt0">${g.contractor_name}</div>` : ''}${g.award_decision_no ? html`<div class="small muted">QĐ ${g.award_decision_no}${g.award_decision_date ? `, ${fmtDate(g.award_decision_date)}` : ''}${m.perms.values && isNum(g.award_price) ? `; giá trúng ${money(g.award_price)}` : ''}</div>` : ''}` },
    can ? { label: '', cls: 'nowrap', render: (g) => html`${actBtn('pkg-result', g.id, 'Cập nhật kết quả lựa chọn nhà thầu', 'award')}${actBtn('pkg-edit', g.id, 'Sửa', 'edit')}${actBtn('pkg-del', g.id, 'Xóa', 'trash')}` } : null,
  ].filter(Boolean);
  return table(cols, rows, { emptyText: 'Chưa có gói thầu' });
}
function bindPackageActions(box, m, rows, reload) {
  const find = (t) => rows.find((x) => x.id === Number(t.dataset.id));
  on(box, 'click', '[data-act=pkg-edit]', async (e, t) => { const g = find(t); if (g && await packageForm(m, g)) reload(); });
  on(box, 'click', '[data-act=pkg-result]', async (e, t) => { const g = find(t); if (g && await resultForm(m, g)) reload(); });
  on(box, 'click', '[data-act=pkg-del]', async (e, t) => {
    const g = find(t); if (!g || !(await confirmDel(`gói thầu “${g.name}”`))) return;
    try { await api.del(`/ipm/packages/${g.id}`); toast('Đã xóa gói thầu', 'success'); reload(); } catch (err) { toastError(err); }
  });
}
async function packagesTab(box, { m, p, reload }) {
  const rows = await api.get('/ipm/packages', { project_id: p.id });
  const can = m.perms.procure;
  box.innerHTML = String(html`<div class="row between mb"><div class="small muted">Kế hoạch lựa chọn nhà thầu của dự án và kết quả lựa chọn nhà thầu.</div>
    ${can ? html`<button class="btn primary" data-act="pkg-new">${icon('plus', 'sm')} Thêm gói thầu</button>` : ''}</div>
    ${packagesTable(m, rows, { showProject: false, can })}`);
  bindPackageActions(box, m, rows, reload);
  on(box, 'click', '[data-act=pkg-new]', async () => { if (await packageForm(m, null, { project_id: p.id })) reload(); });
}

function contractsTable(m, rows, { showProject = true } = {}) {
  const cols = [
    { label: 'Số hợp đồng', render: (c) => html`<b>${c.number}</b><div class="small muted">${c.sign_date ? `Ký ${fmtDate(c.sign_date)}` : ''}</div>` },
    showProject ? { label: 'Dự án', render: (c) => html`<span class="small">${c.project_code}</span>` } : null,
    { label: 'Nhà thầu, gói thầu', render: (c) => html`<div>${c.contractor_name || '—'}</div><div class="small muted">${c.package_name || c.name || ''}</div>` },
    m.perms.values ? { label: 'Giá trị hiện hành (đồng)', cls: 'num', render: (c) => money(c.current_value ?? c.value) } : null,
    m.perms.finance ? { label: 'Đã giải ngân', render: (c) => html`<div class="ipm-prog">${progressBar(c.paid_pct)}<span class="small">${pctText(c.paid_pct)}</span></div>` } : null,
    { label: 'Thời gian thực hiện', render: (c) => html`<span class="small">${[fmtDate(c.start_date), fmtDate(c.amended_end || c.end_date)].filter(Boolean).join(' đến ')}</span>` },
    { label: 'Trạng thái', render: (c) => html`${badge(c.status_name, CT_COLOR[c.status])}${c.warranty_active ? html` ${badge('Đang bảo hành', 'cyan')}` : ''}` },
  ].filter(Boolean);
  return table(cols, rows, { rowAttr: (c) => `class="clickable" data-go="/ipm/contracts/${Number(c.id)}"`, emptyText: 'Chưa có hợp đồng' });
}
async function contractsTab(box, { m, p, ctx, reload }) {
  const rows = await api.get('/ipm/contracts', { project_id: p.id });
  box.innerHTML = String(html`<div class="row between mb"><div class="small muted">Hợp đồng của dự án; bấm vào dòng để xem phụ lục, bảo lãnh, tạm ứng, thanh toán, nghiệm thu, bảo hành.</div>
    ${m.perms.procure ? html`<button class="btn primary" data-act="ct-new">${icon('plus', 'sm')} Thêm hợp đồng</button>` : ''}</div>${contractsTable(m, rows, { showProject: false })}`);
  go(box, ctx);
  on(box, 'click', '[data-act=ct-new]', async () => { const r = await contractForm(m, null, { project_id: p.id }); if (r && r.id) ctx.navigate(`/ipm/contracts/${r.id}`); });
  void reload;
}

async function financeTab(box, { m, p, ctx, reload }) {
  const year = Number(ctx.query.year) || thisYear();
  const [sum, plans, disb] = await Promise.all([
    api.get('/ipm/capital/summary', { year, project_id: p.id }), api.get('/ipm/capital/plans', { project_id: p.id }), api.get('/ipm/disbursements', { project_id: p.id }),
  ]);
  const projects = [{ value: p.id, label: `${p.code}: ${p.name}` }];
  box.innerHTML = String(html`<div class="row between mb wrap"><div class="row"><label class="small muted" for="ipm-fy">Năm</label>
      <select id="ipm-fy" data-f="year">${yearList().map((y) => html`<option value="${y}" ${y === year ? raw('selected') : ''}>${y}</option>`)}</select></div>
      <div class="row"><button class="btn" data-act="plan-new">${icon('plus', 'sm')} Kế hoạch vốn</button><button class="btn primary" data-act="disb-new">${icon('plus', 'sm')} Ghi nhận giải ngân</button></div></div>
    <div class="grid c4 mb">
      <div class="card stat"><span class="val">${money(sum.total.plan)}</span><span class="lbl">Kế hoạch vốn năm ${year} (đồng)</span></div>
      <div class="card stat"><span class="val">${money(sum.total.disbursed)}</span><span class="lbl">Đã giải ngân (đồng)</span></div>
      <div class="card stat ${sum.total.late ? 'tone-red' : ''}"><span class="val">${pctText(sum.total.rate)}</span><span class="lbl">Tỷ lệ giải ngân ${sum.total.late ? `(chỉ tiêu ${sum.total.target}%)` : ''}</span></div>
      <div class="card stat"><span class="val">${money(sum.total.plan - sum.total.disbursed)}</span><span class="lbl">Còn lại chưa giải ngân (đồng)</span></div>
    </div>
    <div class="card mb"><div class="card-head">${icon('bar-chart')}<h3>Giải ngân theo tháng năm ${year}</h3>${lateBadge(sum.chart)}</div><div class="card-body">${disbChart(sum.chart)}${monthTable(sum.chart)}</div></div>
    <div class="card mb"><div class="card-head">${icon('database')}<h3>Kế hoạch vốn các năm</h3></div>${plansTable(plans, true)}</div>
    <div class="card"><div class="card-head">${icon('activity')}<h3>Các lần giải ngân</h3></div>${disbTable(disb, true, false)}</div>`);
  on(box, 'change', '[data-f=year]', (e, t) => ctx.setQuery({ year: t.value }));
  on(box, 'click', '[data-act=plan-new]', async () => { if (await planForm(m, projects, null, { project_id: p.id, year })) reload(); });
  on(box, 'click', '[data-act=disb-new]', async () => { if (await disbForm(m, null, { project_id: p.id })) reload(); });
  bindFinanceActions(box, m, plans, disb, reload, projects);
}
function plansTable(rows, can) {
  return table([
    { label: 'Năm', key: 'year' }, { label: 'Dự án', render: (x) => html`<span class="small">${x.project_code}</span>` },
    { label: 'Nguồn vốn', key: 'source_name' }, { label: 'Loại', render: (x) => badge(x.kind_name, x.kind === 'initial' ? 'blue' : x.kind === 'adjust' ? 'orange' : 'green') },
    { label: 'Số vốn (đồng)', cls: 'num', render: (x) => money(x.amount) }, { label: 'Quyết định', render: (x) => html`<span class="small">${x.decision_no || ''}${x.decision_date ? `, ${fmtDate(x.decision_date)}` : ''}</span>` },
    can ? { label: '', cls: 'nowrap', render: (x) => html`${actBtn('plan-edit', x.id, 'Sửa', 'edit')}${actBtn('plan-del', x.id, 'Xóa', 'trash')}` } : null,
  ].filter(Boolean), rows, { emptyText: 'Chưa có kế hoạch vốn' });
}
function disbTable(rows, can, showProject = true) {
  return table([
    { label: 'Ngày', render: (d) => fmtDate(d.pay_date) },
    showProject ? { label: 'Dự án', render: (d) => html`<span class="small">${d.project_code}</span>` } : null,
    { label: 'Loại', render: (d) => badge(d.kind_name, d.kind === 'advance' ? 'orange' : d.kind === 'payment' ? 'blue' : 'gray') },
    { label: 'Hợp đồng', render: (d) => (d.contract_id ? html`<a href="#/ipm/contracts/${d.contract_id}">${d.contract_number}</a>` : '') },
    { label: 'Số tiền (đồng)', cls: 'num', render: (d) => money(d.amount) },
    { label: 'Thu hồi tạm ứng', cls: 'num', render: (d) => (d.advance_recovered ? money(d.advance_recovered) : '') },
    { label: 'Nguồn, KH năm', render: (d) => html`<span class="small">${d.source_name || ''}${d.plan_year ? `, KH ${d.plan_year}` : ''}</span>` },
    { label: 'Chứng từ, nội dung', render: (d) => html`<div class="small">${d.voucher_no || ''}</div><div class="small muted">${d.content || ''}</div>` },
    can ? { label: '', cls: 'nowrap', render: (d) => html`${actBtn('disb-edit', d.id, 'Sửa', 'edit')}${actBtn('disb-del', d.id, 'Xóa', 'trash')}` } : null,
  ].filter(Boolean), rows, { emptyText: 'Chưa có lần giải ngân nào' });
}
function bindFinanceActions(box, m, plans, disb, reload, projectsOpt) {
  on(box, 'click', '[data-act=plan-edit]', async (e, t) => {
    const x = plans.find((y) => y.id === Number(t.dataset.id)); if (!x) return;
    const projects = projectsOpt || await projectOptions();
    if (await planForm(m, projects, x)) reload();
  });
  on(box, 'click', '[data-act=plan-del]', async (e, t) => {
    const x = plans.find((y) => y.id === Number(t.dataset.id)); if (!x || !(await confirmDel(`kế hoạch vốn năm ${x.year} (${x.kind_name.toLowerCase()})`))) return;
    try { await api.del(`/ipm/capital/plans/${x.id}`); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(box, 'click', '[data-act=disb-edit]', async (e, t) => { const x = disb.find((y) => y.id === Number(t.dataset.id)); if (x && await disbForm(m, x)) reload(); });
  on(box, 'click', '[data-act=disb-del]', async (e, t) => {
    const x = disb.find((y) => y.id === Number(t.dataset.id)); if (!x || !(await confirmDel(`lần giải ngân ngày ${fmtDate(x.pay_date)}`))) return;
    try { await api.del(`/ipm/disbursements/${x.id}`); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
  });
}

async function progressTab(box, { m, p, reload }) {
  const d = await api.get(`/ipm/projects/${p.id}/progress`);
  const can = p.perms.manage;
  const status = (x) => {
    if (x.actual_date) return x.late ? badge(`Hoàn thành trễ ${x.delay_days} ngày`, 'orange') : badge('Hoàn thành đúng hạn', 'green');
    if (x.late) return badge(`Quá hạn ${x.delay_days} ngày`, 'red');
    return badge('Chưa đến hạn', 'gray');
  };
  box.innerHTML = String(html`<div class="grid side">
    <div class="stack">
      <div class="card"><div class="card-head">${icon('flag')}<h3>Mốc tiến độ</h3>${can ? html`<div class="actions"><button class="btn sm primary" data-act="ms-new">${icon('plus', 'sm')} Thêm mốc</button></div>` : ''}</div>
        ${table([
    { label: 'Mốc', render: (x) => html`<div>${x.name}</div><div class="small muted">${x.kind_name}</div>` },
    { label: 'Kế hoạch', render: (x) => fmtDate(x.planned_date) }, { label: 'Thực tế', render: (x) => fmtDate(x.actual_date) },
    { label: 'Khối lượng', cls: 'num', render: (x) => (isNum(x.percent) ? `${fmtNum(x.percent, 1)}%` : '') },
    { label: 'Tình trạng', render: status },
    can ? { label: '', cls: 'nowrap', render: (x) => html`${actBtn('ms-edit', x.id, 'Sửa', 'edit')}${actBtn('ms-del', x.id, 'Xóa', 'trash')}` } : null,
  ].filter(Boolean), d.milestones, { emptyText: 'Chưa có mốc tiến độ (khởi công, hoàn thành hạng mục, bàn giao)' })}</div>
    </div>
    <div class="stack">
      <div class="card"><div class="card-head">${icon('activity')}<h3>Khối lượng hoàn thành</h3></div><div class="card-body">
        <div class="ipm-total"><span class="val">${fmtNum(d.progress_pct, 1)}%</span></div>${progressBar(d.progress_pct)}
        <div class="small muted mt">${d.progress_date ? `Cập nhật ngày ${fmtDate(d.progress_date)}` : 'Chưa cập nhật'}</div>
        ${can ? html`<button class="btn mt" data-act="prog">${icon('edit', 'sm')} Cập nhật khối lượng</button>` : ''}</div></div>
      <div class="card"><div class="card-head">${icon('clock')}<h3>Nhật ký tiến độ</h3></div><div class="card-body">
        ${historyTimeline(d.log.map((g) => ({ created_at: g.log_date, user_name: g.user_name, text: `cập nhật ${fmtNum(g.percent, 1)}%${g.note ? `: ${g.note}` : ''}` })))}</div></div>
    </div></div>`);
  const msForm = (x = null) => formModal({
    title: x ? 'Sửa mốc tiến độ' : 'Thêm mốc tiến độ', size: 'lg',
    fields: [
      { name: 'name', label: 'Tên mốc', required: true, full: true, placeholder: 'VD: Khởi công; Hoàn thành phần móng; Bàn giao đưa vào sử dụng' },
      { name: 'kind', label: 'Loại mốc', type: 'select', options: mapOpts(m.milestone_kinds), required: true },
      { name: 'percent', label: 'Khối lượng hoàn thành của hạng mục (%)', type: 'number', min: 0, max: 100, step: 0.1 },
      { name: 'planned_date', label: 'Ngày kế hoạch', type: 'date' }, { name: 'actual_date', label: 'Ngày thực tế', type: 'date' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ],
    values: x || { kind: 'start' },
    onSubmit: async (v) => { if (x) await api.put(`/ipm/milestones/${x.id}`, v); else await api.post(`/ipm/projects/${p.id}/milestones`, v); toast('Đã lưu mốc tiến độ', 'success'); },
  });
  const find = (t) => d.milestones.find((x) => x.id === Number(t.dataset.id));
  on(box, 'click', '[data-act=ms-new]', async () => { if (await msForm()) reload(); });
  on(box, 'click', '[data-act=ms-edit]', async (e, t) => { const x = find(t); if (x && await msForm(x)) reload(); });
  on(box, 'click', '[data-act=ms-del]', async (e, t) => {
    const x = find(t); if (!x || !(await confirmDel(`mốc “${x.name}”`))) return;
    try { await api.del(`/ipm/milestones/${x.id}`); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(box, 'click', '[data-act=prog]', async () => {
    const r = await formModal({
      title: 'Cập nhật khối lượng hoàn thành', size: 'sm',
      fields: [
        { name: 'percent', label: 'Khối lượng hoàn thành toàn dự án (%)', type: 'number', min: 0, max: 100, step: 0.1, required: true, full: true },
        { name: 'log_date', label: 'Tính đến ngày', type: 'date', required: true, full: true },
        { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      ],
      values: { percent: d.progress_pct, log_date: todayStr() },
      onSubmit: async (v) => api.post(`/ipm/projects/${p.id}/progress`, v),
    });
    if (r) { toast('Đã cập nhật tiến độ', 'success'); reload(); }
  });
}

async function gpmbTab(box, { p }) {
  const g = p.gpmb;
  const bar = (label, n) => html`<div class="bar-row"><span>${label}</span>${progressBar(g.total ? (n / g.total) * 100 : 0)}<span class="num small">${n}/${g.total}</span></div>`;
  box.innerHTML = String(html`<div class="card"><div class="card-head">${icon('map-pin')}<h3>Tiến độ bồi thường, giải phóng mặt bằng</h3>
      ${store.hasModule('gpmb') ? html`<div class="actions"><a class="btn sm" href="#/gpmb?project_id=${p.id}">${icon('external-link', 'sm')} Mở hồ sơ GPMB</a></div>` : ''}</div>
    <div class="card-body">${g.total ? html`${bar('Đã kiểm đếm', g.counted)}${bar('Đã niêm yết dự thảo phương án', g.listed)}${bar('Đã phê duyệt phương án', g.approved)}
      ${bar('Đã chi trả', g.paid)}${bar('Đã bàn giao mặt bằng', g.handed)}
      <div class="bar-row"><span>Diện tích đã bàn giao</span>${progressBar(g.area_total ? (g.area_handed / g.area_total) * 100 : 0)}<span class="num small">${fmtNum(g.area_handed, 1)}/${fmtNum(g.area_total, 1)} m²</span></div>
      ${g.blocked ? html`<div class="mt">${badge(`${g.blocked} hồ sơ vướng mắc`, 'orange')}</div>` : ''}` : html`<div class="muted">Dự án chưa có hồ sơ bồi thường, GPMB.</div>`}</div></div>`);
}

// =====================================================================================================
// GÓI THẦU (toàn bộ)
// =====================================================================================================
async function packagesPage(el, ctx) {
  css();
  let m; try { m = await meta(); } catch (e) { noAccess(el, e); return; }
  ctx.setTitle('Gói thầu');
  const q = ctx.query;
  const [rows, projects] = await Promise.all([api.get('/ipm/packages', { project_id: q.project_id, status: q.status, field: q.field, q: q.q }), projectOptions()]);
  const pg = slicePage(rows, q.page, 30);
  el.innerHTML = String(html`${shell(m, 'packages', { sub: 'Kế hoạch lựa chọn nhà thầu và kết quả lựa chọn nhà thầu của các dự án', actions: m.perms.procure ? html`<button class="btn primary" data-act="pkg-new">${icon('plus', 'sm')} Thêm gói thầu</button>` : '' })}
    <div class="filters ipm-filters">
      <input type="search" placeholder="Tìm tên gói, số QĐ, mã dự án" value="${q.q || ''}" data-f="q" aria-label="Tìm gói thầu">
      <select data-f="project_id" aria-label="Dự án"><option value="">Mọi dự án</option>${projects.map((o) => html`<option value="${o.value}" ${String(q.project_id) === String(o.value) ? raw('selected') : ''}>${o.label}</option>`)}</select>
      <select data-f="field" aria-label="Lĩnh vực"><option value="">Mọi lĩnh vực</option>${opts(m.catalogs.package_fields).map((o) => html`<option value="${o.value}" ${q.field === o.value ? raw('selected') : ''}>${o.label}</option>`)}</select>
      <select data-f="status" aria-label="Trạng thái"><option value="">Mọi trạng thái</option>${mapOpts(m.package_status).map((o) => html`<option value="${o.value}" ${q.status === o.value ? raw('selected') : ''}>${o.label}</option>`)}</select>
    </div>
    ${packagesTable(m, pg.rows, { can: m.perms.procure })}${pagerIf(pg)}`);
  const reload = () => ctx.navigate(`/ipm/packages${qs(q)}`);
  bindPackageActions(el, m, rows, reload);
  on(el, 'click', '[data-act=pkg-new]', async () => { if (await packageForm(m, null, q.project_id ? { project_id: Number(q.project_id) } : {})) reload(); });
  on(el, 'input', '[data-f=q]', debounce((e) => ctx.setQuery({ q: e.target.value, page: null }), 400));
  on(el, 'change', 'select[data-f]', (e, t) => ctx.setQuery({ [t.dataset.f]: t.value, page: null }));
  on(el, 'click', '[data-page]', (e, t) => ctx.setQuery({ page: t.dataset.page }));
}

// =====================================================================================================
// HỢP ĐỒNG
// =====================================================================================================
async function contractsPage(el, ctx) {
  css();
  let m; try { m = await meta(); } catch (e) { noAccess(el, e); return; }
  ctx.setTitle('Hợp đồng');
  const q = ctx.query;
  const [rows, projects] = await Promise.all([api.get('/ipm/contracts', { project_id: q.project_id, status: q.status, warranty: q.warranty, q: q.q }), projectOptions()]);
  const pg = slicePage(rows, q.page, 30);
  el.innerHTML = String(html`${shell(m, 'contracts', { sub: 'Hợp đồng, phụ lục, bảo lãnh, tạm ứng, thanh toán, nghiệm thu, bảo hành', actions: m.perms.procure ? html`<button class="btn primary" data-act="ct-new">${icon('plus', 'sm')} Thêm hợp đồng</button>` : '' })}
    <div class="filters ipm-filters">
      <input type="search" placeholder="Tìm số, tên hợp đồng, nhà thầu" value="${q.q || ''}" data-f="q" aria-label="Tìm hợp đồng">
      <select data-f="project_id" aria-label="Dự án"><option value="">Mọi dự án</option>${projects.map((o) => html`<option value="${o.value}" ${String(q.project_id) === String(o.value) ? raw('selected') : ''}>${o.label}</option>`)}</select>
      <select data-f="status" aria-label="Trạng thái"><option value="">Mọi trạng thái</option>${mapOpts(m.contract_status).map((o) => html`<option value="${o.value}" ${q.status === o.value ? raw('selected') : ''}>${o.label}</option>`)}</select>
      <label class="check"><input type="checkbox" data-f="warranty" ${q.warranty === '1' ? raw('checked') : ''}> Đang bảo hành</label>
    </div>
    ${contractsTable(m, pg.rows)}${pagerIf(pg)}`);
  go(el, ctx);
  on(el, 'click', '[data-act=ct-new]', async () => { const r = await contractForm(m, null, q.project_id ? { project_id: Number(q.project_id) } : {}); if (r && r.id) ctx.navigate(`/ipm/contracts/${r.id}`); });
  on(el, 'input', '[data-f=q]', debounce((e) => ctx.setQuery({ q: e.target.value, page: null }), 400));
  on(el, 'change', 'select[data-f]', (e, t) => ctx.setQuery({ [t.dataset.f]: t.value, page: null }));
  on(el, 'change', '[data-f=warranty]', (e, t) => ctx.setQuery({ warranty: t.checked ? '1' : null, page: null }));
  on(el, 'click', '[data-page]', (e, t) => ctx.setQuery({ page: t.dataset.page }));
}

async function contractPage(el, ctx) {
  css();
  let m; try { m = await meta(); } catch (e) { noAccess(el, e); return; }
  let c;
  try { c = await api.get(`/ipm/contracts/${Number(ctx.params.id)}`); } catch (e) { el.innerHTML = String(html`${shell(m, 'contracts')}<div class="card">${empty(e.message, 'alert')}</div>`); return; }
  ctx.setTitle(`Hợp đồng ${c.number}`);
  const pm = c.perms;
  const reload = () => ctx.navigate(`/ipm/contracts/${c.id}`);
  const row = (k, v) => html`<div class="k">${k}</div><div>${v || html`<span class="muted">—</span>`}</div>`;
  const fig = (label, v, tone = '') => html`<div class="ipm-fig ${tone}"><span class="lbl small muted">${label}</span><b>${money(v)}</b></div>`;
  el.innerHTML = String(html`<div class="no-print">${pageHead({
    crumbs: html`<a href="#/ipm/contracts">Hợp đồng</a> › <a href="#/ipm/projects/${c.project_id}?tab=contracts">${c.project_code}</a>`,
    title: `Hợp đồng số ${c.number}`, sub: html`${badge(c.status_name, CT_COLOR[c.status])} ${c.warranty_active ? badge('Đang bảo hành', 'cyan') : ''} <span class="small muted">${c.name || ''}</span>`,
    actions: pm.procure ? html`<button class="btn" data-act="edit">${icon('edit', 'sm')} Sửa</button><button class="btn danger" data-act="delete">${icon('trash', 'sm')} Xóa</button>` : '',
  })}</div>
  <div class="grid side"><div class="stack">
    <div class="card"><div class="card-head">${icon('file-text')}<h3>Thông tin hợp đồng</h3></div><div class="card-body"><div class="detail-grid">
      ${row('Dự án', html`<a href="#/ipm/projects/${c.project_id}">${c.project_code}: ${c.project_name}</a>`)}
      ${row('Nhà thầu', c.contractor_id ? html`<a href="#/ipm/contractors/${c.contractor_id}">${c.contractor_name}</a>` : '')}
      ${row('Gói thầu', c.package_name)}${row('Ngày ký', fmtDate(c.sign_date))}${row('Loại hợp đồng', c.contract_type_name)}
      ${row('Thời gian thực hiện', [fmtDate(c.start_date), fmtDate(c.end_date)].filter(Boolean).join(' đến '))}
      ${c.amended_end ? row('Thời hạn sau điều chỉnh', fmtDate(c.amended_end)) : ''}${row('Ghi chú', c.note ? html`<span class="pre">${c.note}</span>` : '')}
    </div></div></div>
    ${c.values_hidden ? '' : html`<div class="card"><div class="card-head">${icon('database')}<h3>Giá trị và thanh toán (đồng)</h3></div><div class="card-body">
      <div class="ipm-figs">${fig('Giá trị ký kết', c.value)}${fig('Giá trị hiện hành (sau phụ lục)', c.current_value)}
        ${pm.finance ? html`${fig('Tạm ứng', c.advance)}${fig('Đã thu hồi tạm ứng', c.recovered)}${fig('Dư tạm ứng chưa thu hồi', c.advance_outstanding, c.advance_outstanding > 0 ? 'warn' : '')}
          ${fig('Thanh toán khối lượng', c.payment)}${fig('Tổng đã giải ngân', c.disbursed)}${fig('Giá trị còn lại', c.remaining)}` : ''}
        ${isNum(c.settlement_value) ? fig('Giá trị quyết toán', c.settlement_value) : ''}</div>
      ${pm.finance ? html`<div class="mt">${progressBar(c.paid_pct)}<div class="small muted">Đã giải ngân ${pctText(c.paid_pct)} giá trị hợp đồng</div></div>` : ''}</div></div>`}
    <div class="card"><div class="card-head">${icon('copy')}<h3>Phụ lục điều chỉnh</h3>${pm.procure ? html`<div class="actions"><button class="btn sm" data-act="am-new">${icon('plus', 'sm')} Thêm phụ lục</button></div>` : ''}</div>
      ${table([
    { label: 'Số phụ lục', key: 'number' }, { label: 'Ngày ký', render: (a) => fmtDate(a.sign_date) },
    { label: 'Nội dung điều chỉnh', render: (a) => html`<span class="small pre">${a.content || ''}</span>` },
    c.values_hidden ? null : { label: 'Giá trị tăng (+), giảm (-)', cls: 'num', render: (a) => money(a.value_change) },
    { label: 'Thời hạn mới', render: (a) => fmtDate(a.new_end_date) },
    pm.procure ? { label: '', cls: 'nowrap', render: (a) => html`${actBtn('am-edit', a.id, 'Sửa', 'edit')}${actBtn('am-del', a.id, 'Xóa', 'trash')}` } : null,
  ].filter(Boolean), c.amendments, { emptyText: 'Chưa có phụ lục' })}</div>
    ${pm.finance ? html`<div class="card"><div class="card-head">${icon('shield')}<h3>Bảo lãnh</h3><div class="actions"><button class="btn sm" data-act="g-new">${icon('plus', 'sm')} Thêm bảo lãnh</button></div></div>
      ${table([
    { label: 'Loại', render: (g) => g.kind_name }, { label: 'Ngân hàng, số', render: (g) => html`<div>${g.bank}</div><div class="small muted">${g.number || ''}</div>` },
    { label: 'Giá trị (đồng)', cls: 'num', render: (g) => money(g.value) },
    { label: 'Hiệu lực', render: (g) => html`<div class="small">${[fmtDate(g.issue_date), fmtDate(g.expiry_date)].filter(Boolean).join(' đến ')}</div>` },
    { label: 'Tình trạng', render: (g) => (g.status !== 'active' ? badge(g.status_name, 'gray') : g.days_left < 0 ? badge('Đã hết hiệu lực', 'red') : g.days_left <= Math.max(...m.options.guarantee_remind_days) ? badge(`Còn ${g.days_left} ngày`, g.days_left <= Math.min(...m.options.guarantee_remind_days) ? 'red' : 'orange') : badge('Đang hiệu lực', 'green')) },
    { label: '', cls: 'nowrap', render: (g) => html`${g.status === 'active' ? actBtn('g-release', g.id, 'Ghi nhận đã giải tỏa, hoàn trả', 'check') : ''}${actBtn('g-edit', g.id, 'Sửa', 'edit')}${actBtn('g-del', g.id, 'Xóa', 'trash')}` },
  ], c.guarantees, { emptyText: 'Chưa có bảo lãnh' })}</div>
    <div class="card"><div class="card-head">${icon('activity')}<h3>Tạm ứng, thanh toán, thu hồi tạm ứng</h3><div class="actions"><button class="btn sm" data-act="disb-new">${icon('plus', 'sm')} Ghi nhận</button></div></div>
      ${disbTable(c.disbursements, true, false)}</div>` : ''}
  </div><div class="stack">
    <div class="card"><div class="card-head">${icon('check-square')}<h3>Nghiệm thu, bảo hành</h3>${pm.procure ? html`<div class="actions"><button class="btn sm" data-act="accept">${icon('edit', 'sm')} Cập nhật</button></div>` : ''}</div><div class="card-body"><div class="detail-grid">
      ${row('Nghiệm thu hoàn thành', c.acceptance_date ? `${fmtDate(c.acceptance_date)}${c.acceptance_no ? `, biên bản ${c.acceptance_no}` : ''}` : '')}
      ${row('Ghi chú nghiệm thu', c.acceptance_note)}${row('Thời gian bảo hành', isNum(c.warranty_months) ? `${c.warranty_months} tháng` : '')}
      ${row('Hết hạn bảo hành', c.warranty_end ? fmtDate(c.warranty_end) : '')}${row('Ghi chú bảo hành', c.warranty_note)}
    </div></div></div>
    <div class="card"><div class="card-head">${icon('award')}<h3>Đánh giá nhà thầu</h3>${pm.procure && c.contractor_id ? html`<div class="actions"><button class="btn sm" data-act="review">${icon('plus', 'sm')} Đánh giá</button></div>` : ''}</div>
      <div class="card-body">${c.reviews.length ? c.reviews.map((v) => html`<div class="mb">${badge(v.rating_name, RATING_COLOR[v.rating])} <span class="small muted">${fmtDate(v.review_date)}, ${v.reviewer_name || ''}${isNum(v.score) ? `, ${fmtNum(v.score, 1)} điểm` : ''}</span><div class="small pre">${v.content || ''}</div></div>`) : html`<div class="muted small">Chưa có đánh giá</div>`}</div></div>
    ${pm.values ? html`<div class="card"><div class="card-body" data-files></div></div>` : ''}
  </div></div>`);
  // Tệp hợp đồng (bản scan hợp đồng, phụ lục) chứa giá trị thương mại: máy chủ chỉ cho người có quyền giá trị (perms.values)
  // xem và tải lên — người chỉ có ipm.view không thấy khối này.
  if (pm.values) mountAttachments($('[data-files]', el), { entity: 'ipm_contract', entityId: c.id, canUpload: pm.values, title: 'Tệp hợp đồng' });
  on(el, 'click', '[data-act=edit]', async () => { if (await contractForm(m, c)) reload(); });
  on(el, 'click', '[data-act=delete]', async () => {
    if (!(await confirmDel(`hợp đồng số ${c.number}`))) return;
    try { await api.del(`/ipm/contracts/${c.id}`); toast('Đã xóa hợp đồng', 'success'); ctx.navigate('/ipm/contracts'); } catch (e) { toastError(e); }
  });
  const amForm = (a = null) => formModal({
    title: a ? 'Sửa phụ lục' : 'Thêm phụ lục điều chỉnh hợp đồng',
    fields: [
      { name: 'number', label: 'Số phụ lục', required: true }, { name: 'sign_date', label: 'Ngày ký', type: 'date' },
      { name: 'content', label: 'Nội dung điều chỉnh', type: 'textarea', rows: 3 },
      c.values_hidden ? null : { name: 'value_change', label: 'Giá trị tăng (+) hoặc giảm (-) (đồng)', type: 'number', step: 1 },
      { name: 'new_end_date', label: 'Thời hạn thực hiện mới', type: 'date' },
    ].filter(Boolean),
    values: a || {},
    onSubmit: async (v) => { if (a) await api.put(`/ipm/amendments/${a.id}`, v); else await api.post(`/ipm/contracts/${c.id}/amendments`, v); toast('Đã lưu phụ lục', 'success'); },
  });
  on(el, 'click', '[data-act=am-new]', async () => { if (await amForm()) reload(); });
  on(el, 'click', '[data-act=am-edit]', async (e, t) => { const a = c.amendments.find((x) => x.id === Number(t.dataset.id)); if (a && await amForm(a)) reload(); });
  on(el, 'click', '[data-act=am-del]', async (e, t) => {
    const a = c.amendments.find((x) => x.id === Number(t.dataset.id)); if (!a || !(await confirmDel(`phụ lục ${a.number}`))) return;
    try { await api.del(`/ipm/amendments/${a.id}`); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
  });
  const gFind = (t) => (c.guarantees || []).find((x) => x.id === Number(t.dataset.id));
  on(el, 'click', '[data-act=g-new]', async () => { if (await guaranteeForm(m, c.id)) reload(); });
  on(el, 'click', '[data-act=g-edit]', async (e, t) => { const g = gFind(t); if (g && await guaranteeForm(m, c.id, g)) reload(); });
  on(el, 'click', '[data-act=g-release]', async (e, t) => {
    const g = gFind(t); if (!g || !(await confirmDialog(`Ghi nhận ${g.kind_name.toLowerCase()} đã được giải tỏa, hoàn trả? Hệ thống sẽ ngừng nhắc hạn bảo lãnh này.`, { okText: 'Ghi nhận' }))) return;
    try { await api.put(`/ipm/guarantees/${g.id}`, { status: 'released' }); toast('Đã cập nhật', 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=g-del]', async (e, t) => {
    const g = gFind(t); if (!g || !(await confirmDel('bảo lãnh này'))) return;
    try { await api.del(`/ipm/guarantees/${g.id}`); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=disb-new]', async () => { if (await disbForm(m, null, { project_id: c.project_id, contract_id: c.id, kind: c.disbursements && c.disbursements.length ? 'payment' : 'advance' })) reload(); });
  if (pm.finance) bindFinanceActions(el, m, [], c.disbursements || [], reload);
  on(el, 'click', '[data-act=accept]', async () => {
    const r = await formModal({
      title: 'Nghiệm thu, bảo hành, quyết toán', size: 'lg',
      fields: [
        { name: 'status', label: 'Trạng thái hợp đồng', type: 'select', options: mapOpts(m.contract_status), required: true },
        { name: 'acceptance_date', label: 'Ngày nghiệm thu hoàn thành', type: 'date' }, { name: 'acceptance_no', label: 'Số biên bản nghiệm thu' },
        { name: 'acceptance_note', label: 'Ghi chú nghiệm thu', type: 'textarea', rows: 2 },
        { name: 'warranty_months', label: 'Thời gian bảo hành (tháng)', type: 'number', min: 0, max: 240 },
        { name: 'warranty_end', label: 'Ngày hết hạn bảo hành', type: 'date', help: 'Để trống: tự tính từ ngày nghiệm thu và số tháng bảo hành' },
        { name: 'warranty_note', label: 'Ghi chú bảo hành', type: 'textarea', rows: 2 },
        c.values_hidden ? null : { name: 'settlement_value', label: 'Giá trị quyết toán (đồng)', type: 'number', min: 0, step: 1 },
      ].filter(Boolean),
      values: c,
      onSubmit: async (v) => {
        const body = { ...v };
        if (!body.warranty_end) delete body.warranty_end;
        await api.put(`/ipm/contracts/${c.id}`, body);
      },
    });
    if (r) { toast('Đã cập nhật nghiệm thu, bảo hành', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=review]', async () => {
    const r = await reviewForm(m, c.contractor_id, [{ value: c.id, label: `HĐ ${c.number}` }], { contract_id: c.id });
    if (r) reload();
  });
}

function reviewForm(m, contractorId, contractOpts, values = {}) {
  return formModal({
    title: 'Đánh giá thực hiện của nhà thầu',
    fields: [
      { name: 'contract_id', label: 'Hợp đồng', type: 'select', options: contractOpts, numeric: true, full: true },
      { name: 'review_date', label: 'Ngày đánh giá', type: 'date', required: true },
      { name: 'rating', label: 'Kết quả', type: 'select', options: mapOpts(m.ratings), required: true },
      { name: 'score', label: 'Điểm (nếu có)', type: 'number', min: 0, max: 100, step: 0.5 },
      { name: 'content', label: 'Nội dung đánh giá (tiến độ, chất lượng, an toàn, hồ sơ…)', type: 'textarea', rows: 4 },
    ],
    values: { review_date: todayStr(), rating: 'pass', ...values },
    onSubmit: async (v) => { await api.post(`/ipm/contractors/${contractorId}/reviews`, v); toast('Đã lưu đánh giá', 'success'); },
  });
}

// =====================================================================================================
// NHÀ THẦU
// =====================================================================================================
async function contractorsPage(el, ctx) {
  css();
  let m; try { m = await meta(); } catch (e) { noAccess(el, e); return; }
  ctx.setTitle('Nhà thầu');
  const q = ctx.query;
  const rows = await api.get('/ipm/contractors', { q: q.q });
  const pg = slicePage(rows, q.page, 30);
  el.innerHTML = String(html`${shell(m, 'contractors', { sub: 'Danh mục nhà thầu dùng chung cho các dự án, kèm đánh giá thực hiện hợp đồng', actions: m.perms.procure ? html`<button class="btn primary" data-act="k-new">${icon('plus', 'sm')} Thêm nhà thầu</button>` : '' })}
    <div class="filters ipm-filters"><input type="search" placeholder="Tìm tên, mã số thuế, người đại diện" value="${q.q || ''}" data-f="q" aria-label="Tìm nhà thầu"></div>
    ${table([
    { label: 'Tên nhà thầu', render: (k) => html`<b>${k.name}</b><div class="small muted">${k.address || ''}</div>` },
    { label: 'Mã số thuế', render: (k) => k.tax_code || '' },
    { label: 'Người đại diện', render: (k) => html`<div>${k.representative || ''}</div><div class="small muted">${k.rep_title || ''}</div>` },
    { label: 'Liên hệ', render: (k) => html`<div class="small">${k.phone || ''}</div><div class="small muted">${k.email || ''}</div>` },
    { label: 'Hợp đồng', cls: 'num', key: 'contract_count' },
    { label: 'Đánh giá gần nhất', render: (k) => (k.last_rating ? badge(k.last_rating_name, RATING_COLOR[k.last_rating]) : html`<span class="muted small">Chưa đánh giá</span>`) },
  ], pg.rows, { rowAttr: (k) => `class="clickable" data-go="/ipm/contractors/${Number(k.id)}"`, emptyText: 'Chưa có nhà thầu trong danh mục' })}${pagerIf(pg)}`);
  go(el, ctx);
  on(el, 'click', '[data-act=k-new]', async () => { const r = await contractorForm(); if (r && r.id) ctx.navigate(`/ipm/contractors/${r.id}`); });
  on(el, 'input', '[data-f=q]', debounce((e) => ctx.setQuery({ q: e.target.value, page: null }), 400));
  on(el, 'click', '[data-page]', (e, t) => ctx.setQuery({ page: t.dataset.page }));
}

async function contractorPage(el, ctx) {
  css();
  let m; try { m = await meta(); } catch (e) { noAccess(el, e); return; }
  let k;
  try { k = await api.get(`/ipm/contractors/${Number(ctx.params.id)}`); } catch (e) { el.innerHTML = String(html`${shell(m, 'contractors')}<div class="card">${empty(e.message, 'alert')}</div>`); return; }
  ctx.setTitle(k.name);
  const can = k.perms.procure;
  const reload = () => ctx.navigate(`/ipm/contractors/${k.id}`);
  const row = (a, b) => html`<div class="k">${a}</div><div>${b || html`<span class="muted">—</span>`}</div>`;
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/ipm/contractors">Nhà thầu</a>`, title: k.name, sub: k.tax_code ? `Mã số thuế ${k.tax_code}` : '',
    actions: can ? html`<button class="btn" data-act="edit">${icon('edit', 'sm')} Sửa</button><button class="btn danger" data-act="delete">${icon('trash', 'sm')} Xóa</button>` : '',
  })}
  <div class="grid side"><div class="stack">
    <div class="card"><div class="card-head">${icon('file-text')}<h3>Hợp đồng đã ký</h3></div>${contractsTable(m, k.contracts)}</div>
    <div class="card"><div class="card-head">${icon('award')}<h3>Gói thầu đã trúng</h3></div>
      ${table([
    { label: 'Dự án', key: 'project_code' }, { label: 'Gói thầu', key: 'name' },
    { label: 'QĐ kết quả', render: (g) => `${g.award_decision_no || ''}${g.award_decision_date ? `, ${fmtDate(g.award_decision_date)}` : ''}` },
    m.perms.values ? { label: 'Giá trúng thầu (đồng)', cls: 'num', render: (g) => money(g.award_price) } : null,
  ].filter(Boolean), k.packages, { emptyText: 'Chưa có' })}</div>
    <div class="card"><div class="card-head">${icon('check-square')}<h3>Đánh giá thực hiện</h3>${can ? html`<div class="actions"><button class="btn sm" data-act="review">${icon('plus', 'sm')} Đánh giá</button></div>` : ''}</div>
      ${table([
    { label: 'Ngày', render: (v) => fmtDate(v.review_date) }, { label: 'Kết quả', render: (v) => badge(v.rating_name, RATING_COLOR[v.rating]) },
    { label: 'Điểm', cls: 'num', render: (v) => (isNum(v.score) ? fmtNum(v.score, 1) : '') },
    { label: 'Hợp đồng, dự án', render: (v) => html`<span class="small">${[v.contract_number, v.project_code].filter(Boolean).join(', ')}</span>` },
    { label: 'Nội dung', render: (v) => html`<span class="small pre">${v.content || ''}</span>` }, { label: 'Người đánh giá', render: (v) => html`<span class="small">${v.reviewer_name || ''}</span>` },
    can ? { label: '', render: (v) => actBtn('rv-del', v.id, 'Xóa', 'trash') } : null,
  ].filter(Boolean), k.reviews, { emptyText: 'Chưa có đánh giá' })}</div>
  </div><div class="stack">
    <div class="card"><div class="card-head">${icon('briefcase')}<h3>Thông tin</h3></div><div class="card-body"><div class="detail-grid">
      ${row('Mã số thuế', k.tax_code)}${row('Địa chỉ', k.address)}${row('Người đại diện', k.representative)}${row('Chức vụ', k.rep_title)}
      ${row('Điện thoại', k.phone)}${row('Thư điện tử', k.email)}${row('Ghi chú', k.note ? html`<span class="pre">${k.note}</span>` : '')}
    </div></div></div>
  </div></div>`);
  go(el, ctx);
  on(el, 'click', '[data-act=edit]', async () => { if (await contractorForm(k)) reload(); });
  on(el, 'click', '[data-act=delete]', async () => {
    if (!(await confirmDel(`nhà thầu ${k.name}`))) return;
    try { await api.del(`/ipm/contractors/${k.id}`); toast('Đã xóa nhà thầu', 'success'); ctx.navigate('/ipm/contractors'); } catch (e) { toastError(e); }
  });
  on(el, 'click', '[data-act=review]', async () => { if (await reviewForm(m, k.id, k.contracts.map((c) => ({ value: c.id, label: `HĐ ${c.number} (${c.project_code})` })))) reload(); });
  on(el, 'click', '[data-act=rv-del]', async (e, t) => {
    if (!(await confirmDel('đánh giá này'))) return;
    try { await api.del(`/ipm/reviews/${Number(t.dataset.id)}`); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
  });
}

// =====================================================================================================
// VỐN VÀ GIẢI NGÂN (Phòng KH-TC)
// =====================================================================================================
async function capitalPage(el, ctx) {
  css();
  let m; try { m = await meta(); } catch (e) { noAccess(el, e); return; }
  ctx.setTitle('Vốn và giải ngân');
  if (!m.perms.finance) { el.innerHTML = String(html`${shell(m, 'capital')}<div class="card">${empty('Chỉ người có quyền tài chính dự án (Phòng Kế hoạch – Tài chính) xem được mục này', 'lock')}</div>`); return; }
  const q = ctx.query;
  const tab = q.tab || 'summary';
  const year = Number(q.year) || thisYear();
  const projects = await projectOptions();
  const sub = [
    { key: 'summary', label: 'Tổng hợp', href: `#/ipm/capital${qs({ year })}` },
    { key: 'plans', label: 'Kế hoạch vốn', href: `#/ipm/capital${qs({ year, tab: 'plans' })}` },
    { key: 'disb', label: 'Giải ngân', href: `#/ipm/capital${qs({ year, tab: 'disb' })}` },
    { key: 'guarantees', label: 'Bảo lãnh sắp hết hạn', href: `#/ipm/capital${qs({ year, tab: 'guarantees' })}` },
  ];
  const reload = () => ctx.navigate(`/ipm/capital${qs(q)}`);
  const filterBar = html`<div class="filters ipm-filters">
    <select data-f="year" aria-label="Năm kế hoạch">${yearList().map((y) => html`<option value="${y}" ${y === year ? raw('selected') : ''}>Năm ${y}</option>`)}</select>
    ${tab !== 'guarantees' ? html`<select data-f="project_id" aria-label="Dự án"><option value="">Mọi dự án</option>${projects.map((o) => html`<option value="${o.value}" ${String(q.project_id) === String(o.value) ? raw('selected') : ''}>${o.label}</option>`)}</select>
    <select data-f="source" aria-label="Nguồn vốn"><option value="">Mọi nguồn vốn</option>${opts(m.catalogs.funding_sources).map((o) => html`<option value="${o.value}" ${q.source === o.value ? raw('selected') : ''}>${o.label}</option>`)}</select>` : ''}
    <div class="ml-auto row">${tab === 'plans' || tab === 'summary' ? html`<button class="btn" data-act="plan-new">${icon('plus', 'sm')} Kế hoạch vốn</button>` : ''}${tab !== 'guarantees' ? html`<button class="btn primary" data-act="disb-new">${icon('plus', 'sm')} Ghi nhận giải ngân</button>` : html`<button class="btn" data-act="remind">${icon('bell', 'sm')} Gửi nhắc hạn ngay</button>`}</div>
  </div>`;
  let body = '';
  let plans = []; let disb = [];
  if (tab === 'summary') {
    const s = await api.get('/ipm/capital/summary', { year, project_id: q.project_id, source: q.source });
    const byProject = new Map();
    for (const r of s.rows) { const o = byProject.get(r.project_id) || { project_id: r.project_id, code: r.project_code, name: r.project_name, plan: 0, disbursed: 0, rows: [] }; o.plan += r.plan; o.disbursed += r.disbursed; o.rows.push(r); byProject.set(r.project_id, o); }
    const lateCount = s.rows.filter((r) => r.late).length;
    body = html`<div class="grid c4 mb">
        <div class="card stat"><span class="val">${money(s.total.plan)}</span><span class="lbl">Tổng kế hoạch vốn năm ${year} (đồng)</span></div>
        <div class="card stat"><span class="val">${money(s.total.disbursed)}</span><span class="lbl">Đã giải ngân (đồng)</span></div>
        <div class="card stat ${s.total.late ? 'tone-red' : 'tone-green'}"><span class="val">${pctText(s.total.rate)}</span><span class="lbl">Tỷ lệ giải ngân${s.chart.ref_month ? `, chỉ tiêu đến T${s.chart.ref_month}: ${s.total.target}%` : ''}</span></div>
        <div class="card stat ${lateCount ? 'tone-orange' : ''}"><span class="val">${lateCount}</span><span class="lbl">Dòng dự án, nguồn chậm giải ngân</span></div></div>
      <div class="card mb"><div class="card-head">${icon('bar-chart')}<h3>Tỷ lệ giải ngân theo tháng so với kế hoạch</h3>${lateBadge(s.chart)}</div><div class="card-body">${disbChart(s.chart)}${monthTable(s.chart)}</div></div>
      <div class="card mb"><div class="card-head">${icon('database')}<h3>Theo nguồn vốn</h3></div>${table([
    { label: 'Nguồn vốn', key: 'source_name' }, { label: 'Giao đầu năm', cls: 'num', render: (x) => money(x.initial) }, { label: 'Điều chỉnh', cls: 'num', render: (x) => money(x.adjust) },
    { label: 'Bổ sung', cls: 'num', render: (x) => money(x.supplement) }, { label: 'Tổng kế hoạch', cls: 'num', render: (x) => html`<b>${money(x.plan)}</b>` },
    { label: 'Đã giải ngân', cls: 'num', render: (x) => money(x.disbursed) }, { label: 'Tỷ lệ', cls: 'num', render: (x) => html`${pctText(x.rate)} ${lateBadge(x)}` },
  ], s.sources, { emptyText: `Chưa có kế hoạch vốn, giải ngân năm ${year}` })}</div>
      <div class="card"><div class="card-head">${icon('layers')}<h3>Theo dự án và nguồn vốn</h3></div>${table([
    { label: 'Dự án', render: (x) => html`<a href="#/ipm/projects/${x.project_id}?tab=finance&year=${year}">${x.project_code}</a><div class="small muted">${x.project_name}</div>` },
    { label: 'Nguồn vốn', key: 'source_name' }, { label: 'Tổng kế hoạch', cls: 'num', render: (x) => money(x.plan) },
    { label: 'Đã giải ngân', cls: 'num', render: (x) => money(x.disbursed) }, { label: 'Tỷ lệ', render: (x) => html`<div class="ipm-prog">${progressBar(x.rate, x.late ? 'red' : '')}<span class="small">${pctText(x.rate)}</span></div>` },
    { label: 'Cảnh báo', render: (x) => lateBadge(x) },
  ], s.rows, { emptyText: 'Chưa có dữ liệu' })}</div>`;
  } else if (tab === 'plans') {
    plans = await api.get('/ipm/capital/plans', { year, project_id: q.project_id, source: q.source });
    const total = plans.reduce((t, x) => t + (x.amount || 0), 0);
    body = html`<div class="small muted mb">Tổng kế hoạch theo bộ lọc: <b>${money(total)}</b> đồng</div><div class="card">${plansTable(plans, true)}</div>`;
  } else if (tab === 'disb') {
    disb = await api.get('/ipm/disbursements', { year, project_id: q.project_id, source: q.source });
    const total = disb.reduce((t, x) => t + (x.amount || 0), 0);
    const pg = slicePage(disb, q.page, 50);
    body = html`<div class="small muted mb">${disb.length} lần giải ngân thuộc kế hoạch năm ${year}, tổng <b>${money(total)}</b> đồng</div><div class="card">${disbTable(pg.rows, true)}</div>${pagerIf(pg)}`;
  } else {
    const days = Number(q.days) || Math.max(...m.options.guarantee_remind_days, 30);
    const gs = await api.get('/ipm/guarantees', { days });
    body = html`<div class="row mb"><label class="small muted" for="ipm-gd">Hết hạn trong</label><select id="ipm-gd" data-f="days">${[7, 15, 30, 60, 90, 180, 365].map((d) => html`<option value="${d}" ${d === days ? raw('selected') : ''}>${d} ngày tới</option>`)}</select>
      <span class="small muted">Hệ thống tự nhắc lúc 07:40 hằng ngày khi còn ${m.options.guarantee_remind_days.join(', ')} ngày (đổi ở Cấu hình).</span></div>
      <div class="card">${table([
    { label: 'Hết hiệu lực', render: (g) => html`<b>${fmtDate(g.expiry_date)}</b>` },
    { label: 'Còn lại', render: (g) => (g.days_left < 0 ? badge(`Quá ${-g.days_left} ngày`, 'red') : badge(`${g.days_left} ngày`, g.days_left <= 7 ? 'red' : 'orange')) },
    { label: 'Loại', key: 'kind_name' }, { label: 'Hợp đồng', render: (g) => html`<a href="#/ipm/contracts/${g.contract_id}">${g.contract_number}</a><div class="small muted">${g.contractor_name || ''}</div>` },
    { label: 'Dự án', render: (g) => html`<span class="small">${g.project_code}</span>` },
    { label: 'Ngân hàng', key: 'bank' }, { label: 'Giá trị (đồng)', cls: 'num', render: (g) => money(g.value) },
  ], gs, { emptyText: `Không có bảo lãnh nào hết hạn trong ${days} ngày tới` })}</div>`;
  }
  el.innerHTML = String(html`${shell(m, 'capital', { sub: 'Kế hoạch vốn năm theo dự án và nguồn, giải ngân từng lần, tỷ lệ giải ngân, cảnh báo chậm giải ngân, bảo lãnh' })}
    <div class="tabs ipm-subtabs">${sub.map((t) => html`<a href="${t.href}" class="${t.key === tab ? 'active' : ''}">${t.label}</a>`)}</div>
    ${filterBar}${body}`);
  on(el, 'change', 'select[data-f]', (e, t) => ctx.setQuery({ [t.dataset.f]: t.value, page: null }));
  on(el, 'click', '[data-page]', (e, t) => ctx.setQuery({ page: t.dataset.page }));
  on(el, 'click', '[data-act=plan-new]', async () => { if (await planForm(m, projects, null, { year, project_id: q.project_id ? Number(q.project_id) : undefined, funding_source: q.source || undefined })) reload(); });
  on(el, 'click', '[data-act=disb-new]', async () => { if (await disbForm(m, null, q.project_id ? { project_id: Number(q.project_id) } : {})) reload(); });
  on(el, 'click', '[data-act=remind]', async () => {
    try { const r = await api.post('/ipm/reminders/run'); toast(`Đã gửi ${r.guarantees} nhắc bảo lãnh, ${r.milestones} nhắc mốc tiến độ (mỗi mốc chỉ nhắc một lần)`, 'success'); } catch (e) { toastError(e); }
  });
  bindFinanceActions(el, m, plans, disb, reload, projects);
}

// =====================================================================================================
// BÁO CÁO
// =====================================================================================================
async function reportsPage(el, ctx) {
  css();
  let m; try { m = await meta(); } catch (e) { noAccess(el, e); return; }
  ctx.setTitle('Báo cáo dự án đầu tư');
  const q = ctx.query;
  const type = ['catalog', 'disbursement', 'monitoring'].includes(q.type) ? q.type : 'catalog';
  if (type === 'disbursement' && !m.perms.finance) { ctx.setQuery({ type: 'catalog' }, { replace: true }); return; }
  const unit = q.unit === '1' ? 1 : 1000000;
  const year = Number(q.year) || thisYear();
  const unitLabel = unit === 1 ? 'đồng' : 'triệu đồng';
  const fmtCell = (c, v) => (c.type === 'number' ? (isNum(v) ? fmtNum(v, unit === 1 ? 0 : 3) : '') : (v ?? ''));
  const types = [
    { key: 'catalog', label: 'Tổng hợp danh mục dự án' },
    m.perms.finance ? { key: 'disbursement', label: 'Tình hình giải ngân theo nguồn' } : null,
    { key: 'monitoring', label: 'Giám sát, đánh giá đầu tư theo kỳ' },
  ].filter(Boolean);
  let params = {}; let title = ''; let period = ''; let content = '';
  let data;
  if (type === 'catalog') {
    params = { phase: q.phase, status: q.status || 'open', group: q.group, unit };
    data = await api.get('/ipm/reports/catalog', params);
    title = 'BÁO CÁO TỔNG HỢP DANH MỤC DỰ ÁN ĐẦU TƯ';
    content = reportTable(data.columns, data.rows, fmtCell);
  } else if (type === 'disbursement') {
    const month = Number(q.month) || (year === thisYear() ? new Date().getMonth() + 1 : 12);
    params = { year, month, unit };
    data = await api.get('/ipm/reports/disbursement', params);
    title = 'BÁO CÁO TÌNH HÌNH GIẢI NGÂN VỐN ĐẦU TƯ THEO NGUỒN VỐN';
    period = `Năm ${year}, số liệu đến hết tháng ${data.month}/${year} (chỉ tiêu lũy kế ${data.target}%)`;
    const mu = (v) => (isNum(v) ? fmtNum(unit === 1 ? v : Math.round((v / unit) * 1000) / 1000, unit === 1 ? 0 : 3) : '');
    content = html`<h3 class="ipm-rep-h">1. Tổng hợp theo nguồn vốn</h3>
      <div class="table-wrap"><table class="table"><thead><tr><th>STT</th><th>Nguồn vốn</th><th class="num">Số dự án</th><th class="num">KH giao đầu năm</th><th class="num">Điều chỉnh</th><th class="num">Bổ sung</th><th class="num">Tổng kế hoạch</th><th class="num">Đã giải ngân</th><th class="num">Tỷ lệ (%)</th><th class="num">Còn lại</th></tr></thead>
      <tbody>${data.sources.map((s) => html`<tr><td>${s.stt}</td><td>${s.source}</td><td class="num">${s.projects}</td><td class="num">${mu(s.initial)}</td><td class="num">${mu(s.adjust)}</td><td class="num">${mu(s.supplement)}</td><td class="num">${mu(s.plan)}</td><td class="num">${mu(s.disbursed)}</td><td class="num">${fmtNum(s.rate, 1)}</td><td class="num">${mu(s.remain)}</td></tr>`)}
      <tr class="ipm-total-row"><td></td><td>Tổng cộng</td><td></td><td class="num">${mu(data.total.initial)}</td><td class="num">${mu(data.total.adjust)}</td><td class="num">${mu(data.total.supplement)}</td><td class="num">${mu(data.total.plan)}</td><td class="num">${mu(data.total.disbursed)}</td><td class="num">${fmtNum(data.total.rate, 1)}</td><td class="num">${mu(data.total.remain)}</td></tr></tbody></table></div>
      <h3 class="ipm-rep-h">2. Chi tiết theo dự án</h3>
      ${reportTable([{ key: 'stt', label: 'STT', type: 'number' }, { key: 'code', label: 'Mã dự án' }, { key: 'name', label: 'Tên dự án' }, { key: 'source', label: 'Nguồn vốn' }, { key: 'plan_u', label: 'Tổng kế hoạch', type: 'number' }, { key: 'disb_u', label: 'Đã giải ngân', type: 'number' }, { key: 'rate', label: 'Tỷ lệ (%)', type: 'number' }, { key: 'late', label: 'Cảnh báo' }],
    data.detail.map((d) => ({ ...d, plan_u: unit === 1 ? d.plan : Math.round((d.plan / unit) * 1000) / 1000, disb_u: unit === 1 ? d.disbursed : Math.round((d.disbursed / unit) * 1000) / 1000 })), fmtCell)}`;
  } else {
    const per = q.period === 'H1' ? 'H1' : 'Y';
    params = { year, period: per, status: q.status, unit };
    data = await api.get('/ipm/reports/monitoring', params);
    title = 'BÁO CÁO GIÁM SÁT, ĐÁNH GIÁ TÌNH HÌNH THỰC HIỆN DỰ ÁN ĐẦU TƯ';
    period = `Kỳ báo cáo: ${per === 'H1' ? `6 tháng đầu năm ${year}` : `năm ${year}`} (từ ${fmtDate(data.from)} đến ${fmtDate(data.to)})`;
    content = reportTable(data.columns, data.rows, fmtCell, data.can_edit_notes ? (r) => html`<button class="btn xs no-print" data-act="notes" data-id="${r.id}">${icon('edit', 'sm')} Vướng mắc, kiến nghị</button>` : null);
  }
  const org = store.meta || {};
  el.innerHTML = String(html`${shell(m, 'reports', { sub: 'Báo cáo tổng hợp danh mục, giải ngân, giám sát đánh giá đầu tư; xuất Excel, in', actions: html`<button class="btn" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button><button class="btn" data-act="print">${icon('printer', 'sm')} In</button>` })}
    <div class="no-print">
      <div class="btn-group mb">${types.map((t) => html`<a class="btn ${t.key === type ? 'active' : ''}" href="#/ipm/reports${qs({ type: t.key, year: q.year, unit: q.unit })}">${t.label}</a>`)}</div>
      <div class="filters ipm-filters">
        ${type !== 'catalog' ? html`<select data-f="year" aria-label="Năm">${yearList().map((y) => html`<option value="${y}" ${y === year ? raw('selected') : ''}>Năm ${y}</option>`)}</select>` : ''}
        ${type === 'disbursement' ? html`<select data-f="month" aria-label="Đến tháng">${Array.from({ length: 12 }, (_, i) => i + 1).map((mm) => html`<option value="${mm}" ${mm === data.month ? raw('selected') : ''}>Đến hết tháng ${mm}</option>`)}</select>` : ''}
        ${type === 'monitoring' ? html`<select data-f="period" aria-label="Kỳ báo cáo"><option value="H1" ${q.period === 'H1' ? raw('selected') : ''}>6 tháng đầu năm</option><option value="Y" ${q.period !== 'H1' ? raw('selected') : ''}>Cả năm</option></select>` : ''}
        ${type === 'catalog' ? html`<select data-f="phase" aria-label="Giai đoạn"><option value="">Mọi giai đoạn</option>${mapOpts(m.phases).map((o) => html`<option value="${o.value}" ${q.phase === o.value ? raw('selected') : ''}>${o.label}</option>`)}</select>
          <select data-f="group" aria-label="Nhóm"><option value="">Mọi nhóm</option>${opts(m.catalogs.groups).map((o) => html`<option value="${o.value}" ${q.group === o.value ? raw('selected') : ''}>${o.label}</option>`)}</select>` : ''}
        ${type !== 'disbursement' ? html`<select data-f="status" aria-label="Trạng thái"><option value="open" ${!q.status || q.status === 'open' ? raw('selected') : ''}>${type === 'monitoring' ? 'Trừ dự án dừng thực hiện' : 'Đang triển khai, tạm dừng'}</option>${mapOpts(m.statuses).map((o) => html`<option value="${o.value}" ${q.status === o.value ? raw('selected') : ''}>${o.label}</option>`)}</select>` : ''}
        <select data-f="unit" aria-label="Đơn vị tính"><option value="">Đơn vị: triệu đồng</option><option value="1" ${unit === 1 ? raw('selected') : ''}>Đơn vị: đồng</option></select>
        ${type === 'monitoring' && m.perms.settings ? html`<a class="btn sm ml-auto" href="#/ipm/settings">${icon('settings', 'sm')} Chọn cột báo cáo</a>` : ''}
      </div>
    </div>
    <div class="ipm-report">
      <div class="print-only ipm-print-head"><div><div>${String(org.parentOrg || '').toUpperCase()}</div><b>${String(org.orgName || '').toUpperCase()}</b></div>
        <div class="ipm-print-date">Ngày lập: ${fmtDate(todayStr())}</div></div>
      <h2 class="ipm-rep-title">${title}</h2>${period ? html`<div class="ipm-rep-sub">${period}</div>` : ''}
      <div class="ipm-rep-sub small">Đơn vị tính số tiền: ${unitLabel}</div>
      ${content}
      <div class="print-only ipm-sign"><div><b>NGƯỜI LẬP BIỂU</b><div class="small"><i>(Ký, ghi rõ họ tên)</i></div></div><div><b>THỦ TRƯỞNG ĐƠN VỊ</b><div class="small"><i>(Ký, ghi rõ họ tên, đóng dấu)</i></div></div></div>
    </div>`);
  on(el, 'change', 'select[data-f]', (e, t) => ctx.setQuery({ [t.dataset.f]: t.value }));
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-act=xlsx]', () => download(`/api/ipm/reports/${type}${qs({ ...params, format: 'xlsx' })}`));
  on(el, 'click', '[data-act=notes]', async (e, t) => {
    const r0 = data.rows.find((x) => x.id === Number(t.dataset.id));
    if (!r0) return;
    const r = await formModal({
      title: `Vướng mắc, kiến nghị: ${r0.code || ''}`, size: 'lg',
      fields: [
        { name: 'issues', label: 'Khó khăn, vướng mắc trong kỳ', type: 'textarea', rows: 4 },
        { name: 'proposals', label: 'Đề xuất, kiến nghị', type: 'textarea', rows: 4 },
      ],
      values: { issues: r0.issues, proposals: r0.proposals },
      onSubmit: async (v) => api.put('/ipm/reports/notes', { project_id: r0.id, period_key: data.period_key, ...v }),
    });
    if (r) { toast('Đã lưu', 'success'); ctx.navigate(`/ipm/reports${qs(q)}`); }
  });
}
function reportTable(columns, rows, fmtCell, extra = null) {
  if (!rows.length) return html`<div class="card">${empty('Không có dữ liệu theo bộ lọc')}</div>`;
  return html`<div class="table-wrap ipm-rep-table"><table class="table"><thead><tr>${columns.map((c) => html`<th class="${c.type === 'number' ? 'num' : ''}">${c.label}</th>`)}${extra ? html`<th class="no-print"></th>` : ''}</tr></thead>
    <tbody>${rows.map((r) => html`<tr>${columns.map((c) => html`<td class="${c.type === 'number' ? 'num' : ''} ${['name', 'issues', 'proposals', 'scale'].includes(c.key) ? 'ipm-wrap' : ''}">${fmtCell(c, r[c.key])}</td>`)}${extra ? html`<td class="no-print">${extra(r)}</td>` : ''}</tr>`)}</tbody></table></div>`;
}

// =====================================================================================================
// CẤU HÌNH
// =====================================================================================================
async function settingsPage(el, ctx) {
  css();
  let m; try { m = await meta(); } catch (e) { noAccess(el, e); return; }
  ctx.setTitle('Cấu hình dự án đầu tư');
  const s = await api.get('/ipm/settings');
  const can = s.can_edit;
  const o = s.options;
  const reload = async () => { await meta(true); ctx.navigate('/ipm/settings'); };
  el.innerHTML = String(html`${shell(m, 'settings', { sub: 'Danh mục, tham số nhắc hạn, chỉ tiêu giải ngân và mẫu báo cáo; mọi giá trị đều có ghi chú căn cứ để Phòng HCTH xác nhận' })}
    <div class="notice mb">Quy định pháp luật có thể đã thay đổi: các danh mục, ngưỡng, thời hạn dưới đây là giá trị mặc định kèm căn cứ tham khảo, cần Phòng HCTH, Phòng KH-TC, Phòng QLCTXD rà soát, xác nhận.</div>
    <div class="grid c2 mb">
      <div class="card"><div class="card-head">${icon('clock')}<h3>Tham số nhắc hạn, cảnh báo</h3>${can ? html`<div class="actions"><button class="btn sm" data-act="options">${icon('edit', 'sm')} Sửa</button></div>` : ''}</div><div class="card-body"><div class="detail-grid">
        <div class="k">Nhắc bảo lãnh trước hết hạn</div><div>${o.guarantee_remind_days.join(', ')} ngày<div class="small muted">${s.options_basis.guarantee_remind_days}</div></div>
        <div class="k">Nhắc mốc tiến độ</div><div>${o.milestone_remind_days} ngày trước hạn<div class="small muted">${s.options_basis.milestone_remind_days}</div></div>
        <div class="k">Biên độ cảnh báo</div><div>${o.disburse_tolerance} điểm %<div class="small muted">${s.options_basis.disburse_tolerance}</div></div>
      </div></div></div>
      <div class="card"><div class="card-head">${icon('bar-chart')}<h3>Chỉ tiêu giải ngân lũy kế theo tháng</h3>${can ? html`<div class="actions"><button class="btn sm" data-act="targets">${icon('edit', 'sm')} Sửa</button></div>` : ''}</div><div class="card-body">
        <div class="ipm-targets">${o.disburse_targets.map((v, i) => html`<div><span class="small muted">T${i + 1}</span><b>${v}%</b></div>`)}</div>
        <div class="small muted mt">${s.options_basis.disburse_targets}</div></div></div>
    </div>
    <div class="card mb" id="monitor"><div class="card-head">${icon('columns')}<h3>Mẫu báo cáo giám sát, đánh giá đầu tư (cột hiển thị)</h3>${can ? html`<div class="actions"><button class="btn sm" data-act="monitor">${icon('edit', 'sm')} Chọn cột</button></div>` : ''}</div>
      <div class="card-body"><div class="row wrap">${s.monitor.selected.map((k) => { const c = s.monitor.all.find((x) => x.key === k); return c ? badge(s.monitor.labels[k] || c.label, 'blue') : ''; })}</div>
      <div class="small muted mt">Cột số liệu tài chính chỉ hiện với người có quyền ipm.finance; cột giá trị chỉ hiện với người có quyền ipm.manage hoặc ipm.finance.</div></div></div>
    <h3 class="mb">Danh mục</h3>
    <div class="grid c2">${s.catalogs.map((c) => html`<div class="card"><div class="card-head">${icon('list')}<h3>${c.label}</h3>${c.customized ? badge('Đã tùy chỉnh', 'cyan') : badge('Mặc định', 'gray')}
      ${can ? html`<div class="actions"><button class="btn sm" data-act="cat" data-key="${c.key}">${icon('edit', 'sm')} Sửa</button>${c.customized ? html`<button class="btn sm ghost" data-act="cat-reset" data-key="${c.key}" title="Khôi phục mặc định">${icon('undo', 'sm')}</button>` : ''}</div>` : ''}</div>
      <div class="card-body"><div class="small muted mb">${c.basis}</div>
        <div class="ipm-cat-list">${c.items.slice(0, 40).map((it) => html`<div><span class="ipm-code">${it.code}</span> ${it.name}${c.phased ? html` <span class="small muted">(${m.phases[it.phase] || it.phase})</span>` : ''}</div>`)}${c.items.length > 40 ? html`<div class="small muted">và ${c.items.length - 40} mục khác</div>` : ''}</div></div></div>`)}</div>`);
  on(el, 'click', '[data-act=cat]', (e, t) => { const c = s.catalogs.find((x) => x.key === t.dataset.key); if (c) catalogEditor(c, m, reload); });
  on(el, 'click', '[data-act=cat-reset]', async (e, t) => {
    const c = s.catalogs.find((x) => x.key === t.dataset.key);
    if (!c || !(await confirmDialog(`Khôi phục danh mục “${c.label}” về giá trị mặc định? Các mục đã tùy chỉnh sẽ mất.`, { danger: true, okText: 'Khôi phục' }))) return;
    try { await api.del(`/ipm/settings/catalogs/${c.key}`); toast('Đã khôi phục mặc định', 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=options]', async () => {
    const r = await formModal({
      title: 'Tham số nhắc hạn, cảnh báo', size: 'sm',
      fields: [
        { name: 'guarantee_remind_days', label: 'Nhắc bảo lãnh trước hết hạn (ngày, cách nhau dấu phẩy)', required: true, full: true, help: 'VD: 30, 7 (nhắc một lần ở mỗi mốc)' },
        { name: 'milestone_remind_days', label: 'Nhắc mốc tiến độ trước hạn (ngày, 0 = tắt)', type: 'number', min: 0, max: 60, required: true, full: true },
        { name: 'disburse_tolerance', label: 'Biên độ cảnh báo chậm giải ngân (điểm %)', type: 'number', min: 0, max: 50, step: 0.5, required: true, full: true },
      ],
      values: { guarantee_remind_days: o.guarantee_remind_days.join(', '), milestone_remind_days: o.milestone_remind_days, disburse_tolerance: o.disburse_tolerance },
      onSubmit: async (v) => api.put('/ipm/settings/options', { guarantee_remind_days: String(v.guarantee_remind_days).split(/[,;\s]+/).filter(Boolean).map(Number), milestone_remind_days: v.milestone_remind_days, disburse_tolerance: v.disburse_tolerance }),
    });
    if (r) { toast('Đã lưu tham số', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=targets]', async () => {
    const fields = o.disburse_targets.map((v, i) => ({ name: `t${i + 1}`, label: `Đến hết tháng ${i + 1} (%)`, type: 'number', min: 0, max: 100, step: 0.5, required: true }));
    const values = Object.fromEntries(o.disburse_targets.map((v, i) => [`t${i + 1}`, v]));
    const r = await formModal({
      title: 'Chỉ tiêu giải ngân lũy kế theo tháng', size: 'lg', fields, values, intro: html`<div class="small muted">${s.options_basis.disburse_targets}</div>`,
      onSubmit: async (v) => api.put('/ipm/settings/options', { disburse_targets: Array.from({ length: 12 }, (_, i) => v[`t${i + 1}`]) }),
    });
    if (r) { toast('Đã lưu chỉ tiêu giải ngân', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=monitor]', () => monitorEditor(s, reload));
}

function catalogEditor(cat, m, onSaved) {
  let items = cat.items.map((x) => ({ ...x }));
  const mm = modal({
    title: `Sửa danh mục: ${cat.label}`, size: 'xl', body: html`<div data-body></div>`,
    footer: html`<button class="btn left" data-add type="button">${icon('plus', 'sm')} Thêm dòng</button><button class="btn" data-close type="button">Hủy</button><button class="btn primary" data-save type="button">Lưu danh mục</button>`,
  });
  const body = $('[data-body]', mm.el);
  const draw = () => {
    body.innerHTML = String(html`<div class="small muted mb">${cat.basis}</div><div class="table-wrap"><table class="table ipm-cat-edit"><thead><tr><th>Mã</th>${cat.phased ? html`<th>Giai đoạn</th>` : ''}<th>Tên</th><th>Ghi chú, căn cứ</th><th></th></tr></thead>
      <tbody>${items.map((it, i) => html`<tr data-i="${i}"><td><input data-k="code" value="${it.code || ''}" maxlength="30" aria-label="Mã"></td>
        ${cat.phased ? html`<td><select data-k="phase" aria-label="Giai đoạn">${mapOpts(m.phases).map((o) => html`<option value="${o.value}" ${it.phase === o.value ? raw('selected') : ''}>${o.label}</option>`)}</select></td>` : ''}
        <td><input data-k="name" value="${it.name || ''}" maxlength="300" aria-label="Tên"></td><td><input data-k="note" value="${it.note || ''}" maxlength="500" aria-label="Ghi chú"></td>
        <td class="nowrap"><button class="btn xs ghost" data-up="${i}" type="button" title="Lên">${icon('arrow-up', 'sm')}</button><button class="btn xs ghost" data-down="${i}" type="button" title="Xuống">${icon('arrow-down', 'sm')}</button><button class="btn xs ghost" data-rm="${i}" type="button" title="Xóa dòng">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>`);
  };
  const sync = () => { $$('tr[data-i]', body).forEach((tr) => { const i = Number(tr.dataset.i); $$('[data-k]', tr).forEach((inp) => { items[i][inp.dataset.k] = inp.value; }); }); };
  on(mm.el, 'click', '[data-add]', () => { sync(); items.push({ code: '', name: '', note: '', ...(cat.phased ? { phase: 'prepare' } : {}) }); draw(); const last = $$('tr[data-i]', body).pop(); if (last) $('input', last).focus(); });
  on(mm.el, 'click', '[data-rm]', (e, t) => { sync(); items.splice(Number(t.dataset.rm), 1); draw(); });
  on(mm.el, 'click', '[data-up]', (e, t) => { sync(); const i = Number(t.dataset.up); if (i > 0) [items[i - 1], items[i]] = [items[i], items[i - 1]]; draw(); });
  on(mm.el, 'click', '[data-down]', (e, t) => { sync(); const i = Number(t.dataset.down); if (i < items.length - 1) [items[i + 1], items[i]] = [items[i], items[i + 1]]; draw(); });
  on(mm.el, 'click', '[data-save]', async (e, t) => {
    sync();
    const clean = items.filter((x) => String(x.code || '').trim() || String(x.name || '').trim());
    t.disabled = true;
    try { await api.put(`/ipm/settings/catalogs/${cat.key}`, { items: clean }); toast('Đã lưu danh mục', 'success'); mm.close(); onSaved(); } catch (err) { toastError(err); t.disabled = false; }
  });
  draw();
}

function monitorEditor(s, onSaved) {
  const sel = new Set(s.monitor.selected);
  const mm = modal({
    title: 'Chọn cột báo cáo giám sát, đánh giá đầu tư', size: 'lg',
    body: html`<div class="small muted mb">Đánh dấu cột cần hiển thị; có thể đổi tên cột theo mẫu biểu cấp trên yêu cầu (để trống: dùng tên mặc định).</div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Hiển thị</th><th>Cột mặc định</th><th>Tên cột trên báo cáo</th></tr></thead><tbody>
      ${s.monitor.all.map((c) => html`<tr><td class="center"><input type="checkbox" data-col="${c.key}" ${sel.has(c.key) ? raw('checked') : ''} aria-label="${c.label}"></td><td>${c.label}${c.finance ? html` ${badge('Tài chính', 'orange')}` : ''}</td>
        <td><input data-label="${c.key}" value="${s.monitor.labels[c.key] || ''}" placeholder="${c.label}" maxlength="200" aria-label="Tên cột"></td></tr>`)}</tbody></table></div>`,
    footer: html`<button class="btn" data-close type="button">Hủy</button><button class="btn primary" data-save type="button">Lưu mẫu báo cáo</button>`,
  });
  on(mm.el, 'click', '[data-save]', async (e, t) => {
    // Giữ thứ tự cột theo danh sách mặc định
    const keys = s.monitor.all.map((c) => c.key).filter((k) => $(`[data-col="${k}"]`, mm.el).checked);
    const labels = {};
    $$('[data-label]', mm.el).forEach((inp) => { if (inp.value.trim()) labels[inp.dataset.label] = inp.value.trim(); });
    t.disabled = true;
    try { await api.put('/ipm/settings/monitor-columns', { keys, labels }); toast('Đã lưu mẫu báo cáo', 'success'); mm.close(); onSaved(); } catch (err) { toastError(err); t.disabled = false; }
  });
}

export default {
  routes: [
    { path: '/ipm', render: projectsPage },
    { path: '/ipm/projects/:id', render: projectPage },
    { path: '/ipm/packages', render: packagesPage },
    { path: '/ipm/contracts', render: contractsPage },
    { path: '/ipm/contracts/:id', render: contractPage },
    { path: '/ipm/contractors', render: contractorsPage },
    { path: '/ipm/contractors/:id', render: contractorPage },
    { path: '/ipm/capital', render: capitalPage },
    { path: '/ipm/reports', render: reportsPage },
    { path: '/ipm/settings', render: settingsPage },
  ],
};
