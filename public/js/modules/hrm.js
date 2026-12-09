// Giao diện module HỒ SƠ NHÂN SỰ: danh sách (HR, Ban Giám đốc, trưởng phòng), hồ sơ nhiều thẻ
// (thông tin chung, hợp đồng, quá trình công tác, diễn biến lương, khen thưởng – kỷ luật, đào tạo – bồi dưỡng,
// nghỉ phép, gia đình, giấy tờ, quyết định, đề xuất), báo cáo cơ cấu – biến động – hợp đồng sắp hết hạn – nâng lương,
// xuất “Danh sách trích ngang”, vị trí việc làm và định biên, giấy tờ nhân sự, đề xuất cập nhật thông tin,
// quyết định nhân sự có hiệu lực, tạm nghỉ, mẫu văn bản Word, danh mục.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, avatar, userCell, badge, fmtDate, fmtDateTime, fmtNum, fmtSize, pageHead, tabs, empty, modal, formModal, confirmDialog,
  promptDialog, toast, toastError, download, qs, todayStr, daysLeft, progressBar, pager, loadCss,
} from '../core/ui.js';
import { mountAttachments, mountComments } from '../core/components.js';

const STAFF_TYPES = { vien_chuc: 'Viên chức', hdld: 'Hợp đồng lao động', hd111: 'Hợp đồng theo NĐ 111/2022/NĐ-CP' };
const GRADE_GROUPS = {
  high: 'Chuyên viên / ngạch trình độ đại học trở lên (3 năm)',
  low: 'Nhân viên / ngạch dưới đại học (2 năm)',
  none: 'Lương thỏa thuận – không nâng bậc định kỳ',
};
const WORK_STATUS = { working: ['Đang làm việc', 'green'], leave: ['Đang tạm nghỉ', 'orange'], resigned: ['Đã thôi việc', 'gray'], retired: ['Đã nghỉ hưu', 'gray'] };
const JP_GROUPS = { leader: 'Lãnh đạo, quản lý', professional: 'Chuyên môn, nghiệp vụ', support: 'Hỗ trợ, phục vụ' };
const CF_TYPES = { text: 'Văn bản', number: 'Số', date: 'Ngày', select: 'Chọn một', multiselect: 'Chọn nhiều', bool: 'Có/không' };
const CR_STATUS = { pending: ['Chờ duyệt', 'orange'], approved: ['Đã duyệt', 'green'], rejected: ['Từ chối', 'red'], cancelled: ['Đã hủy', 'gray'] };
const DEC_STATUS = { pending: ['Chờ hiệu lực', 'orange'], applied: ['Đã áp dụng', 'green'], cancelled: ['Đã hủy', 'gray'] };
const LEAVE_STATUS = { scheduled: ['Sắp nghỉ', 'blue'], on_leave: ['Đang nghỉ', 'orange'], returned: ['Đã trở lại làm việc', 'green'], cancelled: ['Đã hủy', 'gray'] };
const DOC_STATUS = { expiring: ['Sắp hết hạn', 'orange'], expired: ['Đã hết hạn', 'red'], valid: ['Còn hạn', 'green'], noexpiry: ['Không thời hạn', 'gray'] };
const EDU = ['Tiến sĩ', 'Thạc sĩ', 'Đại học', 'Cao đẳng', 'Trung cấp', 'Sơ cấp', 'Trung học phổ thông', 'Trung học cơ sở'];
const LLCT = ['Cao cấp', 'Trung cấp', 'Sơ cấp', 'Chưa qua đào tạo'];
const QLNN = ['Chuyên viên cao cấp', 'Chuyên viên chính', 'Chuyên viên', 'Cán sự', 'Chưa qua bồi dưỡng'];
const opts = (list, cur) => [...new Set([...list, ...(cur && !list.includes(cur) ? [cur] : [])])].map((x) => ({ value: x, label: x }));
const mapOpts = (m) => Object.entries(m).map(([value, v]) => ({ value, label: Array.isArray(v) ? v[0] : v }));
const isManage = () => store.can('hrm.manage');
/** Dữ liệu nhạy cảm: cần ĐÚNG quyền hrm.manage (quản trị '*' không tự có) — máy chủ kiểm tra lại. */
const isHr = () => !!store.me && (store.me.perms || []).includes('hrm.manage');
const canAll = () => store.can('hrm.view_all') || isManage();
const canList = () => canAll() || store.me.managedDeptIds.length > 0;
const dash = (v) => (v === null || v === undefined || v === '' ? html`<span class="muted">—</span>` : v);
const coef = (v) => (v === null || v === undefined ? '' : fmtNum(v, 2));
const sb = (map, v) => { const m = map[v] || [v || '—', 'gray']; return badge(m[0], m[1]); };
const opt = (v, l, cur) => html`<option value="${v}" ${String(cur ?? '') === String(v) ? raw('selected') : ''}>${l}</option>`;
const css = () => loadCss('/css/m-hrm.css');
const fileLinks = (files) => (files || []).map((f) => html`<div class="file-row">${icon('paperclip', 'sm')}<a class="name" href="/api/files/${f.id}" target="_blank" rel="noopener">${f.original_name}</a><span class="muted small">${fmtSize(f.size)}</span></div>`);

let cache = {};
async function cached(key, fn) { if (!cache[key]) cache[key] = await fn(); return cache[key]; }
const drop = (...keys) => keys.forEach((k) => { delete cache[k]; });
const positionsList = () => cached('positions', () => api.get('/hrm/positions').then((r) => r.rows));
const docTypes = () => cached('doctypes', () => api.get('/hrm/doc-types'));
const contractTypes = () => cached('ctypes', () => api.get('/hrm/contract-types'));
const leaveReasons = () => cached('reasons', () => api.get('/hrm/leave-reasons'));
const customDefs = () => cached('cf', () => api.get('/hrm/custom-fields').then((r) => r.rows));
const decMeta = () => cached('decmeta', () => api.get('/hrm/decisions/meta'));

/** Thanh chuyển trang của bộ phận tổ chức – nhân sự. */
function hrNav(active) {
  if (!canList() && !isHr()) return '';
  const items = [
    { key: 'list', label: 'Hồ sơ', href: '#/hrm', icon: 'users' },
    { key: 'positions', label: 'Vị trí việc làm', href: '#/hrm/positions', icon: 'briefcase' },
    isHr() ? { key: 'documents', label: 'Giấy tờ', href: '#/hrm/documents', icon: 'file-text' } : null,
    isHr() || isManage() ? { key: 'changes', label: 'Đề xuất cập nhật', href: '#/hrm/changes', icon: 'edit' } : null,
    { key: 'decisions', label: 'Quyết định', href: '#/hrm/decisions', icon: 'award' },
    { key: 'leaves', label: 'Tạm nghỉ', href: '#/hrm/leaves', icon: 'umbrella' },
    isManage() ? { key: 'templates', label: 'Mẫu văn bản', href: '#/hrm/templates', icon: 'file' } : null,
    { key: 'reports', label: 'Báo cáo', href: '#/hrm/reports', icon: 'pie-chart' },
    { key: 'movement', label: 'Biến động', href: '#/hrm/movement', icon: 'activity' },
    isManage() ? { key: 'settings', label: 'Danh mục', href: '#/hrm/settings', icon: 'settings' } : null,
  ].filter(Boolean);
  return html`<div class="hrm-nav">${tabs(items, active)}</div>`;
}

