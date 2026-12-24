export const PROC_TONE = { active: 'doing', done: 'done', cancelled: 'cancelled' };
export const ITEM_TONE = { pending: 'todo', open: 'doing', done: 'done', skipped: 'cancelled' };
export const SELF_KINDS = ['read_ack', 'form'];
export const SELF_LABEL = { read_ack: 'Người mới đọc, xác nhận', form: 'Người mới điền biểu mẫu' };

// Nhãn dự phòng khi meta.profile_fields rỗng.
export const FIELD_LABELS = {
  birth_place: 'Nơi sinh', hometown: 'Quê quán', ethnicity: 'Dân tộc', religion: 'Tôn giáo',
  permanent_address: 'Địa chỉ thường trú', current_address: 'Nơi ở hiện tại',
  emergency_name: 'Người liên hệ khẩn cấp', emergency_relation: 'Quan hệ với người liên hệ', emergency_phone: 'Điện thoại khẩn cấp',
  id_number: 'Số CCCD', id_issue_date: 'Ngày cấp CCCD', id_issue_place: 'Nơi cấp CCCD',
  social_insurance_no: 'Số BHXH', tax_code: 'Mã số thuế', bank_account: 'Số tài khoản ngân hàng', bank_name: 'Ngân hàng',
  education_level: 'Trình độ học vấn', major: 'Chuyên ngành', political_theory: 'Lý luận chính trị',
  it_level: 'Trình độ tin học', foreign_language: 'Ngoại ngữ'
};

export function procStatus(meta, p) {
  if (p?.waiting || (p?.status === 'active' && p?.start_date > todayLocal())) return { label: 'Đang chờ', tone: 'todo' };
  return { label: meta?.proc_status?.[p?.status] || p?.status || '—', tone: PROC_TONE[p?.status] || 'todo' };
}

export function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function toOptions(map) {
  return Object.entries(map || {}).map(([value, label]) => ({ value, label }));
}

export function dueText(n) {
  return Number(n) > 0 ? `${n} ngày làm việc sau ngày bắt đầu` : 'Ngày bắt đầu';
}

export function errorState(e) {
  if (e?.status === 403) return 'forbidden';
  if (e?.status === 404) return 'not-found';
  return 'error';
}
