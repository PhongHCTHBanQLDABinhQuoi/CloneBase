export const ROLE_LABELS = { manager: 'Quản lý', editor: 'Biên tập', viewer: 'Xem' };
export const CONVERTIBLE = ['text', 'longtext', 'number', 'currency', 'date', 'select', 'multiselect', 'checkbox', 'user'];
export const COLOR_HEX = { blue: '#3b82f6', green: '#16a34a', orange: '#ea8a0c', red: '#dc2626', violet: '#8b5cf6', cyan: '#0891b2', gray: '#6b7280' };

export const SYS_COLS = [
  { key: '_seq', name: 'STT', type: 'number' },
  { key: '_created_at', name: 'Ngày tạo', type: 'date' },
  { key: '_updated_at', name: 'Ngày sửa', type: 'date' },
  { key: '_created_by', name: 'Người tạo', type: 'user' }
];

const OP_LABELS = {
  contains: 'chứa', not_contains: 'không chứa', eq: 'bằng', neq: 'khác', starts: 'bắt đầu bằng',
  gt: 'lớn hơn', gte: 'từ (≥)', lt: 'nhỏ hơn', lte: 'đến (≤)', between: 'trong khoảng', today: 'là hôm nay', overdue: 'trước hôm nay',
  checked: 'đã đánh dấu', unchecked: 'chưa đánh dấu', in: 'thuộc một trong', has: 'có chứa', not_has: 'không chứa',
  empty: 'để trống', not_empty: 'có giá trị'
};
const EMPTY = ['empty', 'not_empty'];
const CMP = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte'];
const OPS = {
  text: ['contains', 'not_contains', 'eq', 'neq', 'starts', ...EMPTY],
  longtext: ['contains', 'not_contains', 'eq', 'neq', 'starts', ...EMPTY],
  number: [...CMP, ...EMPTY],
  currency: [...CMP, ...EMPTY],
  formula: [...CMP, ...EMPTY],
  date: [...CMP, 'between', 'today', 'overdue', ...EMPTY],
  checkbox: ['checked', 'unchecked'],
  select: ['eq', 'neq', 'in', ...EMPTY],
  multiselect: ['has', 'not_has', ...EMPTY],
  user: ['eq', 'neq', ...EMPTY],
  link: ['has', 'not_has', ...EMPTY],
  file: EMPTY
};
export const NO_VALUE_OPS = ['empty', 'not_empty', 'today', 'overdue', 'checked', 'unchecked'];
export const opOptions = (type) => (OPS[type] || EMPTY).map((o) => ({ value: o, label: OP_LABELS[o] }));

export function fmtNum(v, decimals) {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  return n.toLocaleString('vi-VN', { maximumFractionDigits: decimals ?? 6 });
}

export const COMPUTED_TYPES = ['formula', 'lookup', 'rollup'];
export const COMPUTED_LABELS = { lookup: 'Tra cứu', rollup: 'Tổng hợp' };
export const isComputed = (c) => COMPUTED_TYPES.includes(c.type);
/** Cột Tra cứu/Tổng hợp mang kiểu của giá trị tính ra, dùng cho lọc và định dạng. */
export const asValueColumn = (c) => (c.value_type ? { ...c, type: c.value_type, options: c.value_options || {} } : c);
export const isNumericColumn = (c) => ['number', 'currency', 'formula'].includes(c.value_type || c.type);

export const isEmptyValue = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
export const isImage = (f) => /^image\//.test(f?.mime || '');