/** Trường hồ sơ theo nhóm — khớp với máy chủ (server/modules/hrm/service.js). */
function personalFields() {
  return [
    { name: 'birth_place', label: 'Nơi sinh' }, { name: 'hometown', label: 'Quê quán' },
    { name: 'ethnicity', label: 'Dân tộc' }, { name: 'religion', label: 'Tôn giáo' },
    { name: 'permanent_address', label: 'Nơi thường trú', full: true }, { name: 'current_address', label: 'Chỗ ở hiện nay', full: true },
    { name: 'emergency_name', label: 'Người liên hệ khẩn cấp' }, { name: 'emergency_relation', label: 'Quan hệ' },
    { name: 'emergency_phone', label: 'Điện thoại liên hệ khẩn cấp' }, { name: 'unions', label: 'Đoàn thể (Công đoàn, Đoàn TN…)' },
  ];
}
function sensitiveFields() {
  return [
    { name: 'id_number', label: 'Số CCCD' }, { name: 'id_issue_date', label: 'Ngày cấp', type: 'date' },
    { name: 'id_issue_place', label: 'Nơi cấp', full: true },
    { name: 'social_insurance_no', label: 'Mã số BHXH' }, { name: 'tax_code', label: 'Mã số thuế cá nhân' },
    { name: 'bank_account', label: 'Số tài khoản ngân hàng' }, { name: 'bank_name', label: 'Ngân hàng, chi nhánh' },
  ];
}
function qualificationFields(p) {
  return [
    { name: 'education_level', label: 'Trình độ chuyên môn', type: 'select', options: opts(EDU, p.education_level) }, { name: 'major', label: 'Chuyên ngành' },
    { name: 'political_theory', label: 'Lý luận chính trị', type: 'select', options: opts(LLCT, p.political_theory) },
    { name: 'state_mgmt', label: 'Quản lý nhà nước', type: 'select', options: opts(QLNN, p.state_mgmt) },
    { name: 'it_level', label: 'Tin học' }, { name: 'foreign_language', label: 'Ngoại ngữ' },
    { name: 'party_date', label: 'Ngày vào Đảng', type: 'date' },
  ];
}
function employmentFields(positions = [], reasons = []) {
  return [
    { name: 'staff_type', label: 'Loại nhân sự', type: 'select', options: mapOpts(STAFF_TYPES) },
    { name: 'job_position_id', label: 'Vị trí việc làm (danh mục)', type: 'select', numeric: true, options: positions.map((x) => ({ value: x.id, label: `${x.code} ${x.name}` })), help: 'Chọn từ danh mục vị trí việc làm; tên vị trí được ghi lại vào hồ sơ' },
    { name: 'job_position', label: 'Vị trí việc làm (ghi chữ)' },
    { name: 'rank_title', label: 'Chức danh nghề nghiệp / ngạch' }, { name: 'rank_code', label: 'Mã ngạch / mã CDNN' },
    { name: 'salary_step', label: 'Bậc lương', type: 'number', min: 0 }, { name: 'salary_coef', label: 'Hệ số lương', type: 'number', step: 0.01, min: 0 },
    { name: 'step_date', label: 'Ngày hưởng bậc hiện tại', type: 'date' }, { name: 'recruited_at', label: 'Ngày tuyển dụng', type: 'date' },
    { name: 'grade_group', label: 'Nhóm chu kỳ nâng bậc', type: 'select', placeholder: '— Tự xác định theo chức danh —', options: mapOpts(GRADE_GROUPS) },
    { name: 'raise_cycle_months', label: 'Chu kỳ nâng bậc riêng (tháng)', type: 'number', min: 0, help: 'Để trống = theo nhóm / loại nhân sự' },
    { name: 'raise_delay_months', label: 'Kéo dài thời hạn nâng bậc (tháng)', type: 'number', min: 0, help: 'Do kỷ luật / không hoàn thành nhiệm vụ' },
    { name: 'position_allowance', label: 'Phụ cấp chức vụ (hệ số)', type: 'number', step: 0.01, min: 0 },
    { name: 'seniority_pct', label: 'Phụ cấp thâm niên vượt khung (%)', type: 'number', step: 1, min: 0, max: 100 },
    { name: 'other_allowance', label: 'Phụ cấp khác', full: true },
    { name: 'work_status', label: 'Tình trạng làm việc', type: 'select', placeholder: 'Đang làm việc', options: mapOpts(WORK_STATUS), help: 'Thường tự cập nhật theo quyết định nhân sự và tạm nghỉ' },
    { name: 'left_at', label: 'Ngày nghỉ việc', type: 'date' },
    { name: 'leave_reason_id', label: 'Lý do nghỉ việc', type: 'select', numeric: true, options: reasons.map((x) => ({ value: x.id, label: x.name })) },
    { name: 'left_note', label: 'Ghi chú nghỉ việc', full: true },
    { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
  ];
}
/** Trường tùy chỉnh → trường biểu mẫu (tên cf_<id>). */
function customFormFields(defs, { required = true } = {}) {
  return defs.map((f) => {
    const base = { name: `cf_${f.id}`, label: `${f.label}${f.sensitive ? ' (nhạy cảm)' : ''}`, required: required && !!f.required, help: f.help || undefined };
    if (f.field_type === 'number') return { ...base, type: 'number', step: 'any' };
    if (f.field_type === 'date') return { ...base, type: 'date' };
    if (f.field_type === 'select') return { ...base, type: 'select', options: f.options.map((o) => ({ value: o, label: o })) };
    if (f.field_type === 'multiselect') return { ...base, type: 'checks', options: f.options.map((o) => ({ value: o, label: o })) };
    if (f.field_type === 'bool') return { ...base, type: 'select', options: [{ value: '1', label: 'Có' }, { value: '0', label: 'Không' }] };
    return { ...base, full: true };
  });
}
const cfValues = (custom) => Object.fromEntries((custom || []).map((f) => [`cf_${f.id}`, f.field_type === 'bool' ? (f.value === null || f.value === undefined ? '' : String(f.value)) : f.value]));
function splitCustom(v) {
  const out = {}; const custom = {};
  for (const [k, x] of Object.entries(v)) {
    if (k.startsWith('cf_')) custom[k.slice(3)] = Array.isArray(x) ? x : (x === undefined ? null : x);
    else if (!k.startsWith('_s')) out[k] = x;
  }
  if (Object.keys(custom).length) out.custom = custom;
  return out;
}
const cfText = (f) => {
  const v = f.value;
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return '';
  if (Array.isArray(v)) return v.join(', ');
  if (f.field_type === 'bool') return v ? 'Có' : 'Không';
  if (f.field_type === 'date') return fmtDate(v);
  return String(v);
};

// ------------------------------------------------------------------ Thẻ con (bảng + biểu mẫu)
const SUBS = {
  contracts: {
    label: 'Hợp đồng', icon: 'file-text', add: 'Thêm hợp đồng',
    fields: (row, types = []) => [
      { name: 'contract_no', label: 'Số hợp đồng' },
      { name: 'contract_type_id', label: 'Loại hợp đồng', type: 'select', required: true, numeric: true, options: types.map((t) => ({ value: t.id, label: t.name })), help: 'Số ngày nhắc trước khi hết hạn theo loại hợp đồng (Danh mục)' },
      { name: 'signed_date', label: 'Ngày ký', type: 'date' }, { name: 'start_date', label: 'Hiệu lực từ ngày', type: 'date', required: true },
      { name: 'end_date', label: 'Đến ngày (để trống nếu không xác định thời hạn)', type: 'date' },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      row ? null : { name: 'file_ids', label: 'Tệp hợp đồng (bản chụp, bản ký số)', type: 'files' },
    ].filter(Boolean),
    head: ['Số / loại hợp đồng', 'Ngày ký', 'Hiệu lực', 'Thời hạn', 'Ghi chú', ''],
    row: (c) => {
      const dl = c.end_date ? daysLeft(c.end_date) : null;
      const st = c.end_date === null ? badge('Không xác định thời hạn', 'green') : dl < 0 ? badge(`Đã hết hạn ${-dl} ngày`, 'gray') : dl <= 30 ? badge(`Còn ${dl} ngày`, 'red') : badge(`Còn ${dl} ngày`, 'green');
      return html`<td><div class="bold">${c.contract_no || '—'}</div><div class="small muted">${c.contract_type || ''}</div></td><td class="nowrap">${fmtDate(c.signed_date)}</td>
        <td class="nowrap">${fmtDate(c.start_date)} – ${c.end_date ? fmtDate(c.end_date) : '…'}</td><td>${st}</td><td class="small">${c.note || ''}</td>
        <td class="nowrap"><button class="btn xs" data-cfiles="${c.id}">${icon('paperclip', 'sm')} Tệp (${c.file_count || 0})</button></td>`;
    },
  },
  work: {
    label: 'Quá trình công tác', icon: 'briefcase', add: 'Thêm quá trình',
    fields: () => [
      { name: 'from_date', label: 'Từ ngày', type: 'date', required: true }, { name: 'to_date', label: 'Đến ngày (để trống = đến nay)', type: 'date' },
      { name: 'unit', label: 'Cơ quan, đơn vị', required: true, full: true }, { name: 'position', label: 'Chức vụ, chức danh' },
      { name: 'decision_no', label: 'Số quyết định (bổ nhiệm, điều động…)' }, { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ],
    head: ['Thời gian', 'Cơ quan, đơn vị', 'Chức vụ, chức danh', 'Số quyết định', 'Ghi chú'],
    row: (w) => html`<td class="nowrap">${fmtDate(w.from_date)} – ${w.to_date ? fmtDate(w.to_date) : 'nay'}</td><td>${w.unit || ''}</td><td>${w.position || ''}</td><td class="small">${w.decision_no || ''}</td><td class="small">${w.note || ''}</td>`,
  },
  salary: {
    label: 'Diễn biến lương', icon: 'bar-chart', add: 'Thêm mốc lương',
    fields: () => [
      { name: 'effective_date', label: 'Ngày hưởng', type: 'date', required: true }, { name: 'decision_no', label: 'Số quyết định' },
      { name: 'rank_title', label: 'Ngạch / chức danh nghề nghiệp' }, { name: 'rank_code', label: 'Mã ngạch' },
      { name: 'step', label: 'Bậc', type: 'number', min: 0 }, { name: 'coef', label: 'Hệ số', type: 'number', step: 0.01, min: 0 },
      { name: 'seniority_pct', label: 'Thâm niên vượt khung (%)', type: 'number', min: 0, max: 100 },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      { name: 'apply_to_profile', label: 'Cập nhật hồ sơ', type: 'checkbox', checkLabel: 'Đồng bộ ngạch, bậc, hệ số, ngày hưởng bậc trong hồ sơ theo mốc mới nhất', value: true },
    ],
    head: ['Ngày hưởng', 'Ngạch / CDNN', 'Mã ngạch', 'Bậc', 'Hệ số', 'TNVK (%)', 'Số quyết định', 'Ghi chú'],
    row: (s) => html`<td class="nowrap">${fmtDate(s.effective_date)}</td><td>${s.rank_title || ''}</td><td>${s.rank_code || ''}</td><td class="num">${s.step ?? ''}</td><td class="num bold">${coef(s.coef)}</td><td class="num">${s.seniority_pct ?? ''}</td><td class="small">${s.decision_no || ''}</td><td class="small">${s.note || ''}</td>`,
  },
  rewards: {
    label: 'Khen thưởng – Kỷ luật', icon: 'award', add: 'Thêm khen thưởng / kỷ luật',
    fields: () => [
      { name: 'kind', label: 'Loại', type: 'radio', required: true, full: true, options: [{ value: 'reward', label: 'Khen thưởng' }, { value: 'discipline', label: 'Kỷ luật' }] },
      { name: 'date', label: 'Ngày quyết định', type: 'date', required: true }, { name: 'decision_no', label: 'Số quyết định' },
      { name: 'form', label: 'Hình thức', required: true, placeholder: 'Giấy khen, Bằng khen, Chiến sĩ thi đua… / Khiển trách, Cảnh cáo…' },
      { name: 'level', label: 'Cấp quyết định', placeholder: 'Giám đốc Ban QLDA; Chủ tịch UBND phường…' },
      { name: 'reason', label: 'Thành tích / lý do', type: 'textarea', rows: 3 },
    ],
    head: ['Loại', 'Ngày', 'Số quyết định', 'Hình thức', 'Thành tích / lý do', 'Cấp quyết định'],
    row: (x) => html`<td>${x.kind === 'discipline' ? badge('Kỷ luật', 'red') : badge('Khen thưởng', 'green')}</td><td class="nowrap">${fmtDate(x.date)}</td><td class="small">${x.decision_no || ''}</td>
      <td class="bold">${x.form || ''}</td><td class="small">${x.reason || ''}</td><td class="small">${x.level || ''}</td>`,
  },
  trainings: {
    label: 'Đào tạo – Bồi dưỡng', icon: 'book', add: 'Thêm khóa đào tạo',
    fields: () => [
      { name: 'course', label: 'Tên khóa học / chương trình', required: true, full: true }, { name: 'institution', label: 'Cơ sở đào tạo', full: true },
      { name: 'from_date', label: 'Từ ngày', type: 'date' }, { name: 'to_date', label: 'Đến ngày', type: 'date' },
      { name: 'certificate', label: 'Văn bằng, chứng chỉ' }, { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ],
    head: ['Khóa học', 'Cơ sở đào tạo', 'Thời gian', 'Văn bằng, chứng chỉ', 'Ghi chú'],
    row: (x) => html`<td class="bold">${x.course || ''}</td><td>${x.institution || ''}</td><td class="nowrap">${fmtDate(x.from_date)}${x.to_date ? ` – ${fmtDate(x.to_date)}` : ''}</td><td>${x.certificate || ''}</td><td class="small">${x.note || ''}</td>`,
  },
};

// ------------------------------------------------------------------ Danh sách
async function listPage(el, ctx) {
  if (!canList()) { ctx.navigate(`/hrm/${store.me.id}`); return; }
  css();
  ctx.setTitle('Hồ sơ nhân sự');
  const q = ctx.query;
  const [rows, positions, cfs] = await Promise.all([
    api.get('/hrm/people', { q: q.q, department_id: q.department_id, staff_type: q.staff_type, status: q.status, job_position_id: q.job_position_id, work_status: q.work_status, cf: q.cf, cfv: q.cfv }),
    positionsList(), customDefs(),
  ]);
  const page = Math.max(1, Number(q.page) || 1); const size = 50;
  const shown = rows.slice((page - 1) * size, page * size);
  const cfSel = cfs.find((f) => String(f.id) === String(q.cf));
  el.innerHTML = String(html`${pageHead({
    title: 'Hồ sơ nhân sự', sub: canAll() ? 'Toàn cơ quan' : 'Phòng tôi quản lý',
    actions: html`<a class="btn" href="#/hrm/${store.me.id}">${icon('user', 'sm')} Hồ sơ của tôi</a>
      ${isHr() ? html`<button class="btn" data-act="import">${icon('upload', 'sm')} Nhập từ Excel</button>` : ''}
      <button class="btn" data-act="export">${icon('download', 'sm')} Danh sách trích ngang (Excel)</button>`,
  })}
  ${hrNav('list')}
  <div class="filters">
    <input type="search" placeholder="Tìm tên, mã, vị trí việc làm, ngạch…" value="${q.q || ''}" data-f="q">
    <select data-f="department_id"><option value="">Tất cả phòng ban</option>${store.depts.map((d) => opt(d.id, d.name, q.department_id))}</select>
    <select data-f="staff_type"><option value="">Mọi loại nhân sự</option>${Object.entries(STAFF_TYPES).map(([k, l]) => opt(k, l, q.staff_type))}</select>
    <select data-f="job_position_id"><option value="">Mọi vị trí việc làm</option>${positions.map((p) => opt(p.id, `${p.code} ${p.name}`, q.job_position_id))}</select>
    <select data-f="work_status"><option value="">Mọi tình trạng</option>${Object.entries(WORK_STATUS).map(([k, [l]]) => opt(k, l, q.work_status))}</select>
    <select data-f="status"><option value="">Tài khoản đang hoạt động</option>${opt('all', 'Kể cả tài khoản đã khóa', q.status)}</select>
    ${cfs.length ? html`<select data-f="cf"><option value="">Lọc theo trường tùy chỉnh</option>${cfs.map((f) => opt(f.id, f.label, q.cf))}</select>
      ${cfSel ? (['select', 'multiselect', 'bool'].includes(cfSel.field_type)
    ? html`<select data-f="cfv"><option value="">— Giá trị —</option>${(cfSel.field_type === 'bool' ? [['1', 'Có'], ['0', 'Không']] : cfSel.options.map((o) => [o, o])).map(([v, l]) => opt(v, l, q.cfv))}</select>`
    : html`<input data-f="cfv" placeholder="Giá trị" value="${q.cfv || ''}" ${cfSel.field_type === 'date' ? raw('type="date"') : ''}>`) : ''}` : ''}
    <span class="ml-auto small muted">${rows.length} người</span>
  </div>
  ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Họ và tên</th><th>Phòng</th><th>Chức vụ / vị trí việc làm</th><th>Loại nhân sự</th><th>Ngạch – bậc – hệ số</th><th>Nâng bậc dự kiến</th><th>Hợp đồng đến</th><th>Ngày sinh</th></tr></thead>
    <tbody>${shown.map((x) => {
      const dl = x.contract_end ? daysLeft(x.contract_end) : null;
      const nr = x.next_raise ? daysLeft(x.next_raise) : null;
      const ws = x.work_status && x.work_status !== 'working' ? WORK_STATUS[x.work_status] : null;
      return html`<tr class="clickable" data-uid="${x.id}"><td>${userCell(x.id, x.status !== 'active' ? 'Đã khóa' : '')}${ws ? html` ${badge(ws[0], ws[1])}` : ''}</td><td class="small">${x.department_name || ''}</td>
        <td><div>${x.title || x.position_name || ''}</div><div class="small muted">${x.job_position_name || x.job_position || ''}</div></td>
        <td class="small">${STAFF_TYPES[x.staff_type] || html`<span class="muted">—</span>`}</td>
        <td class="small">${x.rank_title || ''}${x.salary_step ? `, bậc ${x.salary_step}` : ''}${x.salary_coef ? `, ${coef(x.salary_coef)}` : ''}</td>
        <td class="nowrap">${x.next_raise ? html`<span class="${nr <= 60 ? 'text-warning bold' : ''}">${fmtDate(x.next_raise)}</span>` : html`<span class="muted">—</span>`}</td>
        <td class="nowrap">${x.contract_end ? html`<span class="${dl <= 30 ? 'text-danger bold' : ''}">${fmtDate(x.contract_end)}</span>` : html`<span class="muted">—</span>`}</td>
        <td class="small nowrap">${fmtDate(x.birth_date)}${x.gender ? `, ${x.gender}` : ''}</td></tr>`;
    })}</tbody></table></div>${rows.length > size ? pager({ page, size, total: rows.length }) : ''}` : html`<div class="card">${empty('Không có hồ sơ phù hợp', 'users')}</div>`}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => {
    const patch = { page: '' }; $$('[data-f]', el).forEach((x) => { patch[x.dataset.f] = x.value; });
    if (i.dataset.f === 'cf') patch.cfv = '';
    ctx.setQuery(patch, { replace: true });
  }));
  on(el, 'click', '[data-page]', (e, b) => ctx.setQuery({ page: b.dataset.page }, { replace: true }));
  on(el, 'click', '[data-uid]', (e, t) => ctx.navigate(`/hrm/${t.dataset.uid}`));
  on(el, 'click', '[data-act=export]', () => download(`/api/hrm/export${qs({ department_id: q.department_id, staff_type: q.staff_type, job_position_id: q.job_position_id, work_status: q.work_status, q: q.q, cf: q.cf, cfv: q.cfv, format: 'xlsx' })}`));
  on(el, 'click', '[data-act=import]', () => importDialog(() => ctx.setQuery({}, { replace: true })));
}

/** Nhập hồ sơ từ Excel: tải mẫu, tải tệp, kiểm tra (trùng CCCD, mã số BHXH kể cả người đã nghỉ), ghi. */
function importDialog(done) {
  let fileId = null;
  const m = modal({
    title: 'Nhập hồ sơ nhân sự từ Excel', size: 'lg',
    body: html`<div class="small mb">Cột bắt buộc “Mã nhân sự” (mã nhân viên hoặc tên đăng nhập); các cột khác đặt tên theo nhãn trường hồ sơ. Ngày ghi dạng dd/mm/yyyy.
      Hệ thống kiểm tra trùng số CCCD, mã số BHXH với mọi hồ sơ (kể cả người đã nghỉ) và giữa các dòng trong tệp.</div>
      <div class="row mb"><button class="btn sm" data-tpl>${icon('download', 'sm')} Tải tệp mẫu</button></div>
      <div data-up></div><div data-res class="mt"></div>`,
    footer: html`<button class="btn" data-close>Đóng</button><button class="btn" data-check>Kiểm tra</button><button class="btn primary" data-apply disabled>Ghi vào hồ sơ</button>`,
  });
  const up = $('[data-up]', m.el);
  up.innerHTML = String(html`<input type="file" accept=".xlsx" data-file>`);
  const res = $('[data-res]', m.el);
  $('[data-tpl]', m.el).addEventListener('click', () => download('/api/hrm/import/template'));
  const run = async (dry) => {
    try {
      if (!fileId) {
        const f = $('[data-file]', m.el).files;
        if (!f || !f.length) { toast('Chọn tệp Excel', 'warning'); return; }
        fileId = (await api.upload(f))[0].id;
      }
      const r = await api.post('/hrm/import', { file_id: fileId, dry_run: dry });
      res.innerHTML = String(html`<div class="mb">${dry ? 'Kết quả kiểm tra' : 'Kết quả ghi'}: ${r.total} dòng, hợp lệ ${r.valid}${dry ? '' : `, đã ghi ${r.applied}`}.
        ${r.unknown_columns.length ? html`<div class="small text-warning">Cột không nhận diện (bỏ qua): ${r.unknown_columns.join(', ')}</div>` : ''}</div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Dòng</th><th>Mã</th><th>Họ và tên</th><th>Số trường</th><th>Kết quả</th></tr></thead><tbody>
        ${r.rows.map((x) => html`<tr><td>${x.row}</td><td>${x.code}</td><td>${x.full_name || ''}</td><td class="num">${x.fields}</td>
          <td>${x.errors.length ? html`<span class="text-danger small">${x.errors.join('; ')}</span>` : (x.applied ? badge('Đã ghi', 'green') : badge('Hợp lệ', 'blue'))}</td></tr>`)}</tbody></table></div>`);
      $('[data-apply]', m.el).disabled = !dry || !r.valid;
      if (!dry) { toast(`Đã ghi ${r.applied} hồ sơ`, 'success'); if (done) done(); }
    } catch (e) { toastError(e); }
  };
  $('[data-file]', m.el).addEventListener('change', () => { fileId = null; $('[data-apply]', m.el).disabled = true; res.innerHTML = ''; });
  $('[data-check]', m.el).addEventListener('click', () => run(true));
  $('[data-apply]', m.el).addEventListener('click', () => run(false));
}

// ------------------------------------------------------------------ Hồ sơ chi tiết
async function profilePage(el, ctx) {
  css();
  const uid = Number(ctx.params.userId);
  const d = await api.get(`/hrm/people/${uid}`);
  const u = d.user; const p = d.profile; const perm = d.perm;
  ctx.setTitle(`Hồ sơ – ${u.full_name}`);
  const tab = ctx.query.tab || 'general';
  const reload = () => { drop('cf'); ctx.setQuery({}, { replace: true }); };
  const isSelf = uid === store.me.id;
  const tabItems = [
    { key: 'general', label: 'Thông tin chung', icon: 'user' },
    { key: 'contracts', label: 'Hợp đồng', count: d.contracts.length },
    { key: 'work', label: 'Quá trình công tác', count: d.work.length },
    { key: 'salary', label: 'Diễn biến lương', count: d.salary.length },
    { key: 'rewards', label: 'Khen thưởng – Kỷ luật', count: d.rewards.length },
    { key: 'trainings', label: 'Đào tạo – Bồi dưỡng', count: d.trainings.length },
    store.hasModule('timeoff') ? { key: 'leave', label: 'Nghỉ phép' } : null,
    perm.family ? { key: 'family', label: 'Gia đình', count: d.counts.dependents, icon: 'lock' } : null,
    perm.files || perm.documents ? { key: 'files', label: 'Giấy tờ', count: d.counts.documents, icon: 'lock' } : null,
    { key: 'decisions', label: 'Quyết định, tạm nghỉ', count: d.counts.decisions },
    perm.changes ? { key: 'changes', label: 'Đề xuất cập nhật', count: d.counts.changes_pending || null } : null,
  ].filter(Boolean).map((t) => ({ ...t, href: `#/hrm/${uid}${qs({ tab: t.key === 'general' ? '' : t.key })}` }));
  const nr = d.next_raise;
  const cc = d.current_contract;
  const ws = WORK_STATUS[p.work_status || 'working'];
  const lv = d.active_leave;
  el.innerHTML = String(html`${pageHead({
    crumbs: canList() ? html`<a href="#/hrm">Hồ sơ nhân sự</a>` : html`Hồ sơ nhân sự`,
    title: html`${u.full_name}`, sub: html`${u.title || u.position_name || ''}${u.department_name ? `, ${u.department_name}` : ''}${u.status !== 'active' ? ', Tài khoản đã khóa' : ''}`,
    actions: html`${perm.manage ? html`<button class="btn primary" data-act="edit-all">${icon('edit', 'sm')} Sửa hồ sơ</button>` : ''}
      ${perm.edit_self && !perm.manage ? html`<button class="btn primary" data-act="edit-self">${icon('edit', 'sm')} Cập nhật thông tin cá nhân</button>` : ''}
      ${isManage() ? html`<button class="btn" data-act="decision">${icon('award', 'sm')} Lập quyết định</button><button class="btn" data-act="gen">${icon('file', 'sm')} Tạo văn bản</button>` : ''}
      <button class="btn ghost" data-act="print" title="In">${icon('printer', 'sm')}</button>`,
  })}
  <div class="card card-body mb"><div class="row wrap" style="gap:16px">${avatar(u, 'xl')}
    <div class="grow" style="min-width:220px"><div class="detail-grid">
      <div class="k">Ngày sinh, giới tính</div><div>${dash(fmtDate(u.birth_date))}${u.gender ? `, ${u.gender}` : ''}</div>
      <div class="k">Loại nhân sự</div><div>${dash(STAFF_TYPES[p.staff_type])}</div>
      <div class="k">Tình trạng</div><div>${badge(ws[0], ws[1])}${lv ? html` <span class="small muted">${lv.status === 'scheduled' ? 'từ' : 'đến'} ${fmtDate(lv.status === 'scheduled' ? lv.start_date : lv.expected_end)}</span>` : ''}${p.left_at ? html` <span class="small muted">từ ${fmtDate(p.left_at)}${d.leave_reason ? `, ${d.leave_reason}` : ''}</span>` : ''}</div>
      <div class="k">Ngày vào làm</div><div>${dash(fmtDate(u.joined_at))}</div></div></div>
    <div class="grow" style="min-width:220px"><div class="detail-grid">
      <div class="k">Vị trí việc làm</div><div>${d.job_position ? html`<a href="#/hrm/positions?id=${d.job_position.id}">${d.job_position.code} ${d.job_position.name}</a>` : dash(p.job_position)}</div>
      <div class="k">Ngạch – bậc – hệ số</div><div>${p.rank_title || '—'}${p.salary_step ? `, bậc ${p.salary_step}` : ''}${p.salary_coef ? `, hệ số ${coef(p.salary_coef)}` : ''}</div>
      <div class="k">Nâng bậc dự kiến</div><div>${nr.date ? html`<b class="${daysLeft(nr.date) <= 60 ? 'text-warning' : ''}">${fmtDate(nr.date)}</b>` : html`<span class="muted">—</span>`}</div>
      <div class="k">Hợp đồng hiện hành</div><div>${cc ? html`${cc.contract_type || ''}${cc.end_date ? html`, đến <b class="${daysLeft(cc.end_date) <= 30 ? 'text-danger' : ''}">${fmtDate(cc.end_date)}</b>` : ', không xác định thời hạn'}` : html`<span class="muted">—</span>`}</div></div></div>
  </div></div>
  ${tabs(tabItems, tab)}
  <div data-tab></div>`);
  const box = $('[data-tab]', el);

  if (tab === 'general') {
    const grid = (rows) => html`<div class="detail-grid">${rows.map(([k, v]) => html`<div class="k">${k}</div><div>${dash(v)}</div>`)}</div>`;
    const groups = new Map();
    for (const f of d.custom) { const g = f.group_name || 'Thông tin bổ sung'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(f); }
    box.innerHTML = String(html`<div class="grid c2">
      <div class="stack">
        <div class="card"><div class="card-head">${icon('user', 'sm')}<h3>Thông tin chung</h3></div><div class="card-body">${grid([
          ['Họ và tên', u.full_name], ['Tên đăng nhập', `@${u.username}`], ['Mã nhân viên', u.employee_code], ['Phòng', u.department_name],
          ['Chức vụ', u.title], ['Chức danh', u.position_name], ['Điện thoại', u.phone], ['Email', u.email],
        ])}</div></div>
        <div class="card"><div class="card-head">${icon('home', 'sm')}<h3>Cá nhân – liên hệ</h3>${perm.edit_self || perm.manage ? html`<div class="actions"><button class="btn xs" data-act="edit-self">${icon('edit', 'sm')} Sửa</button></div>` : ''}</div><div class="card-body">${grid([
          ['Nơi sinh', p.birth_place], ['Quê quán', p.hometown], ['Dân tộc', p.ethnicity], ['Tôn giáo', p.religion],
          ['Nơi thường trú', p.permanent_address], ['Chỗ ở hiện nay', p.current_address], ['Đoàn thể', p.unions],
          ['Liên hệ khẩn cấp', p.emergency_name ? `${p.emergency_name}${p.emergency_relation ? ` (${p.emergency_relation})` : ''}${p.emergency_phone ? `, ${p.emergency_phone}` : ''}` : ''],
        ])}</div></div>
        ${perm.sensitive ? html`<div class="card"><div class="card-head">${icon('lock', 'sm')}<h3>Giấy tờ tùy thân, BHXH, thuế, ngân hàng</h3><div class="actions">${badge('Nhạy cảm', 'red')}</div></div><div class="card-body">
          <div class="small muted mb">Chỉ chính chủ và cán bộ được cấp quyền quản lý hồ sơ nhân sự xem được.</div>${grid([
          ['Số CCCD', p.id_number], ['Ngày cấp', fmtDate(p.id_issue_date)], ['Nơi cấp', p.id_issue_place], ['Mã số BHXH', p.social_insurance_no],
          ['Mã số thuế cá nhân', p.tax_code], ['Tài khoản ngân hàng', p.bank_account ? `${p.bank_account}${p.bank_name ? `, ${p.bank_name}` : ''}` : ''],
        ])}</div></div>` : ''}
      </div>
      <div class="stack">
        <div class="card"><div class="card-head">${icon('book', 'sm')}<h3>Trình độ</h3></div><div class="card-body">${grid([
          ['Trình độ chuyên môn', p.education_level], ['Chuyên ngành', p.major], ['Lý luận chính trị', p.political_theory], ['Quản lý nhà nước', p.state_mgmt],
          ['Tin học', p.it_level], ['Ngoại ngữ', p.foreign_language], ['Ngày vào Đảng', fmtDate(p.party_date)],
        ])}</div></div>
        <div class="card"><div class="card-head">${icon('briefcase', 'sm')}<h3>Công việc – tiền lương</h3></div><div class="card-body">${grid([
          ['Loại nhân sự', STAFF_TYPES[p.staff_type]], ['Vị trí việc làm', d.job_position ? `${d.job_position.name}${d.job_position.rank_title ? ` (CDNN tương ứng: ${d.job_position.rank_title}${d.job_position.rank_grade ? `, hạng ${d.job_position.rank_grade}` : ''})` : ''}` : p.job_position],
          ['Ngày tuyển dụng', fmtDate(p.recruited_at)],
          ['Chức danh nghề nghiệp / ngạch', p.rank_title], ['Mã ngạch', p.rank_code], ['Bậc', p.salary_step], ['Hệ số lương', coef(p.salary_coef)],
          ['Ngày hưởng bậc hiện tại', fmtDate(p.step_date)], ['Phụ cấp chức vụ', coef(p.position_allowance)], ['Thâm niên vượt khung', p.seniority_pct ? `${fmtNum(p.seniority_pct)}%` : ''], ['Phụ cấp khác', p.other_allowance],
          ['Nhóm chu kỳ nâng bậc', `${GRADE_GROUPS[p.grade_group || d.default_group]}${p.grade_group ? '' : ' (tự xác định)'}`],
          ['Nâng bậc dự kiến', nr.date ? `${fmtDate(nr.date)}, ${nr.basis}` : nr.basis],
          ['Ghi chú', p.note],
        ])}</div></div>
        ${[...groups.entries()].map(([g, list]) => html`<div class="card"><div class="card-head">${icon('list', 'sm')}<h3>${g}</h3></div><div class="card-body">${grid(list.map((f) => [html`${f.label}${f.sensitive ? html` ${badge('Nhạy cảm', 'red')}` : ''}`, cfText(f)]))}</div></div>`)}
      </div></div>`);
  } else if (SUBS[tab]) {
    const def = SUBS[tab];
    const rows = d[tab];
    box.innerHTML = String(html`${tab === 'salary' ? html`<div class="card card-body mb small">Hiện hưởng: <b>${p.rank_title || '—'}</b>${p.salary_step ? ` bậc ${p.salary_step}` : ''}${p.salary_coef ? `, hệ số ${coef(p.salary_coef)}` : ''}${p.step_date ? ` từ ${fmtDate(p.step_date)}` : ''}.
        Nâng bậc dự kiến: <b>${nr.date ? fmtDate(nr.date) : '—'}</b> <span class="muted">(${nr.basis})</span>.
        <div class="muted" style="margin-top:4px">Nâng bậc định kỳ: chuyên viên / ngạch trình độ đại học trở lên 3 năm, nhân viên / ngạch thấp hơn 2 năm; người lao động HĐ theo NĐ 111 đủ 36 tháng (QĐ 03/QĐ-BQLDA-HCTH Điều 4). Chu kỳ cấu hình tại Báo cáo nhân sự, Cấu hình. Quyết định nâng lương, thâm niên vượt khung tự ghi mốc tại đây khi có hiệu lực.</div></div>` : ''}
      <div class="card"><div class="card-head">${icon(def.icon, 'sm')}<h3>${def.label} (${rows.length})</h3>${perm.manage ? html`<div class="actions"><button class="btn sm primary" data-add>${icon('plus', 'sm')} ${def.add}</button></div>` : ''}</div>
      ${rows.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr>${def.head.map((h) => html`<th>${h}</th>`)}${perm.manage ? html`<th></th>` : ''}</tr></thead>
        <tbody>${rows.map((x) => html`<tr>${def.row(x)}${perm.manage ? html`<td class="nowrap"><button class="btn xs" data-edit="${x.id}" title="Sửa">${icon('edit', 'sm')}</button> <button class="btn xs ghost" data-del="${x.id}" title="Xóa">${icon('trash', 'sm')}</button></td>` : ''}</tr>`)}</tbody></table></div>`
        : html`<div class="card-body">${empty('Chưa có dữ liệu', def.icon)}</div>`}</div>`);
    const form = async (row) => {
      const types = tab === 'contracts' ? await contractTypes() : [];
      let values = row || (tab === 'rewards' ? { kind: 'reward' } : {});
      if (tab === 'contracts' && row && !row.contract_type_id) { const t = types.find((x) => x.name === row.contract_type); values = { ...row, contract_type_id: t ? t.id : null }; }
      const r = await formModal({
        title: `${row ? 'Sửa' : 'Thêm'} ${def.label.toLowerCase()} – ${u.full_name}`, size: 'lg', fields: def.fields(row, types), values,
        onSubmit: (v) => (row ? api.put(`/hrm/${tab}/${row.id}`, v) : api.post(`/hrm/people/${uid}/${tab}`, v)),
      });
      if (r) { toast('Đã lưu', 'success'); reload(); }
    };
    on(box, 'click', '[data-add]', () => form(null));
    on(box, 'click', '[data-edit]', (e, b) => form(rows.find((x) => String(x.id) === b.dataset.edit)));
    on(box, 'click', '[data-del]', async (e, b) => {
      if (!(await confirmDialog(`Xóa mục ${def.label.toLowerCase()} này?`, { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/hrm/${tab}/${b.dataset.del}`); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
    });
    on(box, 'click', '[data-cfiles]', async (e, b) => {
      const c = rows.find((x) => String(x.id) === b.dataset.cfiles);
      const m = modal({ title: `Tệp hợp đồng ${c.contract_no || ''}`, body: html`<div data-cf></div>`, footer: html`<button class="btn" data-close>Đóng</button>`, onClose: reload });
      mountAttachments($('[data-cf]', m.el), { entity: 'hrm_contract', entityId: c.id, canUpload: perm.manage, title: 'Tệp hợp đồng' });
    });
  } else if (tab === 'leave') {
    const lvb = d.leave;
    const scope = isSelf ? 'mine' : (store.can('timeoff.view_all') || store.can('timeoff.manage') ? 'all' : 'dept');
    box.innerHTML = String(lvb ? html`<div class="grid c2"><div class="card card-body"><div class="bold mb">${icon('umbrella', 'sm')} Quỹ phép năm ${lvb.year}</div>
      <div class="detail-grid"><div class="k">Phép năm được hưởng</div><div>${fmtNum(lvb.annual, 2)} ngày (cơ bản ${fmtNum(lvb.base, 2)} + thâm niên ${fmtNum(lvb.seniority, 2)})</div>
        <div class="k">Năm trước chuyển sang</div><div>${fmtNum(lvb.carried_over, 2)}</div><div class="k">Điều chỉnh</div><div>${fmtNum(lvb.adjustment, 2)}</div>
        <div class="k">Tổng</div><div class="bold">${fmtNum(lvb.total, 2)}</div><div class="k">Đã nghỉ</div><div>${fmtNum(lvb.used, 2)}</div>
        <div class="k">Chờ duyệt</div><div>${fmtNum(lvb.pending, 2)}</div><div class="k">Còn lại</div><div class="bold text-success">${fmtNum(lvb.remaining, 2)}</div></div>
      <div class="row mt"><a class="btn sm" href="#/timeoff/balances${qs({ user_id: isSelf ? '' : uid })}">${icon('umbrella', 'sm')} Chi tiết quỹ phép</a>
        <a class="btn sm" href="#/timeoff${qs({ scope, user_id: isSelf ? '' : uid, status: 'all' })}">${icon('list', 'sm')} Danh sách đơn nghỉ / công tác</a></div></div></div>`
      : html`<div class="card card-body muted">Không có dữ liệu nghỉ phép (module Nghỉ phép – Công tác chưa bật hoặc bạn không có quyền xem).</div>`);
  } else if (tab === 'family') {
    await familyTab(box, uid, u, reload);
  } else if (tab === 'files') {
    await filesTab(box, uid, u, perm, reload);
  } else if (tab === 'decisions') {
    await decisionsTab(box, uid, u, reload);
  } else if (tab === 'changes') {
    const r = await api.get('/hrm/changes', { user_id: uid, size: 200 });
    box.innerHTML = String(changesTable(r.rows, { select: false, showUser: false }));
    on(box, 'click', '[data-cr]', (e, t) => ctx.navigate(`/hrm/changes/${t.dataset.cr}`));
  }

  // Cập nhật thông tin cá nhân (chính chủ, theo quy định sửa thẳng / phải duyệt) / toàn bộ hồ sơ (HR)
  on(el, 'click', '[data-act=edit-self]', async () => {
    if (perm.manage) return editAll();
    const pol = d.policy || {};
    const mark = (f) => { const v = pol[f.name]; return v === 'approval' ? { ...f, label: `${f.label} (cần duyệt)` } : f; };
    const allow = (f) => pol[f.name] === 'direct' || pol[f.name] === 'approval';
    const userF = [{ name: 'gender', label: 'Giới tính', type: 'select', options: [{ value: 'Nam', label: 'Nam' }, { value: 'Nữ', label: 'Nữ' }] }, { name: 'birth_date', label: 'Ngày sinh', type: 'date' }].filter(allow).map(mark);
    const cfF = customFormFields(d.custom.filter((f) => pol[`cf_${f.id}`] === 'direct' || pol[`cf_${f.id}`] === 'approval'), { required: false })
      .map((f) => (pol[f.name] === 'approval' ? { ...f, label: `${f.label} (cần duyệt)` } : f));
    const sections = [
      ['Thông tin chung', userF], ['Cá nhân – liên hệ', personalFields().filter(allow).map(mark)],
      ['Giấy tờ tùy thân, BHXH, thuế, ngân hàng', sensitiveFields().filter(allow).map(mark)],
      ['Trình độ', qualificationFields(p).filter(allow).map(mark)], ['Thông tin bổ sung', cfF],
    ].filter(([, list]) => list.length);
    const fields = sections.flatMap(([label, list], i) => [{ type: 'section', label, name: `_s${i}` }, ...list]);
    fields.push({ name: 'request_note', label: 'Ghi chú gửi Phòng HCTH (với thông tin cần duyệt)', type: 'textarea', rows: 2 });
    const r = await formModal({
      title: 'Cập nhật thông tin cá nhân', size: 'lg', fields, values: { ...p, gender: u.gender, birth_date: u.birth_date, ...cfValues(d.custom) },
      intro: html`<div class="small muted">Trường ghi “cần duyệt” được gửi Phòng HCTH duyệt trước khi cập nhật vào hồ sơ; các trường khác cập nhật ngay. Điện thoại, email sửa tại “Thông tin cá nhân”.</div>`,
      onSubmit: (v) => api.put(`/hrm/people/${uid}`, splitCustom(v)),
    });
    if (r) {
      const parts = [];
      if (r.changed && r.changed.length) parts.push(`Đã cập nhật: ${r.changed.join(', ')}`);
      if (r.pending && r.pending.length) parts.push(`Đã gửi duyệt: ${r.pending.join(', ')}`);
      toast(parts.join('. ') || 'Không có thay đổi', 'success', 6000); reload();
    }
  });
  const editAll = async () => {
    const [positions, reasons, cfs] = await Promise.all([positionsList(), leaveReasons(), api.get('/hrm/custom-fields', { all: '1' }).then((x) => x.rows.filter((f) => f.active && (perm.hr_sensitive || !f.sensitive)))]);
    const fields = [
      { type: 'section', label: 'Thông tin chung' },
      { name: 'gender', label: 'Giới tính', type: 'select', options: [{ value: 'Nam', label: 'Nam' }, { value: 'Nữ', label: 'Nữ' }] },
      { name: 'birth_date', label: 'Ngày sinh', type: 'date' }, { name: 'joined_at', label: 'Ngày vào làm (tính thâm niên phép năm)', type: 'date' },
      { type: 'section', label: 'Cá nhân – liên hệ' }, ...personalFields(),
      ...(perm.hr_sensitive ? [{ type: 'section', label: 'Giấy tờ tùy thân, BHXH, thuế, ngân hàng (nhạy cảm)' }, ...sensitiveFields()] : []),
      { type: 'section', label: 'Trình độ' }, ...qualificationFields(p),
      { type: 'section', label: 'Công việc – tiền lương' }, ...employmentFields(positions, reasons),
      ...(cfs.length ? [{ type: 'section', label: 'Trường tùy chỉnh' }, ...customFormFields(cfs)] : []),
    ].map((f, i) => (f.type === 'section' ? { ...f, name: `_s${i}` } : f));
    const r = await formModal({
      title: `Sửa hồ sơ nhân sự – ${u.full_name}`, size: 'xl', fields, values: { ...p, gender: u.gender, birth_date: u.birth_date, joined_at: u.joined_at, ...cfValues(d.custom) },
      onSubmit: (v) => api.put(`/hrm/people/${uid}`, { ...splitCustom(v), check_required: true }),
    });
    if (r) { toast(r.changed && r.changed.length ? `Đã cập nhật: ${r.changed.join(', ')}` : 'Không có thay đổi', 'success'); reload(); }
  };
  on(el, 'click', '[data-act=edit-all]', editAll);
  on(el, 'click', '[data-act=decision]', async () => { if (await decisionForm({ user_id: uid })) reload(); });
  on(el, 'click', '[data-act=gen]', () => generateDialog({ userIds: [uid] }));
  on(el, 'click', '[data-act=print]', () => window.print());
}

