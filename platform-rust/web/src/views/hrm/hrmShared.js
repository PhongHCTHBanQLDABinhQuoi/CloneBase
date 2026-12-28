import { computed, ref, shallowRef } from 'vue';
import { useToastStore } from '@/stores/toast';
import { fmtDate, todayIso } from '@/utils/format';

export const NO_ACCESS = 'Không có quyền xem';

export const toOptions = (obj) => Object.entries(obj || {}).map(([value, label]) => ({ value, label }));

export const STAFF_TYPES = { vien_chuc: 'Viên chức', hdld: 'Hợp đồng lao động', hd111: 'Hợp đồng theo NĐ 111/2022/NĐ-CP' };
export const WORK_STATUS = { working: 'Đang làm việc', leave: 'Đang tạm nghỉ', resigned: 'Đã thôi việc', retired: 'Đã nghỉ hưu' };
export const WORK_TONE = { working: 'done', leave: 'review', resigned: 'cancelled', retired: 'todo' };
export const GRADE_GROUPS = {
  high: 'Chuyên viên / ngạch đại học trở lên (3 năm)',
  low: 'Nhân viên / ngạch dưới đại học (2 năm)',
  none: 'Lương thỏa thuận – không nâng bậc định kỳ'
};
export const DOC_STATUS = {
  valid: { label: 'Còn hạn', tone: 'done' },
  expiring: { label: 'Sắp hết hạn', tone: 'review' },
  expired: { label: 'Đã hết hạn', tone: 'danger' },
  noexpiry: { label: 'Không thời hạn', tone: 'todo' }
};
export const STATE_TONE = {
  draft: 'todo', submitted: 'info', pending: 'review', approved: 'done', rejected: 'danger', cancelled: 'cancelled', applied: 'done',
  scheduled: 'info', on_leave: 'review', returned: 'done'
};

/** Ngưỡng cảnh báo hạn của bản cũ: hợp đồng ≤ 30 ngày, nâng bậc ≤ 60 ngày. */
export const CONTRACT_WARN_DAYS = 30;
export const RAISE_WARN_DAYS = 60;

/** Số ngày từ hôm nay tới `date` (âm = đã qua); null khi không có ngày. */
export function daysLeft(date) {
  if (!date) return null;
  const d = Date.parse(String(date).slice(0, 10));
  return Number.isNaN(d) ? null : Math.round((d - Date.parse(todayIso())) / 86400000);
}
export const contractClass = (end) => { const n = daysLeft(end); return n !== null && n <= CONTRACT_WARN_DAYS ? 'hrm-danger' : ''; };
export const raiseClass = (date) => { const n = daysLeft(date); return n !== null && n <= RAISE_WARN_DAYS ? 'hrm-warn' : ''; };

/** Huy hiệu thời hạn hợp đồng. Không có ngày kết thúc = không xác định thời hạn (không phải thiếu dữ liệu). */
export function termChip(end) {
  const n = daysLeft(end);
  if (n === null) return { label: 'Không xác định thời hạn', tone: 'done' };
  if (n < 0) return { label: `Đã hết hạn ${-n} ngày`, tone: 'todo' };
  return { label: `Còn ${n} ngày`, tone: n <= CONTRACT_WARN_DAYS ? 'danger' : 'done' };
}
/** Dòng "còn N ngày / quá N ngày". */
export function dayText(n) {
  if (n === null || n === undefined) return '';
  return n < 0 ? `quá ${-n} ngày` : `còn ${n} ngày`;
}

/** Che một phần số định danh / mã số thuế của người thân trên bảng. */
export const maskNo = (v) => (v ? `•••• ${String(v).slice(-4)}` : '—');

/** Nhãn thời điểm in + người in cho chân bản in. */
export const printStamp = (name) => `Người in: ${name || '—'} · ${new Date().toLocaleString('vi-VN')}`;

const f = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });

