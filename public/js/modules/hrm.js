// Giao diện module HỒ SƠ NHÂN SỰ: danh sách (HR, Ban Giám đốc, trưởng phòng), hồ sơ nhiều thẻ
// (thông tin chung, hợp đồng, quá trình công tác, diễn biến lương, khen thưởng – kỷ luật, đào tạo – bồi dưỡng,
// nghỉ phép, giấy tờ), báo cáo cơ cấu – hợp đồng sắp hết hạn – nâng lương, xuất “Danh sách trích ngang”.
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import {
  html, raw, $, $$, on, icon, avatar, userCell, badge, fmtDate, fmtNum, pageHead, tabs, empty, modal, formModal, confirmDialog,
  toast, toastError, download, qs, todayStr, daysLeft, progressBar,
} from '../core/ui.js';
import { mountAttachments } from '../core/components.js';

const STAFF_TYPES = { vien_chuc: 'Viên chức', hdld: 'Hợp đồng lao động', hd111: 'Hợp đồng theo NĐ 111/2022/NĐ-CP' };
const GRADE_GROUPS = {
  high: 'Chuyên viên / ngạch trình độ đại học trở lên (3 năm)',
  low: 'Nhân viên / ngạch dưới đại học (2 năm)',
  none: 'Lương thỏa thuận – không nâng bậc định kỳ',
};
const CONTRACT_TYPES = ['Hợp đồng làm việc xác định thời hạn', 'Hợp đồng làm việc không xác định thời hạn', 'Hợp đồng lao động xác định thời hạn',
  'Hợp đồng lao động không xác định thời hạn', 'Hợp đồng theo NĐ 111/2022/NĐ-CP', 'Hợp đồng thử việc', 'Hợp đồng khoán việc', 'Phụ lục hợp đồng', 'Khác'];