// ------------------------------------------------------------------ Thẻ Gia đình (người phụ thuộc)
async function familyTab(box, uid, u, reload) {
  const [r, meta] = await Promise.all([api.get(`/hrm/people/${uid}/dependents`), api.get('/hrm/dependents/meta')]);
  const can = r.can;
  box.innerHTML = String(html`<div class="card"><div class="card-head">${icon('users', 'sm')}<h3>Người phụ thuộc, gia đình (${r.rows.length})</h3>
    <div class="actions">${can.manage || can.request ? html`<button class="btn sm primary" data-add>${icon('plus', 'sm')} ${can.manage ? 'Thêm người phụ thuộc' : 'Khai báo người phụ thuộc'}</button>` : ''}</div></div>
    <div class="card-body tight"><div class="small muted mb">Số định danh, mã số thuế là dữ liệu nhạy cảm (chỉ chính chủ và Phòng HCTH xem). ${can.request ? 'Khai báo của bạn được gửi Phòng HCTH duyệt trước khi cập nhật.' : ''} Người đăng ký giảm trừ gia cảnh được dùng để tính thuế thu nhập cá nhân.</div>
    ${r.pending.length ? html`<div class="notice mb">${icon('clock', 'sm')} Đang chờ duyệt: ${r.pending.map((x) => html`<a href="#/hrm/changes/${x.id}">${x.summary}</a>`).reduce((a, b) => html`${a}; ${b}`)}</div>` : ''}
    ${r.rows.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Họ và tên</th><th>Quan hệ</th><th>Ngày sinh</th><th>Số định danh/CCCD</th><th>Mã số thuế</th><th>Giảm trừ gia cảnh</th><th>Ghi chú</th><th></th></tr></thead><tbody>
      ${r.rows.map((x) => html`<tr><td class="bold">${x.full_name}</td><td>${x.relation || ''}</td><td class="nowrap">${fmtDate(x.dob)}</td><td>${x.id_number || ''}</td><td>${x.tax_code || ''}</td>
        <td>${x.is_tax_dependent ? html`${x.active ? badge('Đang giảm trừ', 'green') : badge('Hết giảm trừ', 'gray')}<div class="small muted">${fmtDate(x.from_date)} – ${x.to_date ? fmtDate(x.to_date) : 'nay'}</div>` : html`<span class="muted small">Không</span>`}</td>
        <td class="small">${x.note || ''}</td>
        <td class="nowrap">${can.manage || can.request ? html`<button class="btn xs" data-edit="${x.id}" title="${can.manage ? 'Sửa' : 'Đề nghị sửa'}">${icon('edit', 'sm')}</button> <button class="btn xs ghost" data-del="${x.id}" title="${can.manage ? 'Xóa' : 'Đề nghị xóa'}">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}
      </tbody></table></div>` : empty('Chưa khai báo người phụ thuộc', 'users')}</div></div>`);
  const fields = [
    { name: 'full_name', label: 'Họ và tên', required: true }, { name: 'relation', label: 'Quan hệ', type: 'select', required: true, options: meta.relations.map((x) => ({ value: x, label: x })) },
    { name: 'dob', label: 'Ngày sinh', type: 'date' }, { name: 'id_number', label: 'Số định danh cá nhân / CCCD' }, { name: 'tax_code', label: 'Mã số thuế người phụ thuộc' },
    { name: 'is_tax_dependent', label: 'Giảm trừ gia cảnh', type: 'checkbox', checkLabel: 'Đăng ký người phụ thuộc giảm trừ gia cảnh' },
    { name: 'from_date', label: 'Giảm trừ từ ngày', type: 'date' }, { name: 'to_date', label: 'Đến ngày (để trống = chưa kết thúc)', type: 'date' },
    { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ...(can.manage ? [] : [{ name: 'request_note', label: 'Ghi chú gửi Phòng HCTH', type: 'textarea', rows: 2 }]),
  ];
  const form = async (row) => {
    const r2 = await formModal({
      title: `${row ? 'Sửa' : can.manage ? 'Thêm' : 'Khai báo'} người phụ thuộc – ${u.full_name}`, size: 'lg', fields, values: row ? { ...row, is_tax_dependent: !!row.is_tax_dependent } : {},
      onChange: (v, f) => { f.show('from_date', !!v.is_tax_dependent); f.show('to_date', !!v.is_tax_dependent); },
      onSubmit: (v) => { const body = { ...v, is_tax_dependent: v.is_tax_dependent ? 1 : 0 }; return row ? api.put(`/hrm/dependents/${row.id}`, body) : api.post(`/hrm/people/${uid}/dependents`, body); },
    });
    if (r2) { toast(r2.request_id ? 'Đã gửi đề xuất, chờ Phòng HCTH duyệt' : 'Đã lưu', 'success'); reload(); }
  };
  on(box, 'click', '[data-add]', () => form(null));
  on(box, 'click', '[data-edit]', (e, b) => form(r.rows.find((x) => String(x.id) === b.dataset.edit)));
  on(box, 'click', '[data-del]', async (e, b) => {
    const x = r.rows.find((y) => String(y.id) === b.dataset.del);
    if (!(await confirmDialog(can.manage ? `Xóa người phụ thuộc ${x.full_name}?` : `Gửi đề nghị xóa người phụ thuộc ${x.full_name}?`, { danger: true, okText: can.manage ? 'Xóa' : 'Gửi đề nghị' }))) return;
    try { const res = await api.del(`/hrm/dependents/${x.id}`); toast(res.request_id ? 'Đã gửi đề xuất, chờ duyệt' : 'Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
  });
}

// ------------------------------------------------------------------ Thẻ Giấy tờ
async function filesTab(box, uid, u, perm, reload) {
  const [r, types] = await Promise.all([perm.documents ? api.get(`/hrm/people/${uid}/documents`) : Promise.resolve(null), docTypes()]);
  const can = r ? r.can : { manage: false, request: false };
  box.innerHTML = String(html`${r ? html`<div class="card mb"><div class="card-head">${icon('file-text', 'sm')}<h3>Giấy tờ nhân sự (${r.rows.length})</h3>
    <div class="actions">${can.manage || can.request ? html`<button class="btn sm primary" data-add>${icon('plus', 'sm')} ${can.manage ? 'Thêm giấy tờ' : 'Bổ sung giấy tờ'}</button>` : ''}</div></div>
    <div class="card-body tight">${r.pending.length ? html`<div class="notice mb">${icon('clock', 'sm')} Đang chờ duyệt: ${r.pending.map((x) => html`<a href="#/hrm/changes/${x.id}">${x.summary}</a>`).reduce((a, b) => html`${a}; ${b}`)}</div>` : ''}
    ${r.rows.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Loại giấy tờ</th><th>Số hiệu</th><th>Ngày cấp</th><th>Nơi cấp</th><th>Hết hạn</th><th>Tình trạng</th><th></th></tr></thead><tbody>
      ${r.rows.map((x) => html`<tr><td class="bold">${x.type_name}${(x.hidden_from_self || x.type_hidden) && can.manage ? html` ${badge('Ẩn với nhân viên', 'gray')}` : ''}</td><td>${x.doc_no || ''}</td><td class="nowrap">${fmtDate(x.issue_date)}</td><td class="small">${x.issue_place || ''}</td>
        <td class="nowrap">${fmtDate(x.expiry_date)}</td><td>${sb(DOC_STATUS, x.status)}${x.days_left !== null && x.status !== 'noexpiry' ? html`<div class="small muted">${x.days_left >= 0 ? `còn ${x.days_left} ngày` : `quá ${-x.days_left} ngày`}</div>` : ''}</td>
        <td class="nowrap"><button class="btn xs" data-dfiles="${x.id}">${icon('paperclip', 'sm')} Tệp (${x.file_count})</button>
          ${can.manage || can.request ? html`<button class="btn xs" data-edit="${x.id}" title="${can.manage ? 'Sửa' : 'Đề nghị sửa'}">${icon('edit', 'sm')}</button>` : ''}
          ${can.manage ? html`<button class="btn xs ghost" data-del="${x.id}" title="Xóa">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}
      </tbody></table></div>` : empty('Chưa có giấy tờ', 'file-text')}</div></div>` : ''}
    ${perm.files ? html`<div class="card card-body"><div class="small muted mb">${icon('lock', 'sm')} Tệp khác trong hồ sơ (bản chụp, văn bản sinh từ mẫu…). Chỉ chính chủ và cán bộ được cấp quyền quản lý hồ sơ xem được.</div><div data-pf></div></div>` : ''}`);
  if (perm.files) mountAttachments($('[data-pf]', box), { entity: 'hrm_profile', entityId: uid, canUpload: true, title: 'Tệp khác' });
  if (!r) return;
  const form = async (row) => {
    const fields = [
      { name: 'type_id', label: 'Loại giấy tờ', type: 'select', required: true, numeric: true, options: types.map((t) => ({ value: t.id, label: t.name })), disabled: !!row && !can.manage },
      { name: 'doc_no', label: 'Số hiệu' }, { name: 'issue_date', label: 'Ngày cấp', type: 'date' }, { name: 'issue_place', label: 'Nơi cấp' },
      { name: 'expiry_date', label: 'Ngày hết hạn', type: 'date' }, { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      ...(can.manage ? [{ name: 'hidden_from_self', label: 'Hiển thị', type: 'checkbox', checkLabel: 'Ẩn giấy tờ này với chính nhân viên' }] : [{ name: 'request_note', label: 'Ghi chú gửi Phòng HCTH', type: 'textarea', rows: 2 }]),
      { name: 'file_ids', label: row ? 'Bổ sung tệp' : 'Tệp giấy tờ (bản chụp)', type: 'files' },
    ];
    const r2 = await formModal({
      title: `${row ? 'Sửa' : can.manage ? 'Thêm' : 'Bổ sung'} giấy tờ – ${u.full_name}`, size: 'lg', fields, values: row ? { ...row, hidden_from_self: !!row.hidden_from_self } : {},
      onChange: (v, f) => { const t = types.find((x) => x.id === Number(v.type_id)); f.show('expiry_date', !t || !!t.has_expiry); },
      onSubmit: (v) => {
        const body = { ...v, hidden_from_self: v.hidden_from_self ? 1 : 0 };
        if (row) { delete body.type_id; return api.put(`/hrm/documents/${row.id}`, body); }
        return api.post(`/hrm/people/${uid}/documents`, body);
      },
    });
    if (r2) { toast(r2.request_id ? 'Đã gửi đề xuất, chờ Phòng HCTH duyệt' : 'Đã lưu', 'success'); reload(); }
  };
  on(box, 'click', '[data-add]', () => form(null));
  on(box, 'click', '[data-edit]', (e, b) => form(r.rows.find((x) => String(x.id) === b.dataset.edit)));
  on(box, 'click', '[data-del]', async (e, b) => {
    if (!(await confirmDialog('Xóa giấy tờ này (kèm tệp)?', { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/hrm/documents/${b.dataset.del}`); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(box, 'click', '[data-dfiles]', (e, b) => {
    const x = r.rows.find((y) => String(y.id) === b.dataset.dfiles);
    const m = modal({ title: `Tệp giấy tờ: ${x.type_name}`, body: html`<div data-df></div>`, footer: html`<button class="btn" data-close>Đóng</button>`, onClose: reload });
    mountAttachments($('[data-df]', m.el), { entity: 'hrm_document', entityId: x.id, canUpload: can.manage, title: 'Tệp giấy tờ' });
  });
}

// ------------------------------------------------------------------ Thẻ Quyết định, tạm nghỉ
async function decisionsTab(box, uid, u, reload) {
  const [list, leaves, meta] = await Promise.all([api.get(`/hrm/people/${uid}/decisions`), api.get(`/hrm/people/${uid}/leaves`), decMeta()]);
  const man = isManage();
  box.innerHTML = String(html`<div class="card mb"><div class="card-head">${icon('award', 'sm')}<h3>Quyết định nhân sự (${list.length})</h3>
    ${man ? html`<div class="actions"><button class="btn sm primary" data-newdec>${icon('plus', 'sm')} Lập quyết định</button></div>` : ''}</div>
    ${list.length ? decisionTable(list, { showUser: false, manage: man }) : html`<div class="card-body">${empty('Chưa có quyết định', 'award')}</div>`}</div>
    <div class="card"><div class="card-head">${icon('umbrella', 'sm')}<h3>Tạm nghỉ (thai sản, ốm dài ngày, không lương, tạm hoãn)</h3>
    ${man ? html`<div class="actions"><button class="btn sm" data-newleave>${icon('plus', 'sm')} Ghi nhận tạm nghỉ</button></div>` : ''}</div>
    ${leaves.length ? leaveTable(leaves, { showUser: false, manage: man }) : html`<div class="card-body">${empty('Chưa có kỳ tạm nghỉ', 'umbrella')}</div>`}</div>`);
  bindDecisionActions(box, list, reload);
  bindLeaveActions(box, leaves, reload);
  on(box, 'click', '[data-newdec]', async () => { if (await decisionForm({ user_id: uid })) reload(); });
  on(box, 'click', '[data-newleave]', async () => { if (await leaveForm({ user_id: uid }, meta)) reload(); });
}

// ------------------------------------------------------------------ Quyết định nhân sự
const CHANGE_FIELD_DEFS = (positions, reasons, meta) => [
  { name: 'department_id', label: 'Phòng mới', type: 'department' },
  { name: 'title', label: 'Chức vụ mới' },
  { name: 'position_id', label: 'Chức danh mới', type: 'select', numeric: true, options: store.positions.map((x) => ({ value: x.id, label: x.name })) },
  { name: 'job_position_id', label: 'Vị trí việc làm', type: 'select', numeric: true, options: positions.map((x) => ({ value: x.id, label: `${x.code} ${x.name}` })) },
  { name: 'staff_type', label: 'Loại nhân sự', type: 'select', options: mapOpts(STAFF_TYPES) },
  { name: 'rank_title', label: 'Chức danh nghề nghiệp / ngạch' }, { name: 'rank_code', label: 'Mã ngạch / mã CDNN' },
  { name: 'salary_step', label: 'Bậc lương mới', type: 'number', min: 0 }, { name: 'salary_coef', label: 'Hệ số lương mới', type: 'number', step: 0.01, min: 0 },
  { name: 'position_allowance', label: 'Phụ cấp chức vụ (hệ số)', type: 'number', step: 0.01, min: 0 },
  { name: 'seniority_pct', label: 'Thâm niên vượt khung (%)', type: 'number', min: 0, max: 100 },
  { name: 'reward_form', label: 'Hình thức', placeholder: 'Giấy khen, Bằng khen… / Khiển trách, Cảnh cáo…' }, { name: 'reward_level', label: 'Cấp quyết định' },
  { name: 'reward_reason', label: 'Thành tích / lý do', type: 'textarea', rows: 2 },
  { name: 'raise_delay_months', label: 'Kéo dài thời hạn nâng lương (tháng)', type: 'number', min: 0 },
  { name: 'leave_reason_id', label: 'Lý do nghỉ việc', type: 'select', numeric: true, options: reasons.map((x) => ({ value: x.id, label: x.name })) },
  { name: 'leave_kind', label: 'Hình thức tạm nghỉ', type: 'select', options: mapOpts(meta.leave_kinds) },
];
/** Biểu mẫu lập / sửa quyết định. Trường thay đổi hiện theo loại quyết định. */
async function decisionForm(values = {}, row = null) {
  const [meta, positions, reasons] = await Promise.all([decMeta(), positionsList(), leaveReasons()]);
  const changeDefs = CHANGE_FIELD_DEFS(positions, reasons, meta);
  const allChange = changeDefs.map((f) => f.name);
  const fields = [
    row ? null : { name: 'user_id', label: 'Nhân sự', type: 'user', required: true },
    { name: 'kind', label: 'Loại quyết định', type: 'select', required: true, options: Object.entries(meta.kinds).map(([k, v]) => ({ value: k, label: v.label })) },
    { name: 'decision_no', label: 'Số quyết định' }, { name: 'signer', label: 'Người ký' },
    { name: 'signed_date', label: 'Ngày ký', type: 'date' }, { name: 'effective_date', label: 'Ngày hiệu lực', type: 'date', required: true, help: 'Đến ngày hiệu lực, hệ thống tự cập nhật hồ sơ lúc 07:00' },
    { name: 'end_date', label: 'Đến ngày (dự kiến trở lại làm việc)', type: 'date' },
    { name: 'content', label: 'Trích yếu, nội dung', type: 'textarea', rows: 2 },
    { type: 'section', label: 'Nội dung thay đổi', name: '_sc' },
    ...changeDefs,
    row ? null : { name: 'file_ids', label: 'Tệp quyết định (bản chụp, bản ký số)', type: 'files' },
  ].filter(Boolean);
  const init = row ? { ...row, ...(row.changes || {}) } : { kind: 'bo_nhiem', effective_date: todayStr(), ...values };
  return formModal({
    title: row ? 'Sửa quyết định nhân sự' : 'Lập quyết định nhân sự', size: 'xl', fields, values: init, submitText: row ? 'Lưu' : 'Lưu quyết định',
    intro: html`<div class="small muted">Quyết định có ngày hiệu lực từ hôm nay trở về trước được áp dụng ngay khi lưu; quyết định có hiệu lực sau hôm nay vào danh sách chờ hiệu lực.</div>`,
    onChange: (v, f) => {
      const k = meta.kinds[v.kind] || { fields: [], needs_end: false };
      for (const n of allChange) f.show(n, k.fields.includes(n));
      f.show('_sc', k.fields.length > 0);
      f.show('end_date', !!k.needs_end);
    },
    onSubmit: async (v) => {
      const k = meta.kinds[v.kind];
      const changes = {};
      for (const n of k.fields) if (v[n] !== null && v[n] !== undefined && v[n] !== '') changes[n] = v[n];
      const body = { kind: v.kind, decision_no: v.decision_no, signer: v.signer, signed_date: v.signed_date, effective_date: v.effective_date, end_date: k.needs_end ? v.end_date : null, content: v.content, changes };
      if (row) { await api.put(`/hrm/decisions/${row.id}`, body); toast('Đã lưu quyết định', 'success'); return true; }
      const r = await api.post('/hrm/decisions', { ...body, user_id: v.user_id, file_ids: v.file_ids });
      toast(r.applied ? `Đã lưu và áp dụng: ${(r.log || []).join(', ')}` : 'Đã lưu, chờ đến ngày hiệu lực', 'success', 6000);
      return r;
    },
  });
}
function decisionTable(rows, { showUser = true, manage = false } = {}) {
  return html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr>${showUser ? html`<th>Nhân sự</th>` : ''}<th>Loại quyết định</th><th>Số, ngày ký</th><th>Hiệu lực</th><th>Nội dung thay đổi</th><th>Trạng thái</th><th></th></tr></thead><tbody>
    ${rows.map((x) => html`<tr>${showUser ? html`<td>${userCell(x.user_id, x.department_name)}</td>` : ''}<td class="bold">${x.kind_label}</td>
      <td class="small">${x.decision_no || ''}<div class="muted">${fmtDate(x.signed_date)}${x.signer ? `, ${x.signer}` : ''}</div></td>
      <td class="nowrap">${fmtDate(x.effective_date)}${x.end_date ? html`<div class="small muted">đến ${fmtDate(x.end_date)}</div>` : ''}</td>
      <td class="small">${changeSummary(x)}${x.content ? html`<div class="muted">${x.content}</div>` : ''}</td>
      <td>${sb(DEC_STATUS, x.status)}${x.due ? html`<div class="small text-warning">Đã đến ngày hiệu lực</div>` : ''}${x.apply_log ? html`<div class="small muted">${x.apply_log}</div>` : ''}${x.cancel_reason ? html`<div class="small muted">${x.cancel_reason}</div>` : ''}</td>
      <td class="nowrap"><button class="btn xs ghost" data-dfile="${x.id}" title="Tệp quyết định">${icon('paperclip', 'sm')}</button>
        ${manage ? html`<button class="btn xs ghost" data-dgen="${x.id}" title="Tạo văn bản từ mẫu">${icon('file', 'sm')}</button>` : ''}
        ${manage && x.status === 'pending' ? html`${x.due ? html`<button class="btn xs success" data-dapply="${x.id}">Áp dụng</button>` : ''}<button class="btn xs" data-dedit="${x.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-dcancel="${x.id}" title="Hủy quyết định">${icon('x', 'sm')}</button>` : ''}</td></tr>`)}
  </tbody></table></div>`;
}
function changeSummary(x) {
  const c = x.changes || {}; const n = x.names || {}; const parts = [];
  if (n.department) parts.push(`phòng ${n.department}`);
  if (c.title) parts.push(`chức vụ ${c.title}`);
  if (n.position) parts.push(`chức danh ${n.position}`);
  if (n.job_position) parts.push(`vị trí ${n.job_position}`);
  if (c.staff_type) parts.push(STAFF_TYPES[c.staff_type]);
  if (c.rank_title) parts.push(c.rank_title);
  if (c.salary_step !== undefined) parts.push(`bậc ${c.salary_step}`);
  if (c.salary_coef !== undefined) parts.push(`hệ số ${coef(c.salary_coef)}`);
  if (c.position_allowance !== undefined) parts.push(`phụ cấp chức vụ ${coef(c.position_allowance)}`);
  if (c.seniority_pct !== undefined) parts.push(`thâm niên vượt khung ${c.seniority_pct}%`);
  if (c.reward_form) parts.push(c.reward_form);
  if (c.raise_delay_months) parts.push(`kéo dài nâng lương ${c.raise_delay_months} tháng`);
  if (n.leave_reason) parts.push(n.leave_reason);
  return parts.join(', ');
}
function bindDecisionActions(root, rows, reload) {
  const find = (id) => rows.find((x) => String(x.id) === String(id));
  on(root, 'click', '[data-dapply]', async (e, b) => {
    if (!(await confirmDialog('Áp dụng quyết định vào hồ sơ ngay (cập nhật hồ sơ, quá trình công tác, diễn biến lương)?', { okText: 'Áp dụng' }))) return;
    try { const r = await api.post(`/hrm/decisions/${b.dataset.dapply}/apply`, {}); toast(`Đã áp dụng: ${r.log.join(', ')}`, 'success', 6000); reload(); } catch (err) { toastError(err); }
  });
  on(root, 'click', '[data-dedit]', async (e, b) => { if (await decisionForm({}, find(b.dataset.dedit))) reload(); });
  on(root, 'click', '[data-dcancel]', async (e, b) => {
    const reason = await promptDialog({ title: 'Hủy quyết định chưa có hiệu lực', label: 'Lý do hủy', required: true, multiline: true, okText: 'Hủy quyết định' });
    if (reason === null) return;
    try { await api.post(`/hrm/decisions/${b.dataset.dcancel}/cancel`, { reason }); toast('Đã hủy quyết định', 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(root, 'click', '[data-dgen]', (e, b) => generateDialog({ decisionId: Number(b.dataset.dgen) }));
  on(root, 'click', '[data-dfile]', (e, b) => {
    const m = modal({ title: 'Tệp quyết định', body: html`<div data-df></div>`, footer: html`<button class="btn" data-close>Đóng</button>` });
    mountAttachments($('[data-df]', m.el), { entity: 'hrm_decision', entityId: Number(b.dataset.dfile), canUpload: isManage(), title: 'Tệp quyết định' });
  });
}

// ------------------------------------------------------------------ Tạm nghỉ
async function leaveForm(values = {}, meta, row = null) {
  return formModal({
    title: row ? 'Sửa kỳ tạm nghỉ' : 'Ghi nhận tạm nghỉ', values: row || { kind: 'thai_san', start_date: todayStr(), ...values },
    fields: [
      row || values.user_id ? null : { name: 'user_id', label: 'Nhân sự', type: 'user', required: true },
      { name: 'kind', label: 'Hình thức', type: 'select', required: true, options: mapOpts(meta.leave_kinds) },
      { name: 'start_date', label: 'Ngày bắt đầu', type: 'date', required: true }, { name: 'expected_end', label: 'Ngày dự kiến trở lại', type: 'date', required: true },
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ].filter(Boolean),
    intro: html`<div class="small muted">Đến ngày bắt đầu, tình trạng hồ sơ tự chuyển sang “Đang tạm nghỉ”. Phòng HCTH, quản lý trực tiếp được nhắc trước ngày dự kiến trở lại.</div>`,
    onSubmit: (v) => (row ? api.put(`/hrm/leaves/${row.id}`, v) : api.post(`/hrm/people/${values.user_id || v.user_id}/leaves`, v)),
  });
}
function leaveTable(rows, { showUser = true, manage = false } = {}) {
  return html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr>${showUser ? html`<th>Nhân sự</th>` : ''}<th>Hình thức</th><th>Từ ngày</th><th>Dự kiến trở lại</th><th>Ngày trở lại</th><th>Trạng thái</th><th></th></tr></thead><tbody>
    ${rows.map((x) => html`<tr>${showUser ? html`<td>${userCell(x.user_id, x.department_name)}</td>` : ''}<td class="bold">${x.kind_label}${x.decision_no ? html`<div class="small muted">QĐ ${x.decision_no}</div>` : ''}</td>
      <td class="nowrap">${fmtDate(x.start_date)}</td><td class="nowrap ${x.overdue ? 'text-danger bold' : ''}">${fmtDate(x.expected_end)}${x.overdue ? html`<div class="small">Quá ngày dự kiến</div>` : (x.status === 'on_leave' && x.days_left !== null ? html`<div class="small muted">còn ${x.days_left} ngày</div>` : '')}</td>
      <td class="nowrap">${fmtDate(x.actual_end)}</td><td>${sb(LEAVE_STATUS, x.status)}</td>
      <td class="nowrap">${manage && ['scheduled', 'on_leave'].includes(x.status) ? html`<button class="btn xs success" data-lret="${x.id}">Trở lại làm việc</button><button class="btn xs" data-ledit="${x.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-lcancel="${x.id}" title="Hủy">${icon('x', 'sm')}</button>` : ''}</td></tr>`)}
  </tbody></table></div>`;
}
function bindLeaveActions(root, rows, reload) {
  on(root, 'click', '[data-lret]', async (e, b) => {
    const r = await formModal({
      title: 'Trở lại làm việc', size: 'sm', values: { return_date: todayStr() },
      fields: [{ name: 'return_date', label: 'Ngày trở lại làm việc', type: 'date', required: true, full: true }, { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 }],
      onSubmit: (v) => api.post(`/hrm/leaves/${b.dataset.lret}/return`, v),
    });
    if (r) { toast('Đã ghi nhận trở lại làm việc', 'success'); reload(); }
  });
  on(root, 'click', '[data-ledit]', async (e, b) => { const meta = await decMeta(); if (await leaveForm({}, meta, rows.find((x) => String(x.id) === b.dataset.ledit))) reload(); });
  on(root, 'click', '[data-lcancel]', async (e, b) => {
    if (!(await confirmDialog('Hủy kỳ tạm nghỉ này?', { danger: true, okText: 'Hủy kỳ nghỉ' }))) return;
    try { await api.post(`/hrm/leaves/${b.dataset.lcancel}/cancel`, {}); toast('Đã hủy', 'success'); reload(); } catch (err) { toastError(err); }
  });
}

async function decisionsPage(el, ctx) {
  if (!canList()) { ctx.navigate(`/hrm/${store.me.id}?tab=decisions`); return; }
  css();
  ctx.setTitle('Quyết định nhân sự');
  const q = ctx.query;
  const status = q.status === undefined ? 'pending' : q.status;
  const r = await api.get('/hrm/decisions', { status, kind: q.kind, q: q.q });
  const man = r.can_manage;
  const reload = () => ctx.setQuery({}, { replace: true });
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/hrm">Hồ sơ nhân sự</a>`, title: 'Quyết định nhân sự', sub: 'Tuyển dụng, bổ nhiệm, điều động, nâng lương, thâm niên vượt khung, khen thưởng, kỷ luật, thôi việc, nghỉ hưu, tạm hoãn, thai sản',
    actions: html`${man ? html`<button class="btn" data-act="run">${icon('refresh', 'sm')} Áp dụng quyết định đến hạn</button><button class="btn primary" data-act="new">${icon('plus', 'sm')} Lập quyết định</button>` : ''}
      <button class="btn" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button>`,
  })}
  ${hrNav('decisions')}
  ${tabs([['pending', 'Chờ hiệu lực'], ['applied', 'Đã áp dụng'], ['cancelled', 'Đã hủy'], ['', 'Tất cả']].map(([k, l]) => ({ key: k, label: l, count: k ? r.counts[k] : undefined, href: `#/hrm/decisions${qs({ ...q, status: k || 'all' })}` })), status === 'all' ? '' : status)}
  <div class="filters"><input type="search" placeholder="Tìm tên, số quyết định…" value="${q.q || ''}" data-f="q">
    <select data-f="kind"><option value="">Mọi loại quyết định</option>${Object.entries(r.kinds).map(([k, v]) => opt(k, v.label, q.kind))}</select>
    <span class="ml-auto small muted">${r.rows.length} quyết định</span></div>
  <div class="card">${r.rows.length ? decisionTable(r.rows, { manage: man }) : html`<div class="card-body">${empty(status === 'pending' ? 'Không có quyết định chờ hiệu lực' : 'Không có quyết định', 'award')}</div>`}</div>`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  bindDecisionActions(el, r.rows, reload);
  on(el, 'click', '[data-act=new]', async () => { if (await decisionForm()) reload(); });
  on(el, 'click', '[data-act=xlsx]', () => download(`/api/hrm/decisions${qs({ status: status === 'all' ? '' : status, kind: q.kind, q: q.q, format: 'xlsx' })}`));
  on(el, 'click', '[data-act=run]', async () => {
    try { const x = await api.post('/hrm/decisions/run', {}); toast(`Đã áp dụng ${x.applied} quyết định${x.errors.length ? `, ${x.errors.length} lỗi` : ''}`, x.errors.length ? 'warning' : 'success'); reload(); } catch (e) { toastError(e); }
  });
}

async function leavesPage(el, ctx) {
  if (!canList()) { ctx.navigate(`/hrm/${store.me.id}?tab=decisions`); return; }
  css();
  ctx.setTitle('Tạm nghỉ');
  const q = ctx.query;
  const [r, meta] = await Promise.all([api.get('/hrm/leaves', { status: q.status, kind: q.kind, q: q.q }), decMeta()]);
  const reload = () => ctx.setQuery({}, { replace: true });
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/hrm">Hồ sơ nhân sự</a>`, title: 'Tạm nghỉ', sub: 'Thai sản, ốm dài ngày, nghỉ không lương, tạm hoãn hợp đồng: tự chuyển trạng thái theo ngày, ghi nhận trở lại làm việc',
    actions: html`${r.can_manage ? html`<button class="btn primary" data-act="new">${icon('plus', 'sm')} Ghi nhận tạm nghỉ</button>` : ''}<button class="btn" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button>`,
  })}
  ${hrNav('leaves')}
  <div class="filters"><input type="search" placeholder="Tìm theo tên…" value="${q.q || ''}" data-f="q">
    <select data-f="status">${opt('', 'Đang nghỉ và sắp nghỉ', q.status)}${Object.entries(LEAVE_STATUS).map(([k, [l]]) => opt(k, l, q.status))}${opt('all', 'Tất cả', q.status)}</select>
    <select data-f="kind"><option value="">Mọi hình thức</option>${Object.entries(meta.leave_kinds).map(([k, l]) => opt(k, l, q.kind))}</select>
    <span class="ml-auto small muted">${r.rows.length} kỳ</span></div>
  <div class="card">${r.rows.length ? leaveTable(r.rows, { manage: r.can_manage }) : html`<div class="card-body">${empty('Không có kỳ tạm nghỉ', 'umbrella')}</div>`}</div>`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  bindLeaveActions(el, r.rows, reload);
  on(el, 'click', '[data-act=new]', async () => { if (await leaveForm({}, meta)) reload(); });
  on(el, 'click', '[data-act=xlsx]', () => download(`/api/hrm/leaves${qs({ status: q.status, kind: q.kind, q: q.q, format: 'xlsx' })}`));
}

// ------------------------------------------------------------------ Đề xuất cập nhật thông tin
function changesTable(rows, { select = false, showUser = true } = {}) {
  if (!rows.length) return html`<div class="card">${empty('Không có đề xuất', 'edit')}</div>`;
  return html`<div class="table-wrap"><table class="table"><thead><tr>${select ? html`<th style="width:32px"><input type="checkbox" data-all aria-label="Chọn tất cả"></th>` : ''}${showUser ? html`<th>Nhân sự</th>` : ''}<th>Loại</th><th>Nội dung</th><th>Ngày gửi</th><th>Trạng thái</th><th>Người duyệt, ý kiến</th></tr></thead><tbody>
    ${rows.map((x) => html`<tr class="clickable" data-cr="${x.id}">${select ? html`<td>${x.status === 'pending' ? html`<input type="checkbox" data-sel="${x.id}" aria-label="Chọn">` : ''}</td>` : ''}
      ${showUser ? html`<td>${userCell(x.user_id, x.department_name)}</td>` : ''}<td class="small">${x.kind_label}${x.source === 'onboarding' ? html`<div class="muted">Từ hội nhập</div>` : ''}</td>
      <td>${x.summary}${x.note ? html`<div class="small muted">${x.note}</div>` : ''}</td><td class="nowrap small">${fmtDateTime(x.created_at)}</td>
      <td>${sb(CR_STATUS, x.status)}</td><td class="small">${x.reviewer_name || ''}${x.review_note ? html`<div class="muted">${x.review_note}</div>` : ''}</td></tr>`)}
  </tbody></table></div>`;
}
async function changesPage(el, ctx) {
  css();
  ctx.setTitle('Đề xuất cập nhật thông tin');
  const q = ctx.query;
  const status = q.status === undefined ? 'pending' : q.status;
  const r = await api.get('/hrm/changes', { status: status === 'all' ? '' : status, kind: q.kind, q: q.q, page: q.page, size: 100 });
  const canReview = r.can_review;
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/hrm">Hồ sơ nhân sự</a>`, title: 'Đề xuất cập nhật thông tin', sub: canReview ? 'Nhân viên gửi thay đổi thông tin hồ sơ, người phụ thuộc, giấy tờ; Phòng HCTH duyệt hoặc từ chối' : 'Đề xuất cập nhật thông tin của tôi',
    actions: html`<button class="btn" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button>${!canReview ? html`<a class="btn primary" href="#/hrm/${store.me.id}">${icon('user', 'sm')} Hồ sơ của tôi</a>` : ''}`,
  })}
  ${hrNav('changes')}
  ${tabs([['pending', 'Chờ duyệt'], ['approved', 'Đã duyệt'], ['rejected', 'Từ chối'], ['cancelled', 'Đã hủy'], ['all', 'Tất cả']].map(([k, l]) => ({ key: k, label: l, href: `#/hrm/changes${qs({ ...q, status: k, page: '' })}` })), status)}
  <div class="filters"><input type="search" placeholder="Tìm tên, nội dung…" value="${q.q || ''}" data-f="q">
    <select data-f="kind"><option value="">Mọi loại</option>${opt('profile', 'Thông tin hồ sơ', q.kind)}${opt('dependent', 'Người phụ thuộc, gia đình', q.kind)}${opt('document', 'Giấy tờ', q.kind)}</select>
    <span class="ml-auto small muted">${r.total} đề xuất</span></div>
  ${canReview && status === 'pending' && r.rows.length ? html`<div class="bulk-bar" data-bulk><b data-count>0</b> đề xuất đã chọn
    <button class="btn sm success" data-bulk-approve disabled>${icon('check', 'sm')} Duyệt các đề xuất đã chọn</button><button class="btn sm danger" data-bulk-reject disabled>${icon('x', 'sm')} Từ chối</button></div>` : ''}
  ${changesTable(r.rows, { select: canReview && status === 'pending' })}
  ${r.total > r.size ? pager({ page: r.page, size: r.size, total: r.total }) : ''}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value, page: '' }, { replace: true })));
  on(el, 'click', '[data-page]', (e, b) => ctx.setQuery({ page: b.dataset.page }, { replace: true }));
  on(el, 'click', '[data-cr]', (e, t) => { if (!e.target.closest('input')) ctx.navigate(`/hrm/changes/${t.dataset.cr}`); });
  on(el, 'click', '[data-act=xlsx]', () => download(`/api/hrm/changes${qs({ status: status === 'all' ? '' : status, kind: q.kind, q: q.q, format: 'xlsx', size: 500 })}`));
  const selected = () => $$('[data-sel]', el).filter((x) => x.checked).map((x) => Number(x.dataset.sel));
  const sync = () => { const n = selected().length; const c = $('[data-count]', el); if (c) c.textContent = n; $$('[data-bulk-approve],[data-bulk-reject]', el).forEach((b) => { b.disabled = !n; }); };
  on(el, 'change', '[data-sel]', sync);
  on(el, 'change', '[data-all]', (e, t) => { $$('[data-sel]', el).forEach((x) => { x.checked = t.checked; }); sync(); });
  const bulk = async (action) => {
    const ids = selected();
    let note = null;
    if (action === 'reject') { note = await promptDialog({ title: `Từ chối ${ids.length} đề xuất`, label: 'Lý do từ chối', required: true, multiline: true, okText: 'Từ chối' }); if (note === null) return; }
    else if (!(await confirmDialog(`Duyệt ${ids.length} đề xuất đã chọn? Thông tin sẽ được cập nhật vào hồ sơ.`, { okText: 'Duyệt' }))) return;
    try {
      const res = await api.post('/hrm/changes/bulk', { ids, action, note });
      toast(`Đã xử lý ${res.done} đề xuất${res.failed ? `, ${res.failed} lỗi: ${res.results.filter((x) => !x.ok).map((x) => `#${x.id} ${x.error}`).join('; ')}` : ''}`, res.failed ? 'warning' : 'success', 8000);
      ctx.setQuery({}, { replace: true });
    } catch (e) { toastError(e); }
  };
  on(el, 'click', '[data-bulk-approve]', () => bulk('approve'));
  on(el, 'click', '[data-bulk-reject]', () => bulk('reject'));
}
async function changeDetailPage(el, ctx) {
  css();
  const c = await api.get(`/hrm/changes/${ctx.params.id}`);
  ctx.setTitle(`Đề xuất cập nhật – ${c.user_name || ''}`);
  const reload = () => ctx.navigate(`/hrm/changes/${c.id}`);
  const val = (v) => (v === null || v === undefined || v === '' ? html`<span class="muted">—</span>` : Array.isArray(v) ? v.join(', ') : (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? fmtDate(v) : String(v)));
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/hrm/changes">Đề xuất cập nhật thông tin</a>`, title: `${c.kind_label}: ${c.action_label.toLowerCase()}`,
    sub: html`${c.user_name || ''}${c.department_name ? `, ${c.department_name}` : ''}, gửi ${fmtDateTime(c.created_at)}${c.created_by_name && c.created_by !== c.user_id ? ` bởi ${c.created_by_name}` : ''}`,
    actions: html`${c.can.decide ? html`<button class="btn success" data-act="approve">${icon('check', 'sm')} Duyệt</button><button class="btn danger" data-act="reject">${icon('x', 'sm')} Từ chối</button>` : ''}
      ${c.can.cancel ? html`<button class="btn" data-act="cancel">Hủy đề xuất</button>` : ''}<a class="btn" href="#/hrm/${c.user_id}">${icon('user', 'sm')} Hồ sơ</a>`,
  })}
  <div class="grid side"><div class="stack">
    <div class="card"><div class="card-head">${icon('edit', 'sm')}<h3>Nội dung thay đổi</h3><div class="actions">${sb(CR_STATUS, c.status)}</div></div>
      <div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Thông tin</th><th>Hiện tại</th><th>Đề nghị</th></tr></thead><tbody>
      ${c.lines.map((l) => html`<tr><td>${l.label}${l.sensitive ? html` ${badge('Nhạy cảm', 'red')}` : ''}</td><td>${val(l.before)}</td><td class="bold">${c.action === 'delete' ? html`<span class="text-danger">Xóa</span>` : val(l.after)}</td></tr>`)}
      </tbody></table></div>
      ${c.note ? html`<div class="card-body small"><b>Ghi chú của người gửi:</b> ${c.note}</div>` : ''}
      ${c.review_note || c.reviewer_name ? html`<div class="card-body small"><b>${c.status === 'approved' ? 'Ý kiến duyệt' : 'Ý kiến'}:</b> ${c.review_note || ''} <span class="muted">${c.reviewer_name || ''}${c.reviewed_at ? `, ${fmtDateTime(c.reviewed_at)}` : ''}</span></div>` : ''}
    </div>
    <div class="card card-body" data-comments></div>
  </div><div class="stack">
    <div class="card card-body"><div class="bold mb">${icon('paperclip', 'sm')} Tệp kèm theo</div>${c.files.length ? fileLinks(c.files) : html`<span class="muted small">Không có tệp</span>`}</div>
  </div></div>`);
  mountComments($('[data-comments]', el), { entity: 'hrm_change_request', entityId: c.id });
  on(el, 'click', '[data-act=approve]', async () => {
    const r = await formModal({ title: 'Duyệt đề xuất', size: 'sm', submitText: 'Duyệt', fields: [{ name: 'note', label: 'Ý kiến (không bắt buộc)', type: 'textarea', rows: 2 }], onSubmit: (v) => api.post(`/hrm/changes/${c.id}/approve`, v) });
    if (r) { toast('Đã duyệt, thông tin đã cập nhật vào hồ sơ', 'success'); reload(); }
  });
  on(el, 'click', '[data-act=reject]', async () => {
    const note = await promptDialog({ title: 'Từ chối đề xuất', label: 'Lý do từ chối', required: true, multiline: true, okText: 'Từ chối' });
    if (note === null) return;
    try { await api.post(`/hrm/changes/${c.id}/reject`, { note }); toast('Đã từ chối', 'success'); reload(); } catch (e) { toastError(e); }
  });
  on(el, 'click', '[data-act=cancel]', async () => {
    if (!(await confirmDialog('Hủy đề xuất này?', { danger: true, okText: 'Hủy đề xuất' }))) return;
    try { await api.post(`/hrm/changes/${c.id}/cancel`, {}); toast('Đã hủy', 'success'); reload(); } catch (e) { toastError(e); }
  });
}

// ------------------------------------------------------------------ Tạo văn bản từ mẫu Word
async function generateDialog({ userIds = [], decisionId = null, templateId = null } = {}) {
  let list;
  try { list = await api.get('/hrm/templates'); } catch (e) { toastError(e); return; }
  if (!list.length) { toast('Chưa có mẫu văn bản. Thêm mẫu tại Hồ sơ nhân sự, Mẫu văn bản.', 'warning', 6000); return; }
  const r = await formModal({
    title: decisionId ? 'Tạo văn bản từ quyết định' : 'Tạo văn bản từ mẫu Word', size: 'lg', submitText: 'Tạo văn bản',
    values: { template_id: templateId || list[0].id, user_ids: userIds, save: true },
    fields: [
      { name: 'template_id', label: 'Mẫu văn bản', type: 'select', required: true, numeric: true, options: list.map((t) => ({ value: t.id, label: `${t.kind_label}: ${t.name}` })) },
      decisionId ? null : { name: 'user_ids', label: 'Nhân sự (chọn nhiều để tạo hàng loạt, nhận gói .zip)', type: 'users', required: true },
      { type: 'section', label: 'Thông tin văn bản (điền vào biến tương ứng, có thể để trống)', name: '_s1' },
      { name: 'so_quyet_dinh', label: 'Số văn bản {{so_quyet_dinh}}' }, { name: 'ngay_ky', label: 'Ngày ký {{ngay_ky}}', type: 'date' },
      { name: 'ngay_hieu_luc', label: 'Ngày hiệu lực {{ngay_hieu_luc}}', type: 'date' }, { name: 'den_ngay', label: 'Đến ngày {{den_ngay}}', type: 'date' },
      { name: 'noi_dung', label: 'Nội dung {{noi_dung}}', type: 'textarea', rows: 2 },
      { name: 'save', label: 'Lưu hồ sơ', type: 'checkbox', checkLabel: 'Lưu tệp vào hồ sơ từng người (Giấy tờ, Tệp khác)' },
    ].filter(Boolean),
    onSubmit: async (v) => {
      const extra = {};
      for (const k of ['so_quyet_dinh', 'ngay_ky', 'ngay_hieu_luc', 'den_ngay', 'noi_dung']) if (v[k]) extra[k] = v[k];
      return api.post(`/hrm/templates/${v.template_id}/generate`, { user_ids: decisionId ? undefined : v.user_ids, decision_id: decisionId || undefined, extra, save: !!v.save });
    },
  });
  if (r) {
    toast(`Đã tạo ${r.count} văn bản${r.saved ? `, lưu vào ${r.saved} hồ sơ` : ''}`, 'success');
    download(`/api/files/${r.file_id}`);
  }
}

// ------------------------------------------------------------------ Vị trí việc làm, định biên
async function positionsPage(el, ctx) {
  css();
  ctx.setTitle('Vị trí việc làm');
  const q = ctx.query;
  const man = isManage();
  const view = q.view || 'list';
  const [r, rep] = await Promise.all([api.get('/hrm/positions', { all: man ? '1' : '' }), view === 'report' ? api.get('/hrm/positions/report') : null]);
  drop('positions');
  const reload = () => { drop('positions'); ctx.setQuery({}, { replace: true }); };
  const diffBadge = (d) => (d === null || d === undefined ? html`<span class="muted small">Chưa có định biên</span>` : d < 0 ? badge(`Thiếu ${-d}`, 'red') : d > 0 ? badge(`Thừa ${d}`, 'orange') : badge('Đủ', 'green'));
  const rows = r.rows.filter((p) => (!q.group || p.group_kind === q.group) && (!q.q || `${p.code} ${p.name}`.toLowerCase().includes(String(q.q).toLowerCase())));
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/hrm">Hồ sơ nhân sự</a>`, title: 'Vị trí việc làm', sub: 'Danh mục vị trí việc làm theo NĐ 106/2020/NĐ-CP, định biên theo phòng, số hiện có (tự đếm từ hồ sơ)',
    actions: html`${man ? html`<button class="btn primary" data-act="add">${icon('plus', 'sm')} Thêm vị trí</button>` : ''}
      <button class="btn" data-act="catalog">${icon('download', 'sm')} Xuất danh mục</button><button class="btn" data-act="report-xlsx">${icon('download', 'sm')} Báo cáo định biên (Excel)</button>`,
  })}
  ${hrNav('positions')}
  ${tabs([{ key: 'list', label: 'Danh mục', href: '#/hrm/positions' }, { key: 'report', label: 'Định biên, hiện có theo phòng', href: '#/hrm/positions?view=report' }], view)}
  ${view === 'report' ? html`
    <div class="grid c3 mb">${rep.departments.map((d) => html`<div class="card stat ${d.lack ? 'tone-red' : ''}"><div class="val">${d.current}/${d.quota}</div><div class="lbl">${d.department_name}: hiện có / định biên${d.lack ? `, thiếu ${d.lack}` : ''}${d.excess ? `, thừa ${d.excess}` : ''}</div></div>`)}
      <div class="card stat ${rep.unassigned ? 'tone-orange' : ''}"><div class="val">${rep.unassigned}</div><div class="lbl">Nhân sự đang làm việc chưa gán vị trí</div></div></div>
    <div class="card">${rep.rows.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Phòng</th><th>Mã</th><th>Vị trí việc làm</th><th>Nhóm</th><th class="num">Định biên</th><th class="num">Hiện có</th><th>Thiếu, thừa</th></tr></thead><tbody>
      ${rep.rows.map((x) => html`<tr><td>${x.department_name}</td><td>${x.code}</td><td class="bold">${x.name}</td><td class="small">${x.group_name}</td><td class="num">${x.quota ?? ''}</td><td class="num">${x.current}</td><td>${diffBadge(x.diff)}</td></tr>`)}
    </tbody></table></div>` : html`<div class="card-body">${empty('Chưa có định biên, chưa gán vị trí cho nhân sự', 'briefcase')}</div>`}</div>`
  : html`
    <div class="filters"><input type="search" placeholder="Tìm mã, tên vị trí…" value="${q.q || ''}" data-f="q">
      <select data-f="group"><option value="">Mọi nhóm</option>${Object.entries(JP_GROUPS).map(([k, l]) => opt(k, l, q.group))}</select>
      <span class="ml-auto small muted">${rows.length} vị trí</span></div>
    ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Mã</th><th>Vị trí việc làm</th><th>Nhóm</th><th>Chức danh nghề nghiệp, hạng</th><th class="num">Định biên</th><th class="num">Hiện có</th><th>Thiếu, thừa</th><th></th></tr></thead><tbody>
      ${rows.map((p) => html`<tr class="clickable ${p.active ? '' : 'muted'}" data-pid="${p.id}"><td class="nowrap">${p.code}</td><td><div class="bold">${p.name}</div>${p.active ? '' : badge('Đã vô hiệu hóa', 'gray')}</td>
        <td class="small">${p.group_name}</td><td class="small">${p.rank_title || ''}${p.rank_grade ? `, hạng ${p.rank_grade}` : ''}${p.rank_code ? html`<div class="muted">${p.rank_code}</div>` : ''}</td>
        <td class="num">${p.quota_total || ''}</td><td class="num">${p.current_total}</td><td>${p.quotas.some((x) => x.quota !== null && x.quota !== undefined) ? diffBadge(p.diff) : html`<span class="muted small">—</span>`}</td>
        <td class="nowrap">${man ? html`<button class="btn xs" data-quota="${p.id}" title="Định biên theo phòng">${icon('layers', 'sm')}</button><button class="btn xs" data-assign="${p.id}" title="Gán nhân sự">${icon('users', 'sm')}</button><button class="btn xs" data-edit="${p.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-toggle="${p.id}" title="${p.active ? 'Vô hiệu hóa' : 'Dùng lại'}">${icon(p.active ? 'lock' : 'unlock', 'sm')}</button><button class="btn xs ghost" data-del="${p.id}" title="Xóa">${icon('trash', 'sm')}</button>` : ''}</td></tr>`)}
    </tbody></table></div>` : html`<div class="card">${empty('Chưa có vị trí việc làm', 'briefcase')}</div>`}`}`);
  const find = (id) => r.rows.find((x) => String(x.id) === String(id));
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-act=catalog]', () => download('/api/hrm/positions/export?format=xlsx'));
  on(el, 'click', '[data-act=report-xlsx]', () => download('/api/hrm/positions/report?format=xlsx'));
  const form = async (p) => {
    const res = await formModal({
      title: p ? `Sửa vị trí việc làm ${p.code}` : 'Thêm vị trí việc làm', size: 'lg', values: p ? { ...p, active: !!p.active } : { group_kind: 'professional', active: true },
      fields: [
        { name: 'code', label: 'Mã vị trí', required: true, help: 'Chữ, số, dấu chấm, gạch; VD CM-KT' }, { name: 'name', label: 'Tên vị trí việc làm', required: true },
        { name: 'group_kind', label: 'Nhóm vị trí', type: 'select', required: true, options: mapOpts(JP_GROUPS) }, { name: 'sort_order', label: 'Thứ tự', type: 'number', min: 0 },
        { name: 'rank_title', label: 'Chức danh nghề nghiệp tương ứng' }, { name: 'rank_grade', label: 'Hạng' }, { name: 'rank_code', label: 'Mã số chức danh nghề nghiệp' },
        { name: 'active', label: 'Trạng thái', type: 'checkbox', checkLabel: 'Đang sử dụng' },
        { name: 'description', label: 'Bản mô tả công việc', type: 'textarea', rows: 5 }, { name: 'competency', label: 'Khung năng lực', type: 'textarea', rows: 5 },
        { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      ],
      onSubmit: (v) => { const b = { ...v, active: v.active ? 1 : 0 }; return p ? api.put(`/hrm/positions/${p.id}`, b) : api.post('/hrm/positions', b); },
    });
    if (res) { toast('Đã lưu', 'success'); reload(); }
  };
  on(el, 'click', '[data-act=add]', () => form(null));
  on(el, 'click', '[data-edit]', (e, b) => { e.stopPropagation(); form(find(b.dataset.edit)); });
  on(el, 'click', '[data-toggle]', async (e, b) => {
    e.stopPropagation();
    const p = find(b.dataset.toggle);
    if (p.active && !(await confirmDialog(`Vô hiệu hóa vị trí ${p.code} ${p.name}? Vị trí không còn chọn được khi gán, tuyển dụng; dữ liệu cũ giữ nguyên.`, { okText: 'Vô hiệu hóa' }))) return;
    try { await api.put(`/hrm/positions/${p.id}`, { active: p.active ? 0 : 1 }); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-del]', async (e, b) => {
    e.stopPropagation();
    const p = find(b.dataset.del);
    if (!(await confirmDialog(`Xóa vị trí ${p.code} ${p.name}?`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/hrm/positions/${p.id}`); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-quota]', async (e, b) => {
    e.stopPropagation();
    const p = find(b.dataset.quota);
    const vals = {}; for (const x of p.quotas) if (x.department_id) vals[`q_${x.department_id}`] = x.quota;
    const res = await formModal({
      title: `Định biên: ${p.code} ${p.name}`, values: vals,
      intro: html`<div class="small muted">Định biên đặt theo phòng cấp cao nhất; nhân sự ở tổ thuộc phòng được cộng về phòng. Để trống = không đặt định biên.</div>`,
      fields: r.departments.map((d) => ({ name: `q_${d.id}`, label: `${d.name} (hiện có ${(p.quotas.find((x) => x.department_id === d.id) || { current: 0 }).current})`, type: 'number', min: 0 })),
      onSubmit: (v) => api.put(`/hrm/positions/${p.id}/quotas`, { quotas: r.departments.map((d) => ({ department_id: d.id, quota: v[`q_${d.id}`] })) }),
    });
    if (res) { toast('Đã lưu định biên', 'success'); reload(); }
  });
  on(el, 'click', '[data-assign]', async (e, b) => {
    e.stopPropagation();
    const p = find(b.dataset.assign);
    const res = await formModal({
      title: `Gán vị trí ${p.code} ${p.name}`, fields: [{ name: 'user_ids', label: 'Nhân sự', type: 'users', required: true }],
      intro: html`<div class="small muted">Vị trí việc làm trong hồ sơ của người được chọn được thay bằng vị trí này.</div>`,
      onSubmit: (v) => api.post(`/hrm/positions/${p.id}/assign`, v),
    });
    if (res) { toast(`Đã gán cho ${res.assigned} người`, 'success'); reload(); }
  });
  const showDetail = async (id) => {
    let p;
    try { p = await api.get(`/hrm/positions/${id}`); } catch (err) { toastError(err); return; }
    modal({
      title: `${p.code} ${p.name}`, size: 'lg', footer: html`<button class="btn" data-close>Đóng</button>`,
      body: html`<div class="detail-grid mb"><div class="k">Nhóm</div><div>${p.group_name}</div><div class="k">Chức danh nghề nghiệp</div><div>${dash(p.rank_title)}${p.rank_grade ? `, hạng ${p.rank_grade}` : ''}${p.rank_code ? ` (${p.rank_code})` : ''}</div>
        <div class="k">Định biên, hiện có</div><div>${p.quota_total || 0} / ${p.current_total}</div></div>
        <div class="section-title">Bản mô tả công việc</div><div class="pre small mb">${p.description || '—'}</div>
        <div class="section-title">Khung năng lực</div><div class="pre small mb">${p.competency || '—'}</div>
        <div class="section-title">Định biên theo phòng</div>${p.quotas.length ? html`<table class="table mb"><tbody>${p.quotas.map((x) => html`<tr><td>${x.department_name}</td><td class="num">${x.quota ?? '—'}</td><td class="num">${x.current}</td></tr>`)}</tbody></table>` : html`<div class="muted small mb">Chưa có</div>`}
        <div class="section-title">Nhân sự đang giữ vị trí (${p.people.length})</div>${p.people.length ? p.people.map((u) => html`<div class="row" style="padding:4px 0">${userCell(u.id, u.department_name)}</div>`) : html`<div class="muted small">Chưa có</div>`}`,
    });
  };
  on(el, 'click', '[data-pid]', (e, t) => { if (!e.target.closest('button')) showDetail(t.dataset.pid); });
  if (q.id) showDetail(q.id);
}