/** Trường hồ sơ — khớp FIELDS / USER_FIELDS trong crates/platform-web/src/hrm.rs. */
export const PROFILE_GROUPS = [
  { key: 'user', label: 'Thông tin chung', fields: [
    f('gender', 'Giới tính', 'select', { options: [{ value: 'Nam', label: 'Nam' }, { value: 'Nữ', label: 'Nữ' }], source: 'user' }),
    f('birth_date', 'Ngày sinh', 'date', { source: 'user' }),
    f('joined_at', 'Ngày vào làm', 'date', { source: 'user' })
  ] },
  { key: 'personal', label: 'Cá nhân, liên hệ', fields: [
    f('birth_place', 'Nơi sinh'), f('ethnicity', 'Dân tộc'), f('religion', 'Tôn giáo'), f('hometown', 'Quê quán'),
    f('permanent_address', 'Nơi thường trú'), f('current_address', 'Chỗ ở hiện nay'),
    f('emergency_name', 'Người liên hệ khẩn cấp'), f('emergency_relation', 'Quan hệ (khẩn cấp)'),
    f('emergency_phone', 'Điện thoại khẩn cấp'), f('unions', 'Đoàn thể')
  ] },
  { key: 'sensitive', label: 'Giấy tờ tùy thân, BHXH, thuế, ngân hàng', sensitive: true, fields: [
    f('id_number', 'Số CCCD'), f('id_issue_date', 'Ngày cấp CCCD', 'date'), f('id_issue_place', 'Nơi cấp CCCD'),
    f('social_insurance_no', 'Mã số BHXH'), f('tax_code', 'Mã số thuế cá nhân'),
    f('bank_account', 'Số tài khoản ngân hàng'), f('bank_name', 'Ngân hàng, chi nhánh')
  ] },
  { key: 'qualification', label: 'Trình độ', fields: [
    f('education_level', 'Trình độ chuyên môn'), f('major', 'Chuyên ngành'), f('political_theory', 'Lý luận chính trị'),
    f('state_mgmt', 'Quản lý nhà nước'), f('it_level', 'Tin học'), f('foreign_language', 'Ngoại ngữ'), f('party_date', 'Ngày vào Đảng', 'date')
  ] },
  { key: 'employment', label: 'Công việc, tiền lương', fields: [
    f('staff_type', 'Loại nhân sự', 'select', { options: toOptions(STAFF_TYPES) }),
    f('job_position_id', 'Vị trí việc làm (danh mục)', 'select', { lookup: 'positions' }),
    f('job_position', 'Vị trí việc làm (ghi chữ)'),
    f('rank_title', 'Chức danh nghề nghiệp / ngạch'), f('rank_code', 'Mã ngạch'),
    f('salary_step', 'Bậc lương', 'number'), f('salary_coef', 'Hệ số lương', 'number'), f('step_date', 'Ngày hưởng bậc', 'date'),
    f('grade_group', 'Nhóm chu kỳ nâng bậc', 'select', { options: toOptions(GRADE_GROUPS) }),
    f('raise_cycle_months', 'Chu kỳ riêng (tháng)', 'number'), f('raise_delay_months', 'Kéo dài nâng bậc (tháng)', 'number'),
    f('position_allowance', 'Phụ cấp chức vụ (hệ số)', 'number'), f('seniority_pct', 'Thâm niên vượt khung (%)', 'number'),
    f('other_allowance', 'Phụ cấp khác'), f('recruited_at', 'Ngày tuyển dụng', 'date'),
    f('work_status', 'Tình trạng làm việc', 'select', { options: toOptions(WORK_STATUS) }),
    f('left_at', 'Ngày nghỉ việc', 'date'),
    f('leave_reason_id', 'Lý do nghỉ việc', 'select', { lookup: 'leaveReasons' }),
    f('left_note', 'Ghi chú nghỉ việc', 'textarea'), f('note', 'Ghi chú', 'textarea')
  ] }
];

/** Các dòng [nhãn, giá trị] của một khối hồ sơ — dùng chung cho ngăn hồ sơ và bản in. */
export function profileRows(detail, group) {
  const u = detail.user || {};
  const p = detail.profile || {};
  const rows = [];
  if (group.key === 'user') {
    rows.push(['Họ và tên', show(u.full_name)], ['Tên đăng nhập', u.username ? `@${u.username}` : '—'], ['Mã nhân viên', show(u.employee_code)],
      ['Phòng', show(u.department_name)], ['Chức vụ', show(u.position_name)], ['Chức danh', show(u.title)], ['Điện thoại', show(u.phone)], ['Email', show(u.email)]);
  }
  for (const fd of group.fields) {
    let value;
    if (fd.key === 'job_position_id') {
      const j = detail.job_position;
      value = j ? [`${j.code} – ${j.name}`, [j.rank_title, j.rank_grade].filter(Boolean).join(' ')].filter(Boolean).join(' · ') : show(p.job_position_id);
    } else if (fd.key === 'leave_reason_id') value = show(detail.leave_reason);
    else if (fd.key === 'grade_group') {
      const g = GRADE_GROUPS[p.grade_group || detail.default_group];
      value = g ? `${g}${p.grade_group ? '' : ' (tự xác định)'}` : show(p.grade_group);
    } else value = show(fd.source === 'user' ? u[fd.key] : p[fd.key], fd.type, fd.options);
    rows.push([fd.label, value]);
  }
  if (group.key === 'employment' && detail.next_raise) {
    const nr = detail.next_raise;
    rows.push(['Nâng bậc dự kiến', nr.date ? `${fmtDate(nr.date)}, ${nr.basis}` : nr.basis || '—']);
  }
  return rows;
}

