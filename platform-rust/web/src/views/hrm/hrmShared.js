import { computed, ref, shallowRef } from 'vue';
import { useToastStore } from '@/stores/toast';
import { fmtDate } from '@/utils/format';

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
  pending: 'review', approved: 'done', rejected: 'danger', cancelled: 'cancelled', applied: 'done',
  scheduled: 'info', on_leave: 'review', returned: 'done'
};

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

/** Năm thẻ con của hồ sơ — khớp `subs()` trong hrm.rs. */
export const SUB_DEFS = {
  contracts: {
    label: 'Hợp đồng',
    cols: [['contract_type', 'Loại'], ['contract_no', 'Số'], ['start_date', 'Từ ngày', 'date'], ['end_date', 'Đến ngày', 'date']],
    fields: [
      f('contract_type_id', 'Loại hợp đồng (danh mục)', 'select', { lookup: 'contractTypes' }),
      f('contract_type', 'Tên loại (nếu không chọn danh mục)'), f('contract_no', 'Số hợp đồng'), f('signed_date', 'Ngày ký', 'date'),
      f('start_date', 'Hiệu lực từ ngày', 'date', { required: true }), f('end_date', 'Đến ngày', 'date'), f('note', 'Ghi chú', 'textarea')
    ]
  },
  work: {
    label: 'Công tác',
    cols: [['unit', 'Cơ quan, đơn vị'], ['position', 'Chức vụ'], ['from_date', 'Từ ngày', 'date'], ['to_date', 'Đến ngày', 'date']],
    fields: [
      f('from_date', 'Từ ngày', 'date', { required: true }), f('to_date', 'Đến ngày', 'date'),
      f('unit', 'Cơ quan, đơn vị', 'text', { required: true }), f('position', 'Chức vụ, chức danh'), f('decision_no', 'Số quyết định'), f('note', 'Ghi chú', 'textarea')
    ]
  },
  salary: {
    label: 'Diễn biến lương',
    cols: [['effective_date', 'Ngày hưởng', 'date'], ['rank_title', 'Ngạch'], ['step', 'Bậc'], ['coef', 'Hệ số'], ['decision_no', 'Số QĐ']],
    fields: [
      f('effective_date', 'Ngày hưởng', 'date', { required: true }), f('rank_title', 'Ngạch / chức danh'), f('rank_code', 'Mã ngạch'),
      f('step', 'Bậc', 'number'), f('coef', 'Hệ số', 'number'), f('seniority_pct', 'Thâm niên vượt khung (%)', 'number'),
      f('decision_no', 'Số quyết định'), f('note', 'Ghi chú', 'textarea'),
      f('apply_to_profile', 'Cập nhật vào hồ sơ hiện hành', 'bool', { extra: true, default: 1 })
    ]
  },
  rewards: {
    label: 'Khen thưởng – kỷ luật',
    cols: [['kind', 'Loại', 'reward'], ['form', 'Hình thức'], ['date', 'Ngày', 'date'], ['decision_no', 'Số QĐ']],
    fields: [
      f('kind', 'Loại', 'select', { required: true, options: [{ value: 'reward', label: 'Khen thưởng' }, { value: 'discipline', label: 'Kỷ luật' }] }),
      f('date', 'Ngày quyết định', 'date', { required: true }), f('form', 'Hình thức', 'text', { required: true }),
      f('decision_no', 'Số quyết định'), f('level', 'Cấp quyết định'), f('reason', 'Lý do / thành tích', 'textarea')
    ]
  },
  trainings: {
    label: 'Đào tạo',
    cols: [['course', 'Khóa học'], ['institution', 'Cơ sở'], ['from_date', 'Từ ngày', 'date'], ['to_date', 'Đến ngày', 'date'], ['certificate', 'Chứng chỉ']],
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
      if (msg) toast.push(msg, 'success');
      return true;
    } catch (e) {
      toast.push(e.message, 'error');
      return false;
    } finally {
      busy.value = false;
    }
  }
  return { busy, run, toast };
}