// ------------------------------------------------------------------ Trang tổng hợp Giấy tờ
async function documentsPage(el, ctx) {
  css();
  ctx.setTitle('Giấy tờ nhân sự');
  if (!isHr()) { el.innerHTML = String(html`${pageHead({ title: 'Giấy tờ nhân sự' })}<div class="card">${empty('Chỉ cán bộ được cấp quyền quản lý hồ sơ nhân sự xem trang này (giấy tờ là dữ liệu nhạy cảm)', 'lock')}</div>`); return; }
  const q = ctx.query;
  const status = q.status === undefined ? 'expiring' : q.status;
  const [r, types] = await Promise.all([api.get('/hrm/documents', { status: status === 'all' ? '' : status, type_id: q.type_id, department_id: q.department_id, q: q.q, page: q.page, size: 50 }), docTypes()]);
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/hrm">Hồ sơ nhân sự</a>`, title: 'Giấy tờ nhân sự', sub: 'Theo dõi số hiệu, ngày cấp, ngày hết hạn; nhắc tự động trước khi hết hạn',
    actions: html`<button class="btn" data-act="remind">${icon('bell', 'sm')} Gửi nhắc ngay</button><button class="btn" data-act="bulk">${icon('upload', 'sm')} Tải lên nhiều tệp</button>
      <button class="btn" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button>`,
  })}
  ${hrNav('documents')}
  ${tabs([['expiring', 'Sắp hết hạn'], ['expired', 'Đã hết hạn'], ['valid', 'Còn hạn'], ['noexpiry', 'Không thời hạn'], ['all', 'Tất cả']].map(([k, l]) => ({ key: k, label: l, count: k === 'all' ? undefined : r.counts[k], href: `#/hrm/documents${qs({ ...q, status: k, page: '' })}` })), status)}
  <div class="filters"><input type="search" placeholder="Tìm tên, loại giấy tờ…" value="${q.q || ''}" data-f="q">
    <select data-f="type_id"><option value="">Mọi loại giấy tờ</option>${types.map((t) => opt(t.id, t.name, q.type_id))}</select>
    <select data-f="department_id"><option value="">Tất cả phòng ban</option>${store.depts.map((d) => opt(d.id, d.name, q.department_id))}</select>
    <span class="ml-auto small muted">${r.total} giấy tờ</span></div>
  ${r.rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Nhân sự</th><th>Loại giấy tờ</th><th>Số hiệu</th><th>Ngày cấp, nơi cấp</th><th>Hết hạn</th><th>Tình trạng</th><th>Tệp</th></tr></thead><tbody>
    ${r.rows.map((x) => html`<tr class="clickable" data-go="/hrm/${x.user_id}?tab=files"><td>${userCell(x.user_id, x.department_name)}</td><td class="bold">${x.type_name}</td><td>${x.doc_no || ''}</td>
      <td class="small">${fmtDate(x.issue_date)}${x.issue_place ? html`<div class="muted">${x.issue_place}</div>` : ''}</td><td class="nowrap">${fmtDate(x.expiry_date)}</td>
      <td>${sb(DOC_STATUS, x.status)}${x.days_left !== null && x.status !== 'noexpiry' ? html`<div class="small muted">${x.days_left >= 0 ? `còn ${x.days_left} ngày` : `quá ${-x.days_left} ngày`}</div>` : ''}</td><td class="num">${x.file_count}</td></tr>`)}
  </tbody></table></div>${r.total > r.size ? pager({ page: r.page, size: r.size, total: r.total }) : ''}` : html`<div class="card">${empty('Không có giấy tờ phù hợp', 'file-text')}</div>`}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value, page: '' }, { replace: true })));
  on(el, 'click', '[data-page]', (e, b) => ctx.setQuery({ page: b.dataset.page }, { replace: true }));
  on(el, 'click', '[data-go]', (e, t) => ctx.navigate(t.dataset.go));
  on(el, 'click', '[data-act=xlsx]', () => download(`/api/hrm/documents${qs({ status: status === 'all' ? '' : status, type_id: q.type_id, department_id: q.department_id, q: q.q, format: 'xlsx' })}`));
  on(el, 'click', '[data-act=remind]', async () => { try { const x = await api.post('/hrm/documents/reminders/run', {}); toast(`Đã gửi nhắc ${x.sent} giấy tờ (giấy tờ đã nhắc không gửi lại)`, 'success'); } catch (e) { toastError(e); } });
  on(el, 'click', '[data-act=bulk]', () => bulkUpload(() => ctx.setQuery({}, { replace: true })));
}
/** Tải lên nhiều tệp, nhận diện “mãNV_mãLoại”, xem trước rồi lưu. */
function bulkUpload(done) {
  let ids = [];
  const m = modal({
    title: 'Tải lên nhiều tệp giấy tờ', size: 'lg',
    body: html`<div class="small mb">Đặt tên tệp theo dạng <b>mãNV_mãLoại</b>, VD <code>nguyenvana_CCCD.pdf</code>, <code>NV012_CCHN_2.jpg</code> (mã NV là mã nhân viên, không có thì tên đăng nhập; mã loại xem tại Danh mục, Loại giấy tờ).
      Các tệp cùng người, cùng loại được gộp vào một giấy tờ; sau khi lưu, bổ sung số hiệu, ngày cấp, ngày hết hạn trong hồ sơ.</div>
      <input type="file" multiple data-files><div data-res class="mt"></div>`,
    footer: html`<button class="btn" data-close>Đóng</button><button class="btn" data-check>Nhận diện</button><button class="btn primary" data-save disabled>Lưu giấy tờ</button>`,
  });
  const res = $('[data-res]', m.el);
  const show = (r, saved) => {
    res.innerHTML = String(html`<div class="mb">${saved ? `Đã tạo ${r.created.length} giấy tờ từ ${r.matched} tệp` : `Nhận diện được ${r.matched} tệp`}${r.failed ? html`, <span class="text-danger">${r.failed} tệp không nhận diện được</span>` : ''}.</div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Tệp</th><th>Nhân sự</th><th>Loại giấy tờ</th><th>Kết quả</th></tr></thead><tbody>
      ${r.items.map((x) => html`<tr><td class="small">${x.file_name}</td><td>${x.user_name || ''}</td><td>${x.type_name || ''}</td><td>${x.error ? html`<span class="text-danger small">${x.error}</span>` : badge(saved ? 'Đã lưu' : 'Hợp lệ', 'green')}</td></tr>`)}</tbody></table></div>`);
  };
  $('[data-files]', m.el).addEventListener('change', () => { ids = []; $('[data-save]', m.el).disabled = true; res.innerHTML = ''; });
  $('[data-check]', m.el).addEventListener('click', async () => {
    try {
      const fl = [...($('[data-files]', m.el).files || [])];
      if (!fl.length) { toast('Chọn tệp', 'warning'); return; }
      if (!ids.length) { for (let i = 0; i < fl.length; i += 20) ids.push(...(await api.upload(fl.slice(i, i + 20))).map((f) => f.id)); }
      const r = await api.post('/hrm/documents/bulk', { file_ids: ids, dry_run: true });
      show(r, false);
      $('[data-save]', m.el).disabled = !r.matched;
    } catch (e) { toastError(e); }
  });
  $('[data-save]', m.el).addEventListener('click', async () => {
    try {
      const r = await api.post('/hrm/documents/bulk', { file_ids: ids, dry_run: false });
      show(r, true); $('[data-save]', m.el).disabled = true; ids = [];
      toast(`Đã tạo ${r.created.length} giấy tờ`, 'success'); if (done) done();
    } catch (e) { toastError(e); }
  });
}

// ------------------------------------------------------------------ Mẫu văn bản Word
async function templatesPage(el, ctx) {
  css();
  ctx.setTitle('Mẫu văn bản');
  if (!isManage()) { el.innerHTML = String(html`${pageHead({ title: 'Mẫu văn bản' })}<div class="card">${empty('Bạn không có quyền quản lý mẫu văn bản', 'lock')}</div>`); return; }
  const [list, vars] = await Promise.all([api.get('/hrm/templates', { all: '1' }), api.get('/hrm/templates/variables')]);
  const reload = () => ctx.setQuery({}, { replace: true });
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/hrm">Hồ sơ nhân sự</a>`, title: 'Mẫu văn bản Word', sub: 'Hợp đồng làm việc, hợp đồng lao động, quyết định, giấy xác nhận: tạo cho một người hoặc hàng loạt',
    actions: html`<button class="btn" data-act="vars">${icon('list', 'sm')} Danh sách biến</button><button class="btn primary" data-act="add">${icon('plus', 'sm')} Thêm mẫu</button>`,
  })}
  ${hrNav('templates')}
  <div class="card card-body mb small">${vars.syntax} Biến nhạy cảm (CCCD, BHXH, mã số thuế, tài khoản) chỉ được điền khi người tạo có quyền quản lý hồ sơ nhân sự. Tên tệp tạo ra theo dạng <b>mã_Họ_Tên_Tên_mẫu.docx</b>.</div>
  ${list.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Mẫu</th><th>Loại</th><th>Biến trong mẫu</th><th>Tệp mẫu</th><th>Tình trạng</th><th></th></tr></thead><tbody>
    ${list.map((t) => html`<tr><td><div class="bold">${t.name}</div>${t.description ? html`<div class="small muted">${t.description}</div>` : ''}</td><td class="small">${t.kind_label}</td>
      <td class="small">${t.placeholders.length} biến${t.unknown.length ? html`<div class="text-danger">Chưa hỗ trợ (để trống): ${t.unknown.join(', ')}</div>` : ''}</td>
      <td class="small">${t.file ? html`<a href="/api/files/${t.file.id}">${t.file.original_name}</a>` : '—'}</td><td>${t.active ? badge('Đang dùng', 'green') : badge('Ngừng dùng', 'gray')}</td>
      <td class="nowrap">${t.active ? html`<button class="btn xs primary" data-gen="${t.id}">${icon('file', 'sm')} Tạo văn bản</button>` : ''}<button class="btn xs" data-edit="${t.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-del="${t.id}" title="Xóa">${icon('trash', 'sm')}</button></td></tr>`)}
  </tbody></table></div>` : html`<div class="card">${empty('Chưa có mẫu văn bản. Soạn mẫu bằng Word, gõ biến dạng {{ho_ten}} rồi tải lên.', 'file')}</div>`}`);
  const kinds = mapOpts(vars.kinds);
  const form = async (t) => {
    const r = await formModal({
      title: t ? 'Sửa mẫu văn bản' : 'Thêm mẫu văn bản', values: t ? { ...t, active: !!t.active } : { kind: 'hdlv', active: true },
      fields: [
        { name: 'name', label: 'Tên mẫu', required: true, full: true }, { name: 'kind', label: 'Loại văn bản', type: 'select', required: true, options: kinds },
        { name: 'active', label: 'Tình trạng', type: 'checkbox', checkLabel: 'Đang dùng' }, { name: 'description', label: 'Mô tả', type: 'textarea', rows: 2 },
        { name: 'file_ids', label: t ? 'Thay tệp mẫu .docx (không bắt buộc)' : 'Tệp mẫu .docx', type: 'files', required: !t },
      ],
      onSubmit: async (v) => {
        const body = { name: v.name, kind: v.kind, description: v.description, active: v.active ? 1 : 0 };
        if (v.file_ids && v.file_ids.length) body.file_id = v.file_ids[v.file_ids.length - 1];
        const res = t ? await api.put(`/hrm/templates/${t.id}`, body) : await api.post('/hrm/templates', body);
        if (res.unknown && res.unknown.length) toast(`Mẫu có biến chưa hỗ trợ (sẽ để trống): ${res.unknown.join(', ')}`, 'warning', 8000);
        return res;
      },
    });
    if (r) { toast('Đã lưu mẫu', 'success'); reload(); }
  };
  const find = (id) => list.find((x) => String(x.id) === String(id));
  on(el, 'click', '[data-act=add]', () => form(null));
  on(el, 'click', '[data-edit]', (e, b) => form(find(b.dataset.edit)));
  on(el, 'click', '[data-gen]', (e, b) => generateDialog({ templateId: Number(b.dataset.gen) }));
  on(el, 'click', '[data-del]', async (e, b) => {
    const t = find(b.dataset.del);
    if (!(await confirmDialog(`Xóa mẫu “${t.name}”?`, { danger: true, okText: 'Xóa' }))) return;
    try { await api.del(`/hrm/templates/${t.id}`); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
  });
  on(el, 'click', '[data-act=vars]', () => {
    const groups = new Map();
    for (const v of vars.vars) { if (!groups.has(v.group)) groups.set(v.group, []); groups.get(v.group).push(v); }
    modal({
      title: 'Danh sách biến hợp lệ trong mẫu Word', size: 'lg', footer: html`<button class="btn" data-close>Đóng</button>`,
      body: html`<div class="small mb">${vars.syntax}</div>${[...groups.entries()].map(([g, list2]) => html`<div class="section-title">${g}</div><table class="table mb"><tbody>${list2.map((v) => html`<tr><td class="nowrap"><code>{{${v.key}}}</code></td><td>${v.label}${v.sensitive ? html` ${badge('Nhạy cảm', 'red')}` : ''}</td></tr>`)}</tbody></table>`)}
        <div class="section-title">Bảng lặp (đặt trong một dòng bảng)</div><table class="table"><tbody>${vars.loops.map((v) => html`<tr><td class="nowrap"><code>{{#${v.key}}} … {{/${v.key}}}</code></td><td>${v.label}</td></tr>`)}</tbody></table>`,
    });
  });
}

// ------------------------------------------------------------------ Danh mục, cấu hình
async function settingsPage(el, ctx) {
  css();
  ctx.setTitle('Danh mục hồ sơ nhân sự');
  if (!isManage()) { el.innerHTML = String(html`${pageHead({ title: 'Danh mục' })}<div class="card">${empty('Bạn không có quyền quản lý danh mục hồ sơ nhân sự', 'lock')}</div>`); return; }
  const tab = ctx.query.tab || 'custom';
  const reload = () => { cache = {}; ctx.setQuery({}, { replace: true }); };
  el.innerHTML = String(html`${pageHead({ crumbs: html`<a href="#/hrm">Hồ sơ nhân sự</a>`, title: 'Danh mục, cấu hình hồ sơ nhân sự' })}
  ${hrNav('settings')}
  ${tabs([['custom', 'Trường tùy chỉnh'], ['doctypes', 'Loại giấy tờ'], ['ctypes', 'Loại hợp đồng'], ['reasons', 'Lý do nghỉ việc'], ['policy', 'Quy định tự cập nhật'], ['general', 'Cấu hình chung']]
    .map(([k, l]) => ({ key: k, label: l, href: `#/hrm/settings?tab=${k}` })), tab)}
  <div data-box></div>`);
  const box = $('[data-box]', el);
  const yes = (v) => (v ? badge('Có', 'blue') : html`<span class="muted small">Không</span>`);
  const active = (v) => (v ? badge('Đang dùng', 'green') : badge('Ngừng dùng', 'gray'));
  const crud = ({ base, rows, head, row, fields, title, values = () => ({}), toBody = (v) => v, addLabel }) => {
    box.innerHTML = String(html`<div class="card"><div class="card-head"><h3>${title} (${rows.length})</h3><div class="actions"><button class="btn sm primary" data-add>${icon('plus', 'sm')} ${addLabel}</button></div></div>
      ${rows.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr>${head.map((h) => html`<th>${h}</th>`)}<th></th></tr></thead><tbody>
      ${rows.map((x) => html`<tr>${row(x)}<td class="nowrap"><button class="btn xs" data-edit="${x.id}" title="Sửa">${icon('edit', 'sm')}</button><button class="btn xs ghost" data-del="${x.id}" title="Xóa">${icon('trash', 'sm')}</button></td></tr>`)}</tbody></table></div>`
      : html`<div class="card-body">${empty('Chưa có dữ liệu', 'list')}</div>`}</div>`);
    const form = async (x) => {
      const r = await formModal({ title: x ? `Sửa: ${x.name || x.label}` : addLabel, size: 'lg', fields: fields(x), values: x ? values(x) : {}, onSubmit: (v) => (x ? api.put(`/hrm/${base}/${x.id}`, toBody(v)) : api.post(`/hrm/${base}`, toBody(v))) });
      if (r) { toast('Đã lưu', 'success'); reload(); }
    };
    on(box, 'click', '[data-add]', () => form(null));
    on(box, 'click', '[data-edit]', (e, b) => form(rows.find((x) => String(x.id) === b.dataset.edit)));
    on(box, 'click', '[data-del]', async (e, b) => {
      const x = rows.find((y) => String(y.id) === b.dataset.del);
      if (!(await confirmDialog(`Xóa “${x.name || x.label}”?`, { danger: true, okText: 'Xóa' }))) return;
      try { await api.del(`/hrm/${base}/${x.id}`); toast('Đã xóa', 'success'); reload(); } catch (err) { toastError(err); }
    });
  };
  if (tab === 'custom') {
    const r = await api.get('/hrm/custom-fields', { all: '1' });
    crud({
      base: 'custom-fields', rows: r.rows, title: 'Trường tùy chỉnh của hồ sơ', addLabel: 'Thêm trường',
      head: ['Tên trường', 'Nhóm', 'Kiểu', 'Bắt buộc', 'Nhạy cảm', 'Số hồ sơ có dữ liệu', 'Tình trạng'],
      row: (f) => html`<td class="bold">${f.label}${f.options.length ? html`<div class="small muted">${f.options.join(', ')}</div>` : ''}</td><td class="small">${f.group_name || ''}</td><td class="small">${CF_TYPES[f.field_type]}</td><td>${yes(f.required)}</td><td>${f.sensitive ? badge('Nhạy cảm', 'red') : yes(0)}</td><td class="num">${f.value_count}</td><td>${active(f.active)}</td>`,
      fields: () => [
        { name: 'label', label: 'Tên trường', required: true }, { name: 'group_name', label: 'Nhóm (tiêu đề thẻ trong hồ sơ)', placeholder: 'VD Thông tin bổ sung' },
        { name: 'field_type', label: 'Kiểu dữ liệu', type: 'select', required: true, options: mapOpts(CF_TYPES) }, { name: 'sort_order', label: 'Thứ tự', type: 'number', min: 0 },
        { name: 'options_text', label: 'Danh sách lựa chọn (mỗi dòng một lựa chọn)', type: 'textarea', rows: 4 },
        { name: 'required', label: 'Bắt buộc', type: 'checkbox', checkLabel: 'Bắt buộc nhập khi Phòng HCTH sửa hồ sơ' },
        { name: 'sensitive', label: 'Nhạy cảm', type: 'checkbox', checkLabel: 'Chỉ Phòng HCTH (quyền quản lý hồ sơ) và chính chủ xem' },
        { name: 'active', label: 'Tình trạng', type: 'checkbox', checkLabel: 'Đang dùng' }, { name: 'help', label: 'Hướng dẫn nhập', full: true },
      ],
      values: (f) => ({ ...f, options_text: (f.options || []).join('\n'), required: !!f.required, sensitive: !!f.sensitive, active: !!f.active }),
      toBody: (v) => ({ label: v.label, group_name: v.group_name, field_type: v.field_type, sort_order: v.sort_order, help: v.help, required: v.required ? 1 : 0, sensitive: v.sensitive ? 1 : 0, active: v.active === false ? 0 : 1, options: String(v.options_text || '').split('\n').map((s) => s.trim()).filter(Boolean) }),
    });
    const hint = document.createElement('div');
    hint.className = 'small muted mt';
    hint.textContent = 'Trường tùy chỉnh hiện trong hồ sơ (thẻ Thông tin chung), dùng để lọc danh sách và có cột trong Danh sách trích ngang. Quy định nhân viên được tự sửa hay phải duyệt đặt tại thẻ Quy định tự cập nhật.';
    box.appendChild(hint);
  } else if (tab === 'doctypes') {
    const rows = await api.get('/hrm/doc-types', { all: '1' });
    crud({
      base: 'doc-types', rows, title: 'Loại giấy tờ', addLabel: 'Thêm loại giấy tờ',
      head: ['Mã', 'Tên loại', 'Có thời hạn', 'Nhắc trước (ngày)', 'Người nhận nhắc', 'Ẩn với nhân viên', 'Số giấy tờ', 'Tình trạng'],
      row: (t) => html`<td class="nowrap">${t.code}</td><td class="bold">${t.name}${t.note ? html`<div class="small muted">${t.note}</div>` : ''}</td><td>${yes(t.has_expiry)}</td><td class="num">${t.has_expiry ? t.remind_days : ''}</td>
        <td class="small">${[t.notify_hr ? 'Phòng HCTH' : null, t.notify_self ? 'Chính chủ' : null, t.notify_manager ? 'Quản lý trực tiếp' : null].filter(Boolean).join(', ')}</td><td>${yes(t.hidden_from_self)}</td><td class="num">${t.doc_count}</td><td>${active(t.active)}</td>`,
      fields: () => [
        { name: 'code', label: 'Mã loại (dùng trong tên tệp mãNV_mãLoại)', required: true }, { name: 'name', label: 'Tên loại giấy tờ', required: true },
        { name: 'has_expiry', label: 'Thời hạn', type: 'checkbox', checkLabel: 'Có ngày hết hạn' }, { name: 'remind_days', label: 'Nhắc trước khi hết hạn (ngày)', type: 'number', min: 0 },
        { name: 'recipients', label: 'Người nhận nhắc', type: 'checks', options: [{ value: 'hr', label: 'Phòng HCTH' }, { value: 'self', label: 'Chính chủ' }, { value: 'manager', label: 'Quản lý trực tiếp' }] },
        { name: 'hidden_from_self', label: 'Ẩn với chính nhân viên', type: 'checkbox', checkLabel: 'Nhân viên không xem được giấy tờ loại này' },
        { name: 'active', label: 'Tình trạng', type: 'checkbox', checkLabel: 'Đang dùng' }, { name: 'sort_order', label: 'Thứ tự', type: 'number', min: 0 },
        { name: 'note', label: 'Ghi chú, căn cứ', type: 'textarea', rows: 2 },
      ],
      values: (t) => ({ ...t, has_expiry: !!t.has_expiry, hidden_from_self: !!t.hidden_from_self, active: !!t.active, recipients: [t.notify_hr ? 'hr' : null, t.notify_self ? 'self' : null, t.notify_manager ? 'manager' : null].filter(Boolean) }),
      toBody: (v) => ({ code: v.code, name: v.name, has_expiry: v.has_expiry ? 1 : 0, remind_days: v.remind_days || 0, hidden_from_self: v.hidden_from_self ? 1 : 0, active: v.active === false ? 0 : 1, sort_order: v.sort_order, note: v.note,
        notify_hr: (v.recipients || []).includes('hr') ? 1 : 0, notify_self: (v.recipients || []).includes('self') ? 1 : 0, notify_manager: (v.recipients || []).includes('manager') ? 1 : 0 }),
    });
  } else if (tab === 'ctypes') {
    const rows = await api.get('/hrm/contract-types', { all: '1' });
    crud({
      base: 'contract-types', rows, title: 'Loại hợp đồng', addLabel: 'Thêm loại hợp đồng',
      head: ['Mã', 'Tên loại hợp đồng', 'Có thời hạn', 'Nhắc trước khi hết hạn (ngày)', 'Đang dùng cho', 'Tình trạng'],
      row: (t) => html`<td class="nowrap">${t.code || ''}</td><td class="bold">${t.name}${t.note ? html`<div class="small muted">${t.note}</div>` : ''}</td><td>${yes(t.has_term)}</td><td class="num">${t.has_term ? t.remind_days : ''}</td><td class="num">${t.used} hợp đồng</td><td>${active(t.active)}</td>`,
      fields: () => [
        { name: 'code', label: 'Mã' }, { name: 'name', label: 'Tên loại hợp đồng', required: true },
        { name: 'has_term', label: 'Thời hạn', type: 'checkbox', checkLabel: 'Hợp đồng có thời hạn' }, { name: 'remind_days', label: 'Nhắc trước khi hết hạn (ngày)', type: 'number', min: 0, help: 'Để 0 = theo cấu hình chung' },
        { name: 'active', label: 'Tình trạng', type: 'checkbox', checkLabel: 'Đang dùng' }, { name: 'sort_order', label: 'Thứ tự', type: 'number', min: 0 },
        { name: 'note', label: 'Ghi chú, căn cứ', type: 'textarea', rows: 2 },
      ],
      values: (t) => ({ ...t, has_term: !!t.has_term, active: !!t.active }),
      toBody: (v) => ({ ...v, has_term: v.has_term ? 1 : 0, active: v.active === false ? 0 : 1, remind_days: v.remind_days || 0 }),
    });
  } else if (tab === 'reasons') {
    const [rows, cats] = await Promise.all([api.get('/hrm/leave-reasons', { all: '1' }), api.get('/hrm/leave-reason-categories')]);
    crud({
      base: 'leave-reasons', rows, title: 'Lý do nghỉ việc', addLabel: 'Thêm lý do',
      head: ['Mã', 'Lý do', 'Nhóm', 'Số người', 'Tình trạng'],
      row: (x) => html`<td>${x.code || ''}</td><td class="bold">${x.name}</td><td class="small">${cats[x.category] || x.category}</td><td class="num">${x.used}</td><td>${active(x.active)}</td>`,
      fields: () => [{ name: 'code', label: 'Mã' }, { name: 'name', label: 'Lý do nghỉ việc', required: true, full: true }, { name: 'category', label: 'Nhóm lý do', type: 'select', required: true, options: mapOpts(cats) },
        { name: 'sort_order', label: 'Thứ tự', type: 'number', min: 0 }, { name: 'active', label: 'Tình trạng', type: 'checkbox', checkLabel: 'Đang dùng' }],
      values: (x) => ({ ...x, active: !!x.active }),
      toBody: (v) => ({ ...v, active: v.active === false ? 0 : 1 }),
    });
  } else if (tab === 'policy') {
    const r = await api.get('/hrm/edit-policy');
    const groups = new Map();
    for (const it of r.items) { if (!groups.has(it.group)) groups.set(it.group, []); groups.get(it.group).push(it); }
    box.innerHTML = String(html`<div class="card"><div class="card-head"><h3>Quy định tự cập nhật thông tin của nhân viên</h3><div class="actions"><button class="btn sm primary" data-save>${icon('check', 'sm')} Lưu quy định</button></div></div>
      <div class="card-body"><div class="small muted mb">Sửa thẳng: thay đổi ghi ngay vào hồ sơ (Phòng HCTH nhận thông báo). Phải duyệt: tạo đề xuất cập nhật, Phòng HCTH duyệt. Không được tự sửa: chỉ Phòng HCTH cập nhật. ${r.note}</div>
      ${[...groups.entries()].map(([g, items]) => html`<div class="section-title">${g}</div><div class="table-wrap mb"><table class="table"><tbody>${items.map((it) => html`<tr><td>${it.label}</td><td style="width:260px"><select data-pol="${it.key}">
        ${Object.entries(r.options).filter(([k]) => k !== 'direct' || it.allow_direct).map(([k, l]) => opt(k, l, it.value))}</select></td></tr>`)}</tbody></table></div>`)}</div></div>`);
    on(box, 'click', '[data-save]', async () => {
      const body = {}; $$('[data-pol]', box).forEach((s) => { body[s.dataset.pol] = s.value; });
      try { await api.put('/hrm/edit-policy', body); toast('Đã lưu quy định tự cập nhật', 'success'); } catch (e) { toastError(e); }
    });
  } else {
    const cfg = await api.get('/hrm/settings');
    box.innerHTML = String(html`<div class="card card-body"><div class="small muted mb">Chu kỳ nâng bậc, thời hạn nhắc. Căn cứ: Luật Viên chức, NĐ 204/2004/NĐ-CP và văn bản sửa đổi; QĐ 03/QĐ-BQLDA-HCTH (người lao động NĐ 111). Phòng HCTH rà soát khi quy định thay đổi.</div>
      <button class="btn primary" data-cfg>${icon('settings', 'sm')} Sửa cấu hình</button></div>`);
    on(box, 'click', '[data-cfg]', () => settingsDialog(cfg, reload));
  }
}
async function settingsDialog(cfg, done) {
  const r = await formModal({
    title: 'Cấu hình hồ sơ nhân sự', values: cfg,
    fields: [
      { name: 'raise_cycle_high', label: 'Chu kỳ nâng bậc – chuyên viên / ngạch đại học trở lên (tháng)', type: 'number', min: 1, required: true, full: true },
      { name: 'raise_cycle_low', label: 'Chu kỳ nâng bậc – nhân viên / ngạch dưới đại học (tháng)', type: 'number', min: 1, required: true, full: true },
      { name: 'raise_cycle_hd111', label: 'Chu kỳ nâng bậc – HĐ theo NĐ 111 (tháng)', type: 'number', min: 1, required: true, full: true, help: 'QĐ 03/QĐ-BQLDA-HCTH Điều 4 khoản 1: đủ 36 tháng' },
      { name: 'contract_remind_days', label: 'Nhắc hợp đồng sắp hết hạn trước (ngày, khi loại hợp đồng chưa đặt riêng)', type: 'number', min: 1, required: true, full: true },
      { name: 'raise_remind_days', label: 'Nhắc nâng bậc lương trước (ngày)', type: 'number', min: 1, required: true, full: true },
      { name: 'leave_return_remind_days', label: 'Nhắc trước ngày dự kiến trở lại sau tạm nghỉ (ngày)', type: 'number', min: 1, required: true, full: true },
      { name: 'dependent_nationality', label: 'Quốc tịch mặc định của người phụ thuộc (mẫu 07/ĐK-NPT-TNCN)', full: true },
      { name: 'change_reviewer_id', label: 'Người duyệt đề xuất cập nhật (để trống = mọi cán bộ có quyền quản lý hồ sơ)', type: 'user', full: true },
    ],
    onSubmit: (v) => api.put('/hrm/settings', v),
  });
  if (r) { toast('Đã lưu cấu hình', 'success'); if (done) done(); }
}

// ------------------------------------------------------------------ Báo cáo
async function reportPage(el, ctx) {
  if (!canList()) { ctx.navigate(`/hrm/${store.me.id}`); return; }
  css();
  ctx.setTitle('Báo cáo nhân sự');
  const q = ctx.query;
  const days = q.days || '';
  const [d, cfg] = await Promise.all([api.get('/hrm/reports', { department_id: q.department_id, days }), isManage() ? api.get('/hrm/settings') : null]);
  const bars = (title, ic, list) => html`<div class="card"><div class="card-head">${icon(ic, 'sm')}<h3>${title}</h3></div><div class="card-body">
    ${list.length ? list.map((x) => html`<div class="bar-row"><span class="ellipsis" title="${x.label}">${x.label}</span>${progressBar(d.total ? (x.value / d.total) * 100 : 0)}<span class="num">${x.value} (${d.total ? Math.round((x.value / d.total) * 100) : 0}%)</span></div>`) : html`<span class="muted small">Chưa có dữ liệu</span>`}</div></div>`;
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/hrm">Hồ sơ nhân sự</a>`, title: 'Báo cáo nhân sự', sub: 'Cơ cấu đội ngũ; hợp đồng sắp hết hạn; người sắp đến kỳ nâng bậc lương',
    actions: html`<button class="btn" data-act="export">${icon('download', 'sm')} Danh sách trích ngang (Excel)</button>
      ${isManage() ? html`<button class="btn" data-act="remind">${icon('bell', 'sm')} Gửi nhắc ngay</button><button class="btn" data-act="settings">${icon('settings', 'sm')} Cấu hình</button>` : ''}
      <button class="btn ghost" data-act="print" title="In">${icon('printer', 'sm')}</button>`,
  })}
  ${hrNav('reports')}
  <div class="filters"><select data-f="department_id"><option value="">${canAll() ? 'Toàn cơ quan' : 'Các phòng tôi quản lý'}</option>${store.depts.map((x) => opt(x.id, x.name, q.department_id))}</select>
    <label>Hợp đồng hết hạn trong <select data-f="days">${[30, 60, 90, 180].map((n) => opt(n, `${n} ngày`, d.days))}</select></label></div>
  <div class="grid c4 mb">
    <div class="card stat"><div class="ic">${icon('users')}</div><div><div class="val">${d.total}</div><div class="lbl">Nhân sự đang làm việc</div></div></div>
    <div class="card stat tone-red"><div class="ic">${icon('file-text')}</div><div><div class="val">${d.contracts_expiring.filter((c) => c.days_left >= 0).length}</div><div class="lbl">Hợp đồng hết hạn trong ${d.days} ngày</div></div></div>
    <div class="card stat tone-violet"><div class="ic">${icon('award')}</div><div><div class="val">${d.upcoming_raises.length}</div><div class="lbl">Đến kỳ nâng bậc (${d.raise_days} ngày tới, kể cả đã đến hạn)</div></div></div>
    <div class="card stat tone-green"><div class="ic">${icon('pie-chart')}</div><div><div class="val">${(d.by_gender.find((x) => x.label === 'Nữ') || { value: 0 }).value}</div><div class="lbl">Nữ</div></div></div>
  </div>
  <div class="grid c2 mb">
    <div class="card"><div class="card-head">${icon('file-text', 'sm')}<h3>Hợp đồng sắp hết hạn / mới hết hạn chưa ký tiếp</h3></div>
      ${d.contracts_expiring.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Họ và tên</th><th>Hợp đồng</th><th>Hết hạn</th><th></th></tr></thead><tbody>
        ${d.contracts_expiring.map((c) => html`<tr class="clickable" data-go="/hrm/${c.user_id}?tab=contracts"><td>${userCell(c.user_id, c.department_name)}</td><td class="small">${c.contract_no || ''}<div class="muted">${c.contract_type || ''}</div></td>
          <td class="nowrap">${fmtDate(c.end_date)}</td><td>${c.days_left < 0 ? badge(`Đã hết ${-c.days_left} ngày`, 'gray') : badge(`Còn ${c.days_left} ngày`, c.days_left <= 30 ? 'red' : 'orange')}</td></tr>`)}</tbody></table></div>` : html`<div class="card-body">${empty('Không có hợp đồng sắp hết hạn', 'file-text')}</div>`}</div>
    <div class="card"><div class="card-head">${icon('award', 'sm')}<h3>Sắp đến kỳ nâng bậc lương</h3></div>
      ${d.upcoming_raises.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Họ và tên</th><th>Hiện hưởng</th><th>Nâng bậc dự kiến</th></tr></thead><tbody>
        ${d.upcoming_raises.map((x) => html`<tr class="clickable" data-go="/hrm/${x.user_id}?tab=salary"><td>${userCell(x.user_id, x.department_name)}</td>
          <td class="small">${x.rank_title || ''}${x.salary_step ? `, bậc ${x.salary_step}` : ''}${x.salary_coef ? `, ${coef(x.salary_coef)}` : ''}<div class="muted">từ ${fmtDate(x.step_date)}</div></td>
          <td class="nowrap">${fmtDate(x.next_date)} ${x.overdue ? badge('Đã đến hạn', 'red') : badge(`Còn ${x.days_left} ngày`, 'violet')}<div class="small muted">${x.basis}</div></td></tr>`)}</tbody></table></div>` : html`<div class="card-body">${empty('Không có ai sắp đến kỳ nâng bậc', 'award')}</div>`}</div>
  </div>
  <div class="grid c3">
    ${bars('Theo phòng ban', 'layers', d.by_department)}${bars('Theo chức danh', 'briefcase', d.by_position)}${bars('Theo vị trí việc làm', 'briefcase', d.by_job_position || [])}
    ${bars('Theo giới tính', 'users', d.by_gender)}${bars('Theo nhóm tuổi', 'clock', d.by_age)}${bars('Theo trình độ chuyên môn', 'book', d.by_education)}
    ${bars('Theo loại nhân sự', 'user-check', d.by_staff_type)}${bars('Theo lý luận chính trị', 'flag', d.by_political)}
  </div>`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-go]', (e, t) => ctx.navigate(t.dataset.go));
  on(el, 'click', '[data-act=export]', () => download(`/api/hrm/export${qs({ department_id: q.department_id, format: 'xlsx' })}`));
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-act=remind]', async () => {
    try { const r = await api.post('/hrm/reminders/run'); toast(`Đã gửi nhắc: ${r.contracts} hợp đồng, ${r.raises} nâng lương, ${r.documents} giấy tờ, ${r.leaves} tạm nghỉ (mục đã nhắc trước đó không gửi lại)`, 'success', 6000); } catch (e) { toastError(e); }
  });
  on(el, 'click', '[data-act=settings]', () => settingsDialog(cfg, () => ctx.setQuery({}, { replace: true })));
}

// ------------------------------------------------------------------ Biến động nhân sự
async function movementPage(el, ctx) {
  if (!canList()) { ctx.navigate(`/hrm/${store.me.id}`); return; }
  css();
  ctx.setTitle('Biến động nhân sự');
  const q = ctx.query;
  const d = await api.get('/hrm/reports/movement', { year: q.year, department_id: q.department_id });
  const y0 = Number(todayStr().slice(0, 4));
  const bars = (title, list, total) => html`<div class="card"><div class="card-head"><h3>${title}</h3></div><div class="card-body">
    ${list.length ? list.map((x) => html`<div class="bar-row"><span class="ellipsis" title="${x.label}">${x.label}</span>${progressBar(total ? (x.value / total) * 100 : 0)}<span class="num">${x.value}</span></div>`) : html`<span class="muted small">Chưa có dữ liệu</span>`}</div></div>`;
  const months = d.months.filter((m) => !m.future);
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/hrm">Hồ sơ nhân sự</a>`, title: `Biến động nhân sự năm ${d.year}`, sub: `Tăng theo ngày vào làm, giảm theo ngày nghỉ việc; cơ cấu tính đến ${fmtDate(d.as_of)}`,
    actions: html`<button class="btn" data-act="xlsx">${icon('download', 'sm')} Xuất Excel</button><button class="btn ghost" data-act="print" title="In">${icon('printer', 'sm')}</button>`,
  })}
  ${hrNav('movement')}
  <div class="filters"><select data-f="year">${[y0 - 3, y0 - 2, y0 - 1, y0, y0 + 1].map((y) => opt(y, `Năm ${y}`, d.year))}</select>
    <select data-f="department_id"><option value="">${canAll() ? 'Toàn cơ quan' : 'Các phòng tôi quản lý'}</option>${store.depts.map((x) => opt(x.id, x.name, q.department_id))}</select></div>
  <div class="grid c4 mb">
    <div class="card stat"><div class="val">${d.totals.open}</div><div class="lbl">Đầu năm</div></div>
    <div class="card stat tone-green"><div class="val">${d.totals.joined}</div><div class="lbl">Tăng trong năm</div></div>
    <div class="card stat tone-red"><div class="val">${d.totals.left}</div><div class="lbl">Giảm trong năm (tỷ lệ nghỉ việc ${fmtNum(d.totals.turnover, 2)}%)</div></div>
    <div class="card stat"><div class="val">${d.totals.close}</div><div class="lbl">Hiện có / cuối năm</div></div>
  </div>
  <div class="card mb">${months.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr><th>Tháng</th><th class="num">Đầu kỳ</th><th class="num">Tăng</th><th class="num">Giảm</th><th class="num">Cuối kỳ</th><th class="num">Tỷ lệ nghỉ việc (%)</th><th>Giảm theo lý do</th><th>Người vào làm, nghỉ việc</th></tr></thead><tbody>
    ${months.map((m) => html`<tr><td>${m.label}</td><td class="num">${m.open}</td><td class="num">${m.joined || ''}</td><td class="num">${m.left || ''}</td><td class="num bold">${m.close}</td><td class="num">${m.left ? fmtNum(m.turnover, 2) : ''}</td>
      <td class="small">${Object.entries(m.by_reason).map(([k, v]) => `${k}: ${v}`).join('; ')}</td>
      <td class="small">${m.joined_names.length ? html`<div class="text-success">Vào: ${m.joined_names.join(', ')}</div>` : ''}${m.left_names.length ? html`<div class="text-danger">Nghỉ: ${m.left_names.join(', ')}</div>` : ''}</td></tr>`)}
  </tbody></table></div>` : html`<div class="card-body">${empty('Chưa có số liệu cho năm này', 'activity')}</div>`}</div>
  <div class="grid c2">
    ${bars('Giảm theo lý do nghỉ việc', d.by_reason, d.totals.left)}${bars('Cơ cấu theo thâm niên công tác', d.by_seniority, d.headcount)}
    ${bars('Cơ cấu theo độ tuổi', d.by_age, d.headcount)}${bars('Cơ cấu theo trình độ chuyên môn', d.by_education, d.headcount)}
  </div>`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-act=xlsx]', () => download(`/api/hrm/reports/movement${qs({ year: d.year, department_id: q.department_id, format: 'xlsx' })}`));
  on(el, 'click', '[data-act=print]', () => window.print());
}

export default {
  routes: [
    { path: '/hrm', render: listPage },
    { path: '/hrm/reports', render: reportPage },
    { path: '/hrm/movement', render: movementPage },
    { path: '/hrm/positions', render: positionsPage },
    { path: '/hrm/documents', render: documentsPage },
    { path: '/hrm/changes', render: changesPage },
    { path: '/hrm/changes/:id', render: changeDetailPage },
    { path: '/hrm/decisions', render: decisionsPage },
    { path: '/hrm/leaves', render: leavesPage },
    { path: '/hrm/templates', render: templatesPage },
    { path: '/hrm/settings', render: settingsPage },
    { path: '/hrm/:userId', render: profilePage },
  ],
};