const EDU = ['Tiến sĩ', 'Thạc sĩ', 'Đại học', 'Cao đẳng', 'Trung cấp', 'Sơ cấp', 'Trung học phổ thông', 'Trung học cơ sở'];
const LLCT = ['Cao cấp', 'Trung cấp', 'Sơ cấp', 'Chưa qua đào tạo'];
const QLNN = ['Chuyên viên cao cấp', 'Chuyên viên chính', 'Chuyên viên', 'Cán sự', 'Chưa qua bồi dưỡng'];
const opts = (list, cur) => [...new Set([...list, ...(cur && !list.includes(cur) ? [cur] : [])])].map((x) => ({ value: x, label: x }));
const mapOpts = (m) => Object.entries(m).map(([value, label]) => ({ value, label }));
const isManage = () => store.can('hrm.manage');
const canAll = () => store.can('hrm.view_all') || isManage();
const canList = () => canAll() || store.me.managedDeptIds.length > 0;
const dash = (v) => (v === null || v === undefined || v === '' ? html`<span class="muted">—</span>` : v);
const coef = (v) => (v === null || v === undefined ? '' : fmtNum(v, 2));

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
function employmentFields() {
  return [
    { name: 'staff_type', label: 'Loại nhân sự', type: 'select', options: mapOpts(STAFF_TYPES) }, { name: 'job_position', label: 'Vị trí việc làm' },
    { name: 'rank_title', label: 'Chức danh nghề nghiệp / ngạch' }, { name: 'rank_code', label: 'Mã ngạch / mã CDNN' },
    { name: 'salary_step', label: 'Bậc lương', type: 'number', min: 0 }, { name: 'salary_coef', label: 'Hệ số lương', type: 'number', step: 0.01, min: 0 },
    { name: 'step_date', label: 'Ngày hưởng bậc hiện tại', type: 'date' }, { name: 'recruited_at', label: 'Ngày tuyển dụng', type: 'date' },
    { name: 'grade_group', label: 'Nhóm chu kỳ nâng bậc', type: 'select', placeholder: '— Tự xác định theo chức danh —', options: mapOpts(GRADE_GROUPS) },
    { name: 'raise_cycle_months', label: 'Chu kỳ nâng bậc riêng (tháng)', type: 'number', min: 0, help: 'Để trống = theo nhóm / loại nhân sự' },
    { name: 'raise_delay_months', label: 'Kéo dài thời hạn nâng bậc (tháng)', type: 'number', min: 0, help: 'Do kỷ luật / không hoàn thành nhiệm vụ' },
    { name: 'position_allowance', label: 'Phụ cấp chức vụ (hệ số)', type: 'number', step: 0.01, min: 0 },
    { name: 'other_allowance', label: 'Phụ cấp khác', full: true },
    { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
  ];
}

// ------------------------------------------------------------------ Thẻ con (bảng + biểu mẫu)
const SUBS = {
  contracts: {
    label: 'Hợp đồng', icon: 'file-text', add: 'Thêm hợp đồng',
    fields: (row) => [
      { name: 'contract_no', label: 'Số hợp đồng' }, { name: 'contract_type', label: 'Loại hợp đồng', type: 'select', required: true, options: opts(CONTRACT_TYPES, row && row.contract_type) },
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
      { name: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
      { name: 'apply_to_profile', label: 'Cập nhật hồ sơ', type: 'checkbox', checkLabel: 'Đồng bộ ngạch, bậc, hệ số, ngày hưởng bậc trong hồ sơ theo mốc mới nhất', value: true },
    ],
    head: ['Ngày hưởng', 'Ngạch / CDNN', 'Mã ngạch', 'Bậc', 'Hệ số', 'Số quyết định', 'Ghi chú'],
    row: (s) => html`<td class="nowrap">${fmtDate(s.effective_date)}</td><td>${s.rank_title || ''}</td><td>${s.rank_code || ''}</td><td class="num">${s.step ?? ''}</td><td class="num bold">${coef(s.coef)}</td><td class="small">${s.decision_no || ''}</td><td class="small">${s.note || ''}</td>`,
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
  ctx.setTitle('Hồ sơ nhân sự');
  const q = ctx.query;
  const rows = await api.get('/hrm/people', { q: q.q, department_id: q.department_id, staff_type: q.staff_type, status: q.status });
  el.innerHTML = String(html`${pageHead({
    title: 'Hồ sơ nhân sự', sub: canAll() ? 'Toàn cơ quan' : 'Phòng tôi quản lý',
    actions: html`<a class="btn" href="#/hrm/${store.me.id}">${icon('user', 'sm')} Hồ sơ của tôi</a><a class="btn" href="#/hrm/reports">${icon('pie-chart', 'sm')} Báo cáo nhân sự</a>
      <button class="btn" data-act="export">${icon('download', 'sm')} Danh sách trích ngang (CSV)</button>`,
  })}
  <div class="filters">
    <input type="search" placeholder="Tìm tên, vị trí việc làm, ngạch…" value="${q.q || ''}" data-f="q">
    <select data-f="department_id"><option value="">Tất cả phòng ban</option>${store.depts.map((d) => html`<option value="${d.id}" ${String(d.id) === q.department_id ? raw('selected') : ''}>${d.name}</option>`)}</select>
    <select data-f="staff_type"><option value="">Mọi loại nhân sự</option>${Object.entries(STAFF_TYPES).map(([k, l]) => html`<option value="${k}" ${k === q.staff_type ? raw('selected') : ''}>${l}</option>`)}</select>
    <select data-f="status"><option value="">Đang làm việc</option><option value="all" ${q.status === 'all' ? raw('selected') : ''}>Kể cả tài khoản đã khóa</option></select>
    <span class="ml-auto small muted">${rows.length} người</span>
  </div>
  ${rows.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Họ và tên</th><th>Phòng</th><th>Chức vụ / vị trí việc làm</th><th>Loại nhân sự</th><th>Ngạch – bậc – hệ số</th><th>Nâng bậc dự kiến</th><th>Hợp đồng đến</th><th>Ngày sinh</th></tr></thead>
    <tbody>${rows.map((x) => {
      const dl = x.contract_end ? daysLeft(x.contract_end) : null;
      const nr = x.next_raise ? daysLeft(x.next_raise) : null;
      return html`<tr class="clickable" data-uid="${x.id}"><td>${userCell(x.id, x.status !== 'active' ? 'Đã khóa' : '')}</td><td class="small">${x.department_name || ''}</td>
        <td><div>${x.title || x.position_name || ''}</div><div class="small muted">${x.job_position || ''}</div></td>
        <td class="small">${STAFF_TYPES[x.staff_type] || html`<span class="muted">—</span>`}</td>
        <td class="small">${x.rank_title || ''}${x.salary_step ? `, bậc ${x.salary_step}` : ''}${x.salary_coef ? `, ${coef(x.salary_coef)}` : ''}</td>
        <td class="nowrap">${x.next_raise ? html`<span class="${nr <= 60 ? 'text-warning bold' : ''}">${fmtDate(x.next_raise)}</span>` : html`<span class="muted">—</span>`}</td>
        <td class="nowrap">${x.contract_end ? html`<span class="${dl <= 30 ? 'text-danger bold' : ''}">${fmtDate(x.contract_end)}</span>` : html`<span class="muted">—</span>`}</td>
        <td class="small nowrap">${fmtDate(x.birth_date)}${x.gender ? `, ${x.gender}` : ''}</td></tr>`;
    })}</tbody></table></div>` : html`<div class="card">${empty('Không có hồ sơ phù hợp', 'users')}</div>`}`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => {
    const patch = {}; $$('[data-f]', el).forEach((x) => { patch[x.dataset.f] = x.value; }); ctx.setQuery(patch, { replace: true });
  }));
  on(el, 'click', '[data-uid]', (e, t) => ctx.navigate(`/hrm/${t.dataset.uid}`));
  on(el, 'click', '[data-act=export]', () => download(`/api/hrm/export${qs({ department_id: q.department_id, staff_type: q.staff_type })}`));
}

// ------------------------------------------------------------------ Hồ sơ chi tiết
async function profilePage(el, ctx) {
  const uid = Number(ctx.params.userId);
  const d = await api.get(`/hrm/people/${uid}`);
  const u = d.user; const p = d.profile; const perm = d.perm;
  ctx.setTitle(`Hồ sơ – ${u.full_name}`);
  const tab = ctx.query.tab || 'general';
  const reload = () => ctx.setQuery({}, { replace: true });
  const tabItems = [
    { key: 'general', label: 'Thông tin chung', icon: 'user' },
    { key: 'contracts', label: 'Hợp đồng', count: d.contracts.length },
    { key: 'work', label: 'Quá trình công tác', count: d.work.length },
    { key: 'salary', label: 'Diễn biến lương', count: d.salary.length },
    { key: 'rewards', label: 'Khen thưởng – Kỷ luật', count: d.rewards.length },
    { key: 'trainings', label: 'Đào tạo – Bồi dưỡng', count: d.trainings.length },
    store.hasModule('timeoff') ? { key: 'leave', label: 'Nghỉ phép' } : null,
    perm.files ? { key: 'files', label: 'Giấy tờ', icon: 'lock' } : null,
  ].filter(Boolean).map((t) => ({ ...t, href: `#/hrm/${uid}${qs({ tab: t.key === 'general' ? '' : t.key })}` }));
  const nr = d.next_raise;
  const cc = d.current_contract;
  el.innerHTML = String(html`${pageHead({
    crumbs: canList() ? html`<a href="#/hrm">Hồ sơ nhân sự</a>` : html`Hồ sơ nhân sự`,
    title: html`${u.full_name}`, sub: html`${u.title || u.position_name || ''}${u.department_name ? `, ${u.department_name}` : ''}${u.status !== 'active' ? ', Tài khoản đã khóa' : ''}`,
    actions: html`${perm.manage ? html`<button class="btn primary" data-act="edit-all">${icon('edit', 'sm')} Sửa hồ sơ</button>` : ''}
      ${perm.edit_self && !perm.manage ? html`<button class="btn primary" data-act="edit-self">${icon('edit', 'sm')} Cập nhật thông tin cá nhân</button>` : ''}
      <button class="btn ghost" data-act="print" title="In">${icon('printer', 'sm')}</button>`,
  })}
  <div class="card card-body mb"><div class="row wrap" style="gap:16px">${avatar(u, 'xl')}
    <div class="grow" style="min-width:220px"><div class="detail-grid">
      <div class="k">Ngày sinh / giới tính</div><div>${dash(fmtDate(u.birth_date))} ${u.gender ? `· ${u.gender}` : ''}</div>
      <div class="k">Loại nhân sự</div><div>${dash(STAFF_TYPES[p.staff_type])}</div>
      <div class="k">Ngày vào làm</div><div>${dash(fmtDate(u.joined_at))}</div></div></div>
    <div class="grow" style="min-width:220px"><div class="detail-grid">
      <div class="k">Ngạch – bậc – hệ số</div><div>${p.rank_title || '—'}${p.salary_step ? `, bậc ${p.salary_step}` : ''}${p.salary_coef ? `, hệ số ${coef(p.salary_coef)}` : ''}</div>
      <div class="k">Nâng bậc dự kiến</div><div>${nr.date ? html`<b class="${daysLeft(nr.date) <= 60 ? 'text-warning' : ''}">${fmtDate(nr.date)}</b>` : html`<span class="muted">—</span>`}</div>
      <div class="k">Hợp đồng hiện hành</div><div>${cc ? html`${cc.contract_type || ''}${cc.end_date ? html`, đến <b class="${daysLeft(cc.end_date) <= 30 ? 'text-danger' : ''}">${fmtDate(cc.end_date)}</b>` : ', không xác định thời hạn'}` : html`<span class="muted">—</span>`}</div></div></div>
  </div></div>
  ${tabs(tabItems, tab)}
  <div data-tab></div>`);
  const box = $('[data-tab]', el);

  if (tab === 'general') {
    const grid = (rows) => html`<div class="detail-grid">${rows.map(([k, v]) => html`<div class="k">${k}</div><div>${dash(v)}</div>`)}</div>`;
    box.innerHTML = String(html`<div class="grid c2">
      <div class="stack">
        <div class="card"><div class="card-head">${icon('user', 'sm')}<h3>Thông tin chung</h3></div><div class="card-body">${grid([
          ['Họ và tên', u.full_name], ['Tên đăng nhập', `@${u.username}`], ['Mã nhân viên', u.employee_code], ['Phòng', u.department_name],
          ['Chức vụ', u.title], ['Chức danh', u.position_name], ['Điện thoại', u.phone], ['Email', u.email],
        ])}</div></div>
        <div class="card"><div class="card-head">${icon('home', 'sm')}<h3>Cá nhân – liên hệ</h3>${perm.edit_self || perm.manage ? html`<div class="actions"><button class="btn xs" data-act="edit-self">${icon('edit', 'sm')} Sửa</button></div>` : ''}</div><div class="card-body">${grid([
          ['Nơi sinh', p.birth_place], ['Quê quán', p.hometown], ['Dân tộc', p.ethnicity], ['Tôn giáo', p.religion],
          ['Nơi thường trú', p.permanent_address], ['Chỗ ở hiện nay', p.current_address], ['Đoàn thể', p.unions],
          ['Liên hệ khẩn cấp', p.emergency_name ? `${p.emergency_name}${p.emergency_relation ? ` (${p.emergency_relation})` : ''}${p.emergency_phone ? ` – ${p.emergency_phone}` : ''}` : ''],
        ])}</div></div>
        ${perm.sensitive ? html`<div class="card"><div class="card-head">${icon('lock', 'sm')}<h3>Giấy tờ tùy thân, BHXH, thuế, ngân hàng</h3><div class="actions">${badge('Nhạy cảm', 'red')}</div></div><div class="card-body">
          <div class="small muted mb">Chỉ chính chủ, cán bộ tổ chức – nhân sự và quản trị hệ thống xem được.</div>${grid([
          ['Số CCCD', p.id_number], ['Ngày cấp', fmtDate(p.id_issue_date)], ['Nơi cấp', p.id_issue_place], ['Mã số BHXH', p.social_insurance_no],
          ['Mã số thuế cá nhân', p.tax_code], ['Tài khoản ngân hàng', p.bank_account ? `${p.bank_account}${p.bank_name ? ` – ${p.bank_name}` : ''}` : ''],
        ])}</div></div>` : ''}
      </div>
      <div class="stack">
        <div class="card"><div class="card-head">${icon('book', 'sm')}<h3>Trình độ</h3></div><div class="card-body">${grid([
          ['Trình độ chuyên môn', p.education_level], ['Chuyên ngành', p.major], ['Lý luận chính trị', p.political_theory], ['Quản lý nhà nước', p.state_mgmt],
          ['Tin học', p.it_level], ['Ngoại ngữ', p.foreign_language], ['Ngày vào Đảng', fmtDate(p.party_date)],
        ])}</div></div>
        <div class="card"><div class="card-head">${icon('briefcase', 'sm')}<h3>Công việc – tiền lương</h3></div><div class="card-body">${grid([
          ['Loại nhân sự', STAFF_TYPES[p.staff_type]], ['Vị trí việc làm', p.job_position], ['Ngày tuyển dụng', fmtDate(p.recruited_at)],
          ['Chức danh nghề nghiệp / ngạch', p.rank_title], ['Mã ngạch', p.rank_code], ['Bậc', p.salary_step], ['Hệ số lương', coef(p.salary_coef)],
          ['Ngày hưởng bậc hiện tại', fmtDate(p.step_date)], ['Phụ cấp chức vụ', coef(p.position_allowance)], ['Phụ cấp khác', p.other_allowance],
          ['Nhóm chu kỳ nâng bậc', `${GRADE_GROUPS[p.grade_group || d.default_group]}${p.grade_group ? '' : ' (tự xác định)'}`],
          ['Nâng bậc dự kiến', nr.date ? `${fmtDate(nr.date)} — ${nr.basis}` : nr.basis],
          ['Ghi chú', p.note],
        ])}</div></div>
      </div></div>`);
  } else if (SUBS[tab]) {
    const def = SUBS[tab];
    const rows = d[tab];
    box.innerHTML = String(html`${tab === 'salary' ? html`<div class="card card-body mb small">Hiện hưởng: <b>${p.rank_title || '—'}</b>${p.salary_step ? ` bậc ${p.salary_step}` : ''}${p.salary_coef ? `, hệ số ${coef(p.salary_coef)}` : ''}${p.step_date ? ` từ ${fmtDate(p.step_date)}` : ''}.
        Nâng bậc dự kiến: <b>${nr.date ? fmtDate(nr.date) : '—'}</b> <span class="muted">(${nr.basis})</span>.
        <div class="muted" style="margin-top:4px">Nâng bậc định kỳ: chuyên viên / ngạch trình độ đại học trở lên 3 năm, nhân viên / ngạch thấp hơn 2 năm; người lao động HĐ theo NĐ 111 đủ 36 tháng (QĐ 03/QĐ-BQLDA-HCTH Điều 4). Chu kỳ cấu hình tại Báo cáo nhân sự → Cấu hình.</div></div>` : ''}
      <div class="card"><div class="card-head">${icon(def.icon, 'sm')}<h3>${def.label} (${rows.length})</h3>${perm.manage ? html`<div class="actions"><button class="btn sm primary" data-add>${icon('plus', 'sm')} ${def.add}</button></div>` : ''}</div>
      ${rows.length ? html`<div class="table-wrap" style="border:0"><table class="table"><thead><tr>${def.head.map((h) => html`<th>${h}</th>`)}${perm.manage ? html`<th></th>` : ''}</tr></thead>
        <tbody>${rows.map((x) => html`<tr>${def.row(x)}${perm.manage ? html`<td class="nowrap"><button class="btn xs" data-edit="${x.id}">${icon('edit', 'sm')}</button> <button class="btn xs ghost" data-del="${x.id}">${icon('trash', 'sm')}</button></td>` : ''}</tr>`)}</tbody></table></div>`
        : html`<div class="card-body">${empty('Chưa có dữ liệu', def.icon)}</div>`}</div>`);
    const form = async (row) => {
      const r = await formModal({
        title: `${row ? 'Sửa' : 'Thêm'} ${def.label.toLowerCase()} – ${u.full_name}`, size: 'lg', fields: def.fields(row), values: row || (tab === 'rewards' ? { kind: 'reward' } : {}),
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
    const lv = d.leave;
    const scope = uid === store.me.id ? 'mine' : (store.can('timeoff.view_all') || store.can('timeoff.manage') ? 'all' : 'dept');
    box.innerHTML = String(lv ? html`<div class="grid c2"><div class="card card-body"><div class="bold mb">${icon('umbrella', 'sm')} Quỹ phép năm ${lv.year}</div>
      <div class="detail-grid"><div class="k">Phép năm được hưởng</div><div>${fmtNum(lv.annual, 2)} ngày (cơ bản ${fmtNum(lv.base, 2)} + thâm niên ${fmtNum(lv.seniority, 2)})</div>
        <div class="k">Năm trước chuyển sang</div><div>${fmtNum(lv.carried_over, 2)}</div><div class="k">Điều chỉnh</div><div>${fmtNum(lv.adjustment, 2)}</div>
        <div class="k">Tổng</div><div class="bold">${fmtNum(lv.total, 2)}</div><div class="k">Đã nghỉ</div><div>${fmtNum(lv.used, 2)}</div>
        <div class="k">Chờ duyệt</div><div>${fmtNum(lv.pending, 2)}</div><div class="k">Còn lại</div><div class="bold text-success">${fmtNum(lv.remaining, 2)}</div></div>
      <div class="row mt"><a class="btn sm" href="#/timeoff/balances${qs({ user_id: uid === store.me.id ? '' : uid })}">${icon('umbrella', 'sm')} Chi tiết quỹ phép</a>
        <a class="btn sm" href="#/timeoff${qs({ scope, user_id: uid === store.me.id ? '' : uid, status: 'all' })}">${icon('list', 'sm')} Danh sách đơn nghỉ / công tác</a></div></div></div>`
      : html`<div class="card card-body muted">Không có dữ liệu nghỉ phép (module Nghỉ phép – Công tác chưa bật hoặc bạn không có quyền xem).</div>`);
  } else if (tab === 'files') {
    box.innerHTML = String(html`<div class="card card-body"><div class="small muted mb">${icon('lock', 'sm')} Bản chụp CCCD, văn bằng, chứng chỉ, quyết định… Chỉ chính chủ, cán bộ tổ chức – nhân sự và quản trị hệ thống xem được.</div><div data-pf></div></div>`);
    mountAttachments($('[data-pf]', box), { entity: 'hrm_profile', entityId: uid, canUpload: perm.files, title: 'Giấy tờ hồ sơ' });
  }

  // Sửa thông tin cá nhân (chính chủ) / toàn bộ hồ sơ (HR)
  on(el, 'click', '[data-act=edit-self]', async () => {
    if (perm.manage) return editAll();
    const r = await formModal({
      title: 'Cập nhật thông tin cá nhân', size: 'lg', fields: personalFields(), values: p,
      intro: html`<div class="small muted">Trình độ, ngạch – bậc – lương, giấy tờ tùy thân, BHXH, thuế, tài khoản ngân hàng do Phòng HCTH cập nhật. Điện thoại, email sửa tại “Thông tin cá nhân”.</div>`,
      onSubmit: (v) => api.put(`/hrm/people/${uid}`, v),
    });
    if (r) { toast('Đã cập nhật', 'success'); reload(); }
  });
  const editAll = async () => {
    const fields = [
      { type: 'section', label: 'Thông tin chung' },
      { name: 'gender', label: 'Giới tính', type: 'select', options: [{ value: 'Nam', label: 'Nam' }, { value: 'Nữ', label: 'Nữ' }] },
      { name: 'birth_date', label: 'Ngày sinh', type: 'date' }, { name: 'joined_at', label: 'Ngày vào làm (tính thâm niên phép năm)', type: 'date' },
      { type: 'section', label: 'Cá nhân – liên hệ' }, ...personalFields(),
      { type: 'section', label: 'Giấy tờ tùy thân, BHXH, thuế, ngân hàng (nhạy cảm)' }, ...sensitiveFields(),
      { type: 'section', label: 'Trình độ' }, ...qualificationFields(p),
      { type: 'section', label: 'Công việc – tiền lương' }, ...employmentFields(),
    ].map((f, i) => (f.type === 'section' ? { ...f, name: `_s${i}` } : f));
    const r = await formModal({
      title: `Sửa hồ sơ nhân sự – ${u.full_name}`, size: 'xl', fields, values: { ...p, gender: u.gender, birth_date: u.birth_date, joined_at: u.joined_at },
      onSubmit: (v) => api.put(`/hrm/people/${uid}`, v),
    });
    if (r) { toast(r.changed && r.changed.length ? `Đã cập nhật: ${r.changed.join(', ')}` : 'Không có thay đổi', 'success'); reload(); }
  };
  on(el, 'click', '[data-act=edit-all]', editAll);
  on(el, 'click', '[data-act=print]', () => window.print());
}

// ------------------------------------------------------------------ Báo cáo
async function reportPage(el, ctx) {
  if (!canList()) { ctx.navigate(`/hrm/${store.me.id}`); return; }
  ctx.setTitle('Báo cáo nhân sự');
  const q = ctx.query;
  const days = q.days || '';
  const [d, cfg] = await Promise.all([api.get('/hrm/reports', { department_id: q.department_id, days }), isManage() ? api.get('/hrm/settings') : null]);
  const bars = (title, ic, list) => html`<div class="card"><div class="card-head">${icon(ic, 'sm')}<h3>${title}</h3></div><div class="card-body">
    ${list.length ? list.map((x) => html`<div class="bar-row"><span class="ellipsis" title="${x.label}">${x.label}</span>${progressBar(d.total ? (x.value / d.total) * 100 : 0)}<span class="num">${x.value} (${d.total ? Math.round((x.value / d.total) * 100) : 0}%)</span></div>`) : html`<span class="muted small">Chưa có dữ liệu</span>`}</div></div>`;
  el.innerHTML = String(html`${pageHead({
    crumbs: html`<a href="#/hrm">Hồ sơ nhân sự</a>`, title: 'Báo cáo nhân sự', sub: 'Cơ cấu đội ngũ; hợp đồng sắp hết hạn; người sắp đến kỳ nâng bậc lương',
    actions: html`<button class="btn" data-act="export">${icon('download', 'sm')} Danh sách trích ngang (CSV)</button>
      ${isManage() ? html`<button class="btn" data-act="remind">${icon('bell', 'sm')} Gửi nhắc ngay</button><button class="btn" data-act="settings">${icon('settings', 'sm')} Cấu hình</button>` : ''}
      <button class="btn ghost" data-act="print">${icon('printer', 'sm')}</button>`,
  })}
  <div class="filters"><select data-f="department_id"><option value="">${canAll() ? 'Toàn cơ quan' : 'Các phòng tôi quản lý'}</option>${store.depts.map((x) => html`<option value="${x.id}" ${String(x.id) === q.department_id ? raw('selected') : ''}>${x.name}</option>`)}</select>
    <label>Hợp đồng hết hạn trong <select data-f="days">${[30, 60, 90, 180].map((n) => html`<option value="${n}" ${String(n) === String(d.days) ? raw('selected') : ''}>${n} ngày</option>`)}</select></label></div>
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
    ${bars('Theo phòng ban', 'layers', d.by_department)}${bars('Theo chức danh', 'briefcase', d.by_position)}${bars('Theo giới tính', 'users', d.by_gender)}
    ${bars('Theo nhóm tuổi', 'clock', d.by_age)}${bars('Theo trình độ chuyên môn', 'book', d.by_education)}${bars('Theo loại nhân sự', 'user-check', d.by_staff_type)}
    ${bars('Theo lý luận chính trị', 'flag', d.by_political)}
  </div>`);
  $$('[data-f]', el).forEach((i) => i.addEventListener('change', () => ctx.setQuery({ [i.dataset.f]: i.value }, { replace: true })));
  on(el, 'click', '[data-go]', (e, t) => ctx.navigate(t.dataset.go));
  on(el, 'click', '[data-act=export]', () => download(`/api/hrm/export${qs({ department_id: q.department_id })}`));
  on(el, 'click', '[data-act=print]', () => window.print());
  on(el, 'click', '[data-act=remind]', async () => {
    try { const r = await api.post('/hrm/reminders/run'); toast(`Đã gửi nhắc: ${r.contracts} hợp đồng, ${r.raises} nâng lương (mục đã nhắc trước đó không gửi lại)`, 'success', 6000); } catch (e) { toastError(e); }
  });
  on(el, 'click', '[data-act=settings]', async () => {
    const r = await formModal({
      title: 'Cấu hình hồ sơ nhân sự', size: 'sm', values: cfg,
      fields: [
        { name: 'raise_cycle_high', label: 'Chu kỳ nâng bậc – chuyên viên / ngạch đại học trở lên (tháng)', type: 'number', min: 1, required: true, full: true },
        { name: 'raise_cycle_low', label: 'Chu kỳ nâng bậc – nhân viên / ngạch dưới đại học (tháng)', type: 'number', min: 1, required: true, full: true },
        { name: 'raise_cycle_hd111', label: 'Chu kỳ nâng bậc – HĐ theo NĐ 111 (tháng)', type: 'number', min: 1, required: true, full: true, help: 'QĐ 03/QĐ-BQLDA-HCTH Điều 4 khoản 1: đủ 36 tháng' },
        { name: 'contract_remind_days', label: 'Nhắc hợp đồng sắp hết hạn trước (ngày)', type: 'number', min: 1, required: true, full: true },
        { name: 'raise_remind_days', label: 'Nhắc nâng bậc lương trước (ngày)', type: 'number', min: 1, required: true, full: true },
      ],
      onSubmit: (v) => api.put('/hrm/settings', v),
    });
    if (r) { toast('Đã lưu cấu hình', 'success'); ctx.setQuery({}, { replace: true }); }
  });
}

export default {
  routes: [
    { path: '/hrm', render: listPage },
    { path: '/hrm/reports', render: reportPage },
    { path: '/hrm/:userId', render: profilePage },
  ],
};