/** Trường tùy chỉnh gom theo nhóm (máy chủ đã lọc trường nhạy cảm theo quyền). */
export function customGroups(custom) {
  const groups = new Map();
  for (const c of custom || []) {
    const g = c.group_name || 'Thông tin bổ sung';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(c);
  }
  return [...groups.entries()];
}

/** Biểu mẫu kỳ tạm nghỉ; hình thức lấy từ `/decisions/meta` → leave_kinds. */
export const leaveFieldDefs = (kinds) => [
  { key: 'kind', label: 'Hình thức', type: 'select', required: true, options: toOptions(kinds) },
  { key: 'start_date', label: 'Ngày bắt đầu', type: 'date', required: true },
  { key: 'expected_end', label: 'Ngày dự kiến trở lại', type: 'date', required: true },
  { key: 'note', label: 'Ghi chú', type: 'textarea' }
];

/** Năm thẻ con của hồ sơ — khớp `subs()` trong hrm.rs. */
/** Tra nhanh định nghĩa trường hồ sơ theo mã, dùng cho phần "Nội dung thay đổi" của quyết định. */
export const PROFILE_FIELD_MAP = Object.fromEntries(PROFILE_GROUPS.flatMap((g) => g.fields).map((f) => [f.key, f]));

/**
 * Một trường của phần "Nội dung thay đổi" trong quyết định nhân sự.
 * `ctx` gồm: `leaveKinds` (danh mục hình thức tạm nghỉ), `lookups` (tùy chọn tra từ máy chủ:
 * `job_position_id`, `leave_reason_id`), `positions` (danh sách chức danh của danh bạ).
 */
export function decisionChangeField(key, ctx = {}) {
  const extra = {
    department_id: { label: 'Phòng', type: 'dept' },
    title: { label: 'Chức vụ', type: 'text' },
    position_id: { label: 'Chức danh', type: 'select', options: (ctx.positions || []).map((p) => ({ value: p.id, label: p.name })) },
    reward_form: { label: 'Hình thức', type: 'text' },
    reward_level: { label: 'Cấp quyết định', type: 'text' },
    reward_reason: { label: 'Thành tích / lý do', type: 'textarea' },
    leave_kind: { label: 'Hình thức tạm nghỉ', type: 'select', options: toOptions(ctx.leaveKinds) }
  }[key];
  const base = extra || PROFILE_FIELD_MAP[key] || { label: key, type: 'text' };
  const options = (ctx.lookups || {})[key] || base.options;
  return { key: `ch_${key}`, label: base.label, type: base.type, options, group: 'Nội dung thay đổi' };
}

/**
 * Bộ trường của biểu mẫu quyết định. `withUser` = false khi đã biết trước nhân sự (mở từ hồ sơ),
 * `editing` = true thì bỏ ô chọn nhân sự, ô "áp dụng ngay" và ô tệp (sửa tệp ở khối đính kèm).
 */
export function decisionFieldDefs({ kinds, kind, editing = false, kindOpts = [], withUser = true, ...ctx }) {
  const meta = (kinds || {})[kind];
  return [
    ...(editing || !withUser ? [] : [{ key: 'user_id', label: 'Nhân sự', type: 'user', required: true }]),
    { key: 'kind', label: 'Loại quyết định', type: 'select', required: true, options: kindOpts },
    { key: 'decision_no', label: 'Số quyết định', type: 'text' },
    { key: 'signed_date', label: 'Ngày ký', type: 'date' },
    { key: 'effective_date', label: 'Ngày hiệu lực', type: 'date', required: true },
    { key: 'end_date', label: 'Đến ngày', type: 'date', required: !!(meta && meta.needs_end) },
    { key: 'signer', label: 'Người ký', type: 'text' },
    { key: 'content', label: 'Nội dung', type: 'textarea' },
    ...((meta && meta.fields) || []).map((k) => decisionChangeField(k, ctx)),
    ...(editing ? [] : [
      { key: 'apply_now', label: 'Áp dụng ngay nếu đã đến ngày hiệu lực', type: 'bool', default: 1 },
      { key: 'file_ids', label: 'Bản quyết định', type: 'files' }
    ])
  ];
}

