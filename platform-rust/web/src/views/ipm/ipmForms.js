// Khai báo trường cho các biểu mẫu của phân hệ Dự án đầu tư — tên trường khớp đúng hợp đồng `/api/ipm/*`.
// Mỗi trường: { key, label, type, required, full, options | (values) => options, show(values), resets, hint,
//   noNull (cột NOT NULL ở máy chủ: không bao giờ gửi null), hiddenValue (giá trị gửi khi trường bị ẩn lúc sửa) }.
import { catalogOptions, enumOptions } from './ipmUtil';

// ── Bộ máy biểu mẫu (hàm thuần, dùng chung cho IpmFormModal) ──────────────────────────────────
const TEXT_TYPES = ['text', 'textarea', 'date'];
const NUMBER_TYPES = ['money', 'int', 'percent'];

export function isFieldShown(f, values) {
  return !f.show || !!f.show(values);
}

/** Giá trị nạp vào ô nhập: chuỗi cho ô chữ/ngày, số hoặc null cho ô số, mảng cho chọn nhiều. */
export function fieldInput(f, v) {
  if (f.type === 'switch') return v === true || v === 1 || v === '1';
  if (f.type === 'multi') return Array.isArray(v) ? [...v] : [];
  if (TEXT_TYPES.includes(f.type)) return v === null || v === undefined ? '' : String(v);
  if (NUMBER_TYPES.includes(f.type)) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return v === undefined || v === '' ? null : v;
}

/** Giá trị gửi đi (cũng dùng để so sánh thay đổi): rỗng → null, chuỗi được cắt khoảng trắng. */
export function fieldOutput(f, v) {
  if (f.type === 'switch') return !!v;
  if (f.type === 'multi') return Array.isArray(v) ? v : [];
  if (typeof v === 'string') {
    const t = v.trim();
    return t === '' ? null : t;
  }
  return v === undefined ? null : v;
}