/** Tách biểu mẫu thành thân yêu cầu: các khóa `ch_*` gom vào `changes`, chỉ giữ trường loại đó cho phép. */
export function decisionBody(model, allowedFields = [], editing = false) {
  const body = {};
  const changes = {};
  for (const [k, v] of Object.entries(model)) {
    if (k.startsWith('ch_')) {
      if (allowedFields.includes(k.slice(3)) && v !== null && v !== '') changes[k.slice(3)] = v;
    } else body[k] = v;
  }
  body.changes = changes;
  if ('apply_now' in body) body.apply_now = !!body.apply_now;
  if (!editing) {
    for (const k of Object.keys(body)) if (body[k] === null || body[k] === '') delete body[k];
  }
  return body;
}

/** Giá trị ban đầu của biểu mẫu khi sửa một quyết định đã có. */
export function decisionInitial(row) {
  if (!row) return {};
  const init = {
    kind: row.kind, decision_no: row.decision_no, signed_date: row.signed_date,
    effective_date: row.effective_date, end_date: row.end_date, signer: row.signer, content: row.content
  };
  for (const [k, v] of Object.entries(row.changes || {})) init[`ch_${k}`] = v;
  return init;
}

export const SUB_DEFS = {
  contracts: {
    label: 'Hợp đồng',
    cols: [
      { key: 'contract_no', label: 'Số, loại', format: (r) => r.contract_no || '—', sub: (r) => r.contract_type },
      { key: 'signed_date', label: 'Ngày ký', type: 'date' },
      { key: 'start_date', label: 'Hiệu lực', format: (r) => `${fmtDate(r.start_date)} – ${r.end_date ? fmtDate(r.end_date) : '…'}`, cls: (r) => contractClass(r.end_date) },
      { key: 'end_date', label: 'Thời hạn', chip: (r) => termChip(r.end_date) },
      { key: 'note', label: 'Ghi chú' }
    ],
    fields: [
      f('contract_type_id', 'Loại hợp đồng (danh mục)', 'select', { lookup: 'contractTypes' }),
      f('contract_type', 'Tên loại (nếu không chọn danh mục)'), f('contract_no', 'Số hợp đồng'), f('signed_date', 'Ngày ký', 'date'),
      f('start_date', 'Hiệu lực từ ngày', 'date', { required: true }), f('end_date', 'Đến ngày', 'date'), f('note', 'Ghi chú', 'textarea')
    ]
  },
  work: {
    label: 'Công tác',
    cols: [
      { key: 'from_date', label: 'Từ ngày', type: 'date' }, { key: 'to_date', label: 'Đến ngày', format: (r) => (r.to_date ? fmtDate(r.to_date) : 'nay') },
      { key: 'unit', label: 'Cơ quan, đơn vị' }, { key: 'position', label: 'Chức vụ' }, { key: 'decision_no', label: 'Số QĐ' }, { key: 'note', label: 'Ghi chú' }
    ],
    fields: [
      f('from_date', 'Từ ngày', 'date', { required: true }), f('to_date', 'Đến ngày', 'date'),
      f('unit', 'Cơ quan, đơn vị', 'text', { required: true }), f('position', 'Chức vụ, chức danh'), f('decision_no', 'Số quyết định'), f('note', 'Ghi chú', 'textarea')
    ]
  },
  salary: {
    label: 'Diễn biến lương',
    cols: [
      { key: 'effective_date', label: 'Ngày hưởng', type: 'date' }, { key: 'rank_title', label: 'Ngạch', sub: (r) => r.rank_code }, { key: 'step', label: 'Bậc' },
      { key: 'coef', label: 'Hệ số' }, { key: 'seniority_pct', label: 'TN vượt khung', format: (r) => (r.seniority_pct ? `${r.seniority_pct}%` : '—') },
      { key: 'decision_no', label: 'Số QĐ' }, { key: 'note', label: 'Ghi chú' }
    ],
    fields: [
      f('effective_date', 'Ngày hưởng', 'date', { required: true }), f('rank_title', 'Ngạch / chức danh'), f('rank_code', 'Mã ngạch'),
      f('step', 'Bậc', 'number'), f('coef', 'Hệ số', 'number'), f('seniority_pct', 'Thâm niên vượt khung (%)', 'number'),
      f('decision_no', 'Số quyết định'), f('note', 'Ghi chú', 'textarea'),
      f('apply_to_profile', 'Cập nhật vào hồ sơ hiện hành', 'bool', { extra: true, default: 1 })
    ]
  },
  rewards: {
    label: 'Khen thưởng – kỷ luật',
    cols: [
      { key: 'kind', label: 'Loại', chip: (r) => (r.kind === 'discipline' ? { label: 'Kỷ luật', tone: 'danger' } : { label: 'Khen thưởng', tone: 'done' }) },
      { key: 'date', label: 'Ngày', type: 'date' }, { key: 'decision_no', label: 'Số QĐ' }, { key: 'form', label: 'Hình thức' },
      { key: 'reason', label: 'Thành tích, lý do' }, { key: 'level', label: 'Cấp quyết định' }
    ],
    fields: [
      f('kind', 'Loại', 'select', { required: true, options: [{ value: 'reward', label: 'Khen thưởng' }, { value: 'discipline', label: 'Kỷ luật' }] }),
      f('date', 'Ngày quyết định', 'date', { required: true }), f('form', 'Hình thức', 'text', { required: true }),
      f('decision_no', 'Số quyết định'), f('level', 'Cấp quyết định'), f('reason', 'Lý do / thành tích', 'textarea')
    ]
  },
  trainings: {
    label: 'Đào tạo',
    cols: [
      { key: 'course', label: 'Khóa học' }, { key: 'institution', label: 'Cơ sở' }, { key: 'from_date', label: 'Từ ngày', type: 'date' },
      { key: 'to_date', label: 'Đến ngày', type: 'date' }, { key: 'certificate', label: 'Chứng chỉ' }, { key: 'note', label: 'Ghi chú' }
    ],
    fields: [
      f('course', 'Tên khóa học', 'text', { required: true }), f('institution', 'Cơ sở đào tạo'), f('from_date', 'Từ ngày', 'date'),
      f('to_date', 'Đến ngày', 'date'), f('certificate', 'Văn bằng, chứng chỉ'), f('note', 'Ghi chú', 'textarea')
    ]
  }
};