function sameValue(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function formInitialValues(fields, initial) {
  const values = {};
  fields.forEach((f) => {
    if (f.type === 'section') return;
    values[f.key] = fieldInput(f, initial ? initial[f.key] : undefined);
  });
  return values;
}

/** Kiểm lỗi cơ bản phía trình duyệt. Trả `{ errors, out }` — `out` là giá trị đã chuẩn hóa của mọi trường. */
export function validateFormValues(fields, values, custom) {
  const errors = {};
  const out = {};
  fields.forEach((f) => {
    if (f.type === 'section') return;
    out[f.key] = fieldOutput(f, values[f.key]);
  });
  fields.forEach((f) => {
    if (f.type === 'section' || f.type === 'switch' || !isFieldShown(f, values)) return;
    const v = out[f.key];
    const empty = v === null || (Array.isArray(v) && !v.length);
    if (f.required && empty) {
      errors[f.key] = `${f.label} là bắt buộc`;
      return;
    }
    if (empty) return;
    if ((f.type === 'int' || f.type === 'money') && !Number.isInteger(v)) errors[f.key] = `${f.label} phải là số nguyên`;
    else if (typeof f.min === 'number' && typeof v === 'number' && v < f.min) errors[f.key] = `${f.label} tối thiểu ${f.min}`;
    else if (typeof f.max === 'number' && typeof v === 'number' && v > f.max) errors[f.key] = `${f.label} tối đa ${f.max}`;
  });
  if (!Object.keys(errors).length && custom) {
    const extra = custom(out);
    if (extra) Object.assign(errors, extra);
  }
  return { errors, out };
}

/**
 * Dựng thân yêu cầu:
 *  - thêm mới (`create`): bỏ qua trường tùy chọn để trống (máy chủ tự điền mặc định);
 *  - sửa (`edit`): chỉ gửi trường đã đổi; xóa trắng → null, trừ trường `noNull` (cột NOT NULL ở máy chủ) thì không gửi.
 */
export function buildFormPayload(fields, initial, values, out, mode) {
  const payload = {};
  fields.forEach((f) => {
    if (f.type === 'section') return;
    const before = fieldOutput(f, fieldInput(f, initial ? initial[f.key] : undefined));
    if (!isFieldShown(f, values)) {
      if (mode === 'edit' && f.hiddenValue !== undefined && !sameValue(before, f.hiddenValue)) payload[f.key] = f.hiddenValue;
      return;
    }
    const v = out[f.key];
    const empty = v === null || (Array.isArray(v) && !v.length && f.type !== 'multi');
    if (mode === 'edit') {
      if (sameValue(before, v)) return;
      if (empty && f.noNull) return;
      payload[f.key] = v;
      return;
    }
    if (f.type === 'switch') {
      if (v) payload[f.key] = true;
      return;
    }
    if (f.type === 'multi') {
      if (v.length) payload[f.key] = v;
      return;
    }
    if (!empty) payload[f.key] = v;
  });
  return payload;
}

// ── Khai báo trường từng biểu mẫu ─────────────────────────────────────────────────────────────
const YEAR = { min: 2000, max: 2100 };
const TAX_RE = /^[0-9][0-9-]{8,19}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function projectOptionsOf(projects) {
  return (projects || []).map((p) => ({ label: `${p.code} — ${p.name}`, value: p.id }));
}

export function projectForm(meta, dirs) {
  const fields = [
    { type: 'section', key: 's1', label: 'Thông tin chung' },
    { key: 'code', label: 'Mã dự án', type: 'text', required: true, maxlength: 40, placeholder: 'VD: DA-2026-01' },
    { key: 'group_code', label: 'Nhóm dự án', type: 'select', options: catalogOptions(meta, 'groups') },
    { key: 'name', label: 'Tên dự án', type: 'text', required: true, maxlength: 500, full: true },
    { key: 'work_type', label: 'Loại công trình', type: 'select', options: catalogOptions(meta, 'work_types') },
    { key: 'work_level', label: 'Cấp công trình', type: 'select', options: catalogOptions(meta, 'work_levels') },
    { key: 'location', label: 'Địa điểm xây dựng', type: 'text', maxlength: 500, full: true },
    { key: 'scale', label: 'Quy mô đầu tư', type: 'textarea', maxlength: 3000, full: true },
    { key: 'investor', label: 'Chủ đầu tư', type: 'text', maxlength: 300, hint: 'Để trống khi thêm mới: hệ thống điền tên Ban mặc định.' },
    { key: 'decision_level', label: 'Cấp quyết định đầu tư', type: 'select', options: catalogOptions(meta, 'decision_levels') },
    { key: 'funding_sources', label: 'Nguồn vốn', type: 'multi', options: catalogOptions(meta, 'funding_sources'), full: true },
    { key: 'start_year', label: 'Năm bắt đầu thực hiện', type: 'int', ...YEAR },
    { key: 'end_year', label: 'Năm hoàn thành', type: 'int', ...YEAR },
    { type: 'section', key: 's2', label: 'Giai đoạn, phụ trách' },
    { key: 'phase', label: 'Giai đoạn', type: 'select', required: true, noNull: true, options: enumOptions(meta, 'phases') },
    { key: 'status', label: 'Trạng thái', type: 'select', required: true, noNull: true, options: enumOptions(meta, 'statuses') }
  ];
  if (dirs && dirs.departments && dirs.departments.length) {
    fields.push({ key: 'department_id', label: 'Phòng phụ trách', type: 'select', options: dirs.departments });
  }
  if (dirs && dirs.users && dirs.users.length) {
    fields.push({ key: 'officer_id', label: 'Cán bộ phụ trách', type: 'select', options: dirs.users });
  }
  if (dirs && dirs.taskProjects && dirs.taskProjects.length) {
    fields.push({ key: 'task_project_id', label: 'Dự án bên Công việc', type: 'select', options: dirs.taskProjects, full: true });
  }
  fields.push({ key: 'description', label: 'Ghi chú', type: 'textarea', maxlength: 4000, full: true });
  return {
    fields,
    defaults: { phase: 'prepare', status: 'active', funding_sources: [] },
    validate(v) {
      if (v.start_year && v.end_year && v.end_year < v.start_year) return { end_year: 'Năm hoàn thành phải từ năm bắt đầu trở đi' };
      return null;
    }
  };
}

export function stageForm(meta) {
  return {
    fields: [
      { key: 'phase', label: 'Giai đoạn', type: 'select', required: true, noNull: true, options: enumOptions(meta, 'phases') },
      { key: 'status', label: 'Trạng thái', type: 'select', required: true, noNull: true, options: enumOptions(meta, 'statuses') }
    ]
  };
}

export function progressForm(meta, today) {
  return {
    fields: [
      { key: 'log_date', label: 'Ngày cập nhật', type: 'date', required: true, max: today },
      { key: 'percent', label: 'Khối lượng hoàn thành (%)', type: 'percent', required: true },
      { key: 'note', label: 'Ghi chú', type: 'textarea', maxlength: 2000, full: true }
    ],
    defaults: { log_date: today },
    validate(v) {
      if (v.log_date && today && v.log_date > today) return { log_date: 'Ngày cập nhật không được sau ngày hôm nay' };
      return null;
    }
  };
}

export function decisionForm(meta, canValues) {
  const fields = [
    { key: 'kind', label: 'Loại quyết định', type: 'select', required: true, noNull: true, options: enumOptions(meta, 'decision_kinds') },
    { key: 'number', label: 'Số quyết định', type: 'text', required: true, maxlength: 100 },
    { key: 'date', label: 'Ngày quyết định', type: 'date', required: true },
    { key: 'authority', label: 'Cơ quan ban hành', type: 'text', maxlength: 200 }
  ];
  if (canValues) {
    fields.push({ key: 'total', label: 'Tổng mức đầu tư', type: 'money', full: true, hint: 'Để trống: tự cộng từ các khoản chi phí bên dưới (nếu có nhập).' });
    fields.push({ type: 'section', key: 's-cost', label: 'Cơ cấu chi phí (tùy chọn)' });
    const costs = (meta && meta.cost_fields) || [];
    costs.forEach((c) => fields.push({ key: c.key, label: c.label, type: 'money' }));
  }
  fields.push({ key: 'content', label: 'Nội dung', type: 'textarea', maxlength: 3000, full: true });
  return { fields, defaults: { kind: 'approve' } };
}

export function milestoneForm(meta) {
  return {
    fields: [
      { key: 'name', label: 'Tên mốc tiến độ', type: 'text', required: true, maxlength: 300, full: true },
      { key: 'kind', label: 'Loại mốc', type: 'select', noNull: true, options: enumOptions(meta, 'milestone_kinds') },
      { key: 'planned_date', label: 'Ngày kế hoạch', type: 'date' },
      { key: 'actual_date', label: 'Ngày thực tế', type: 'date' },
      { key: 'percent', label: 'Khối lượng hoàn thành (%)', type: 'percent' },
      { key: 'note', label: 'Ghi chú', type: 'textarea', maxlength: 2000, full: true }
    ],
    defaults: { kind: 'other' }
  };
}

export function packageForm(meta, projects, canValues) {
  const fields = [
    { key: 'project_id', label: 'Dự án', type: 'select', required: true, noNull: true, full: true, options: projectOptionsOf(projects) },
    { key: 'name', label: 'Tên gói thầu', type: 'text', required: true, maxlength: 500, full: true },
    { key: 'field', label: 'Lĩnh vực', type: 'select', options: catalogOptions(meta, 'package_fields') }
  ];
  if (canValues) fields.push({ key: 'price', label: 'Giá gói thầu', type: 'money' });
  fields.push(
    { key: 'funding_source', label: 'Nguồn vốn', type: 'select', options: catalogOptions(meta, 'funding_sources') },
    { key: 'selection_method', label: 'Hình thức lựa chọn nhà thầu', type: 'select', options: catalogOptions(meta, 'selection_methods') },
    { key: 'procurement_mode', label: 'Phương thức lựa chọn nhà thầu', type: 'select', options: catalogOptions(meta, 'procurement_modes') },
    { key: 'contract_type', label: 'Loại hợp đồng', type: 'select', options: catalogOptions(meta, 'contract_types') },
    { key: 'org_time', label: 'Thời gian tổ chức lựa chọn nhà thầu', type: 'text', maxlength: 120, placeholder: 'VD: Quý II/2026' },
    { key: 'duration', label: 'Thời gian thực hiện hợp đồng', type: 'text', maxlength: 120, placeholder: 'VD: 240 ngày' },
    { key: 'plan_decision_no', label: 'Số QĐ phê duyệt KHLCNT', type: 'text', maxlength: 100 },
    { key: 'plan_decision_date', label: 'Ngày QĐ phê duyệt KHLCNT', type: 'date' },
    { key: 'status', label: 'Trạng thái', type: 'select', required: true, noNull: true, options: enumOptions(meta, 'package_status') },
    { key: 'online', label: 'Lựa chọn nhà thầu qua mạng', type: 'switch' },
    { key: 'note', label: 'Ghi chú', type: 'textarea', maxlength: 2000, full: true }
  );
  return { fields, defaults: { status: 'planned', online: false } };
}

export function packageResultForm(contractors, canValues) {
  const fields = [
    { key: 'contractor_id', label: 'Nhà thầu trúng thầu', type: 'select', required: true, noNull: true, full: true, options: (contractors || []).map((k) => ({ label: k.name, value: k.id })) }
  ];
  if (canValues) fields.push({ key: 'award_price', label: 'Giá trúng thầu', type: 'money', full: true });
  fields.push(
    { key: 'award_decision_no', label: 'Số QĐ phê duyệt kết quả', type: 'text', required: true, maxlength: 100 },
    { key: 'award_decision_date', label: 'Ngày quyết định', type: 'date', required: true }
  );
  return { fields };
}

export function contractorForm() {
  return {
    fields: [
      { key: 'name', label: 'Tên nhà thầu', type: 'text', required: true, maxlength: 300, full: true },
      { key: 'tax_code', label: 'Mã số thuế', type: 'text', maxlength: 20, hint: '9–20 ký tự số, có thể có dấu gạch nối.' },
      { key: 'representative', label: 'Người đại diện', type: 'text', maxlength: 200 },
      { key: 'rep_title', label: 'Chức vụ người đại diện', type: 'text', maxlength: 200 },
      { key: 'phone', label: 'Điện thoại', type: 'text', maxlength: 40 },
      { key: 'email', label: 'Thư điện tử', type: 'text', maxlength: 150 },
      { key: 'address', label: 'Địa chỉ', type: 'text', maxlength: 500, full: true },
      { key: 'note', label: 'Ghi chú', type: 'textarea', maxlength: 2000, full: true }
    ],
    validate(v) {
      const errs = {};
      if (v.tax_code && !TAX_RE.test(v.tax_code)) errs.tax_code = 'Mã số thuế không đúng định dạng';
      if (v.email && !EMAIL_RE.test(v.email)) errs.email = 'Thư điện tử không đúng định dạng';
      return Object.keys(errs).length ? errs : null;
    }
  };
}

export function contractForm(meta, lists, canValues, editing) {
  const pkgOptions = (v) => (lists.packages || [])
    .filter((g) => !v.project_id || g.project_id === v.project_id)
    .map((g) => ({ label: g.name, value: g.id }));
  const fields = [
    { key: 'project_id', label: 'Dự án', type: 'select', required: true, noNull: true, full: true, options: projectOptionsOf(lists.projects), resets: ['package_id'] },
    { key: 'package_id', label: 'Gói thầu', type: 'select', full: true, options: pkgOptions, hint: 'Chọn dự án trước; gói thầu sẽ tự chuyển sang “Đã có kết quả”.' },
    { key: 'contractor_id', label: 'Nhà thầu', type: 'select', required: true, noNull: true, full: true, options: (lists.contractors || []).map((k) => ({ label: k.name, value: k.id })) },
    { key: 'number', label: 'Số hợp đồng', type: 'text', required: true, maxlength: 100 },
    { key: 'sign_date', label: 'Ngày ký', type: 'date', required: true },
    { key: 'name', label: 'Tên, nội dung hợp đồng', type: 'text', maxlength: 500, full: true }
  ];
  if (canValues) fields.push({ key: 'value', label: 'Giá trị hợp đồng', type: 'money' });
  fields.push(
    { key: 'contract_type', label: 'Loại hợp đồng', type: 'select', options: catalogOptions(meta, 'contract_types') },
    { key: 'start_date', label: 'Ngày bắt đầu thực hiện', type: 'date' },
    { key: 'end_date', label: 'Ngày kết thúc thực hiện', type: 'date' }
  );
  if (editing) {
    fields.push(
      { key: 'status', label: 'Trạng thái', type: 'select', required: true, noNull: true, options: enumOptions(meta, 'contract_status') },
      { type: 'section', key: 's-acc', label: 'Nghiệm thu, bảo hành, quyết toán' },
      { key: 'acceptance_date', label: 'Ngày nghiệm thu hoàn thành', type: 'date' },
      { key: 'acceptance_no', label: 'Số biên bản nghiệm thu', type: 'text', maxlength: 100 },
      { key: 'warranty_months', label: 'Thời gian bảo hành (tháng)', type: 'int', min: 0, max: 240 },
      { key: 'warranty_end', label: 'Ngày hết hạn bảo hành', type: 'date', noNull: true, hint: 'Để trống: tự tính từ ngày nghiệm thu và số tháng bảo hành.' },
      { key: 'acceptance_note', label: 'Ghi chú nghiệm thu', type: 'textarea', maxlength: 2000, full: true },
      { key: 'warranty_note', label: 'Ghi chú bảo hành', type: 'textarea', maxlength: 2000, full: true }
    );
    if (canValues) fields.push({ key: 'settlement_value', label: 'Giá trị quyết toán', type: 'money' });
  }
  fields.push({ key: 'note', label: 'Ghi chú', type: 'textarea', maxlength: 3000, full: true });
  return {
    fields,
    validate(v) {
      if (v.start_date && v.end_date && v.end_date < v.start_date) return { end_date: 'Ngày kết thúc phải sau ngày bắt đầu' };
      return null;
    }
  };
}

export function guaranteeForm(meta, editing) {
  return {
    fields: [
      ...(editing ? [{ key: 'status', label: 'Trạng thái', type: 'select', required: true, noNull: true, options: enumOptions(meta, 'guarantee_status') }] : []),
      { key: 'kind', label: 'Loại bảo lãnh', type: 'select', required: true, noNull: true, options: enumOptions(meta, 'guarantee_kinds') },
      { key: 'bank', label: 'Ngân hàng, tổ chức bảo lãnh', type: 'text', required: true, maxlength: 200 },
      { key: 'number', label: 'Số thư bảo lãnh', type: 'text', maxlength: 100 },
      { key: 'value', label: 'Giá trị bảo lãnh', type: 'money' },
      { key: 'issue_date', label: 'Ngày phát hành', type: 'date' },
      { key: 'expiry_date', label: 'Hiệu lực đến ngày', type: 'date', required: true },
      { key: 'note', label: 'Ghi chú', type: 'textarea', maxlength: 2000, full: true }
    ],
    defaults: { kind: 'performance' },
    validate(v) {
      if (v.issue_date && v.expiry_date && v.expiry_date < v.issue_date) return { expiry_date: 'Ngày hết hiệu lực phải sau ngày phát hành' };
      return null;
    }
  };
}

export function disbursementForm(meta, lists, today) {
  const contractOptions = (v) => (lists.contracts || [])
    .filter((c) => !v.project_id || c.project_id === v.project_id)
    .map((c) => ({ label: `HĐ ${c.number}${c.contractor_name ? ` — ${c.contractor_name}` : ''}`, value: c.id }));
  return {
    fields: [
      { key: 'project_id', label: 'Dự án', type: 'select', required: true, noNull: true, full: true, options: projectOptionsOf(lists.projects), resets: ['contract_id'] },
      { key: 'kind', label: 'Loại giải ngân', type: 'select', required: true, noNull: true, options: enumOptions(meta, 'disb_kinds') },
      { key: 'pay_date', label: 'Ngày giải ngân', type: 'date', required: true },
      { key: 'contract_id', label: 'Hợp đồng', type: 'select', full: true, options: contractOptions, hint: 'Bắt buộc với tạm ứng, thanh toán.' },
      { key: 'amount', label: 'Số tiền giải ngân', type: 'money', required: true, min: 1 },
      { key: 'advance_recovered', label: 'Thu hồi tạm ứng trong lần thanh toán', type: 'money', noNull: true, hiddenValue: 0, show: (v) => v.kind === 'payment' },
      { key: 'plan_year', label: 'Thuộc kế hoạch vốn năm', type: 'int', noNull: true, ...YEAR, hint: 'Để trống: theo năm của ngày giải ngân.' },
      { key: 'funding_source', label: 'Nguồn vốn', type: 'select', options: catalogOptions(meta, 'funding_sources') },
      { key: 'voucher_no', label: 'Số chứng từ', type: 'text', maxlength: 100, full: true, placeholder: 'Giấy rút vốn, ủy nhiệm chi…' },
      { key: 'content', label: 'Nội dung', type: 'textarea', maxlength: 1000, full: true }
    ],
    defaults: { kind: 'payment', pay_date: today },
    validate(v) {
      if ((v.kind === 'advance' || v.kind === 'payment') && !v.contract_id) return { contract_id: 'Tạm ứng, thanh toán phải gắn với một hợp đồng' };
      return null;
    }
  };
}

export function capitalPlanForm(meta, projects, year) {
  return {
    fields: [
      { key: 'project_id', label: 'Dự án', type: 'select', required: true, noNull: true, full: true, options: projectOptionsOf(projects) },
      { key: 'year', label: 'Năm kế hoạch', type: 'int', required: true, noNull: true, ...YEAR },
      { key: 'funding_source', label: 'Nguồn vốn', type: 'select', required: true, noNull: true, options: catalogOptions(meta, 'funding_sources') },
      { key: 'kind', label: 'Loại kế hoạch', type: 'select', required: true, noNull: true, options: enumOptions(meta, 'plan_kinds') },
      { key: 'amount', label: 'Số vốn', type: 'money', required: true, noNull: true, allowNegative: true, hint: 'Chỉ loại “Điều chỉnh” được nhập số âm để giảm vốn.' },
      { key: 'decision_no', label: 'Số quyết định giao vốn', type: 'text', maxlength: 100 },
      { key: 'decision_date', label: 'Ngày quyết định', type: 'date' },
      { key: 'note', label: 'Ghi chú', type: 'textarea', maxlength: 2000, full: true }
    ],
    defaults: { year, kind: 'initial' },
    validate(v) {
      if (v.kind && v.kind !== 'adjust' && typeof v.amount === 'number' && v.amount < 0) {
        return { amount: 'Số vốn giao đầu năm, bổ sung phải từ 0 trở lên (dùng “Điều chỉnh” để giảm vốn)' };
      }
      return null;
    }
  };
}

export function legalForm(meta) {
  return {
    fields: [
      { key: 'phase', label: 'Giai đoạn', type: 'select', required: true, noNull: true, options: enumOptions(meta, 'phases') },
      { key: 'status', label: 'Trạng thái', type: 'select', required: true, noNull: true, options: enumOptions(meta, 'legal_status') },
      { key: 'name', label: 'Tên thủ tục, hồ sơ', type: 'text', required: true, maxlength: 500, full: true },
      { key: 'basis', label: 'Căn cứ', type: 'text', maxlength: 500, full: true },
      { key: 'doc_no', label: 'Số văn bản', type: 'text', maxlength: 100 },
      { key: 'doc_date', label: 'Ngày văn bản', type: 'date' },
      { key: 'issuer', label: 'Cơ quan ban hành', type: 'text', maxlength: 200 },
      { key: 'due_date', label: 'Hạn hoàn thành', type: 'date' },
      { key: 'note', label: 'Ghi chú', type: 'textarea', maxlength: 2000, full: true }
    ],
    defaults: { phase: 'prepare', status: 'todo' }
  };
}

export function amendmentForm(canValues) {
  const fields = [
    { key: 'number', label: 'Số phụ lục', type: 'text', required: true, maxlength: 100 },
    { key: 'sign_date', label: 'Ngày ký', type: 'date' }
  ];
  if (canValues) fields.push({ key: 'value_change', label: 'Giá trị tăng (+) / giảm (−)', type: 'money', allowNegative: true, noNull: true });
  fields.push(
    { key: 'new_end_date', label: 'Thời hạn thực hiện mới', type: 'date' },
    { key: 'content', label: 'Nội dung điều chỉnh', type: 'textarea', maxlength: 3000, full: true }
  );
  return { fields };
}

export function reviewForm(meta, contracts, today) {
  const ratings = (meta && meta.ratings) || {};
  return {
    fields: [
      { key: 'review_date', label: 'Ngày đánh giá', type: 'date', required: true },
      { key: 'rating', label: 'Kết quả đánh giá', type: 'select', required: true, options: ['good', 'pass', 'fail'].filter((k) => ratings[k]).map((k) => ({ label: ratings[k], value: k })) },
      { key: 'score', label: 'Điểm (0–100)', type: 'percent', noSuffix: true },
      { key: 'contract_id', label: 'Hợp đồng', type: 'select', options: (contracts || []).map((c) => ({ label: `HĐ ${c.number}${c.project_code ? ` — ${c.project_code}` : ''}`, value: c.id })) },
      { key: 'content', label: 'Nội dung đánh giá', type: 'textarea', maxlength: 4000, full: true }
    ],
    defaults: { review_date: today }
  };
}

export function notesForm() {
  return {
    fields: [
      { key: 'issues', label: 'Khó khăn, vướng mắc', type: 'textarea', maxlength: 4000, full: true },
      { key: 'proposals', label: 'Đề xuất, kiến nghị', type: 'textarea', maxlength: 4000, full: true }
    ]
  };
}