/** Hiển thị một giá trị; vắng mặt/bị che không làm vỡ trang. */
export function show(v, type, options) {
  if (v === '***') return '••••';
  if (v === null || v === undefined || v === '') return '—';
  if (type === 'date') return fmtDate(v);
  if (type === 'reward') return v === 'discipline' ? 'Kỷ luật' : 'Khen thưởng';
  if (type === 'bool') return Number(v) ? 'Có' : 'Không';
  if (Array.isArray(v)) return v.join(', ') || '—';
  if (options) return options.find((o) => String(o.value) === String(v))?.label ?? v;
  return v;
}

const blank = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);

/** Thân yêu cầu TẠO: bỏ trường trống. */
export function createBody(model) {
  return Object.fromEntries(Object.entries(model).filter(([, v]) => !blank(v)));
}

/** Thân yêu cầu SỬA: chỉ trường thực sự đổi (tránh ghi đè trường bị che). */
export function diffBody(initial, model) {
  const norm = (v) => (blank(v) ? '' : JSON.stringify(v));
  return Object.fromEntries(
    Object.entries(model)
      .filter(([k, v]) => norm(initial?.[k]) !== norm(v))
      .map(([k, v]) => [k, v === undefined ? null : v])
  );
}

/** Nạp dữ liệu kèm trạng thái cho StateView. */
export function useLoader(fn, initial = null) {
  const data = shallowRef(initial);
  const state = ref('loading');
  const error = ref('');
  let seq = 0;
  async function load(...args) {
    const mine = ++seq;
    state.value = 'loading';
    try {
      const res = await fn(...args);
      if (mine !== seq) return;
      data.value = res;
      state.value = 'ready';
    } catch (e) {
      if (mine !== seq) return;
      data.value = initial;
      error.value = e.message;
      state.value = e.status === 403 ? 'forbidden' : e.status === 404 ? 'not-found' : 'error';
    }
  }
  const view = (empty) => computed(() => (state.value === 'ready' && empty() ? 'empty' : state.value));
  return { data, state, error, load, view };
}

/** Chạy một thao tác ghi: toast kết quả, trả true nếu thành công. */
export function useAction() {
  const toast = useToastStore();
  const busy = ref(false);
  async function run(fn, okMsg) {
    if (busy.value) return false;
    busy.value = true;
    try {
      const res = await fn();
      const msg = typeof okMsg === 'function' ? okMsg(res) : okMsg;
      if (msg) toast.push(msg, 'ok');
      return true;
    } catch (e) {
      toast.push(e.message, 'danger');
      return false;
    } finally {
      busy.value = false;
    }
  }
  return { busy, run, toast };
}
