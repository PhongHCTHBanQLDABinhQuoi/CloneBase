import { evalFormula } from '@/utils/formula';
import { REQUEST_STATUS, APPROVER_STATUS } from '@/utils/status';

export { REQUEST_STATUS, APPROVER_STATUS };

export const STEP_STATUS_MAP = {
  waiting: { label: 'Chưa đến lượt', tone: 'todo' },
  pending: { label: 'Đang chờ duyệt', tone: 'review' },
  approved: { label: 'Đã duyệt', tone: 'done' },
  rejected: { label: 'Từ chối', tone: 'danger' },
  returned: { label: 'Trả lại', tone: 'review' },
  skipped: { label: 'Bỏ qua', tone: 'todo' },
  cancelled: { label: 'Không thực hiện', tone: 'cancelled' }
};

export const MODE_LABELS = {
  sequential: 'Tuần tự',
  parallel: 'Song song',
  any: 'Một người bất kỳ'
};

export const FIELD_TYPE_OPTIONS = [
  { value: 'text', label: 'Văn bản ngắn' },
  { value: 'textarea', label: 'Đoạn văn bản' },
  { value: 'richtext', label: 'Văn bản định dạng' },
  { value: 'number', label: 'Số' },
  { value: 'money', label: 'Số tiền (đồng)' },
  { value: 'formula', label: 'Công thức (tự tính)' },
  { value: 'date', label: 'Ngày' },
  { value: 'datetime', label: 'Ngày giờ' },
  { value: 'select', label: 'Danh sách chọn' },
  { value: 'checkbox', label: 'Ô đánh dấu (có/không)' },
  { value: 'user', label: 'Chọn một người' },
  { value: 'users', label: 'Chọn nhiều người' },
  { value: 'table', label: 'Bảng nhiều dòng' },
  { value: 'files', label: 'Nhiều tệp đính kèm' },
  { value: 'table_ref', label: 'Từ bảng dữ liệu' },
  { value: 'title', label: 'Tiêu đề nhóm (chỉ hiển thị)' }
];

export const COL_TYPE_OPTIONS = [
  { value: 'text', label: 'Chữ' },
  { value: 'number', label: 'Số' },
  { value: 'money', label: 'Số tiền (đồng)' },
  { value: 'date', label: 'Ngày' },
  { value: 'select', label: 'Danh sách chọn' }
];

export const APPROVER_TYPE_OPTIONS = [
  { value: 'direct_manager', label: 'Quản lý trực tiếp' },
  { value: 'dept_head', label: 'Trưởng phòng' },
  { value: 'dept_leader', label: 'Lãnh đạo phụ trách' },
  { value: 'director', label: 'Giám đốc' },
  { value: 'user', label: 'Một người cụ thể' },
  { value: 'users', label: 'Nhiều người cụ thể' },
  { value: 'role', label: 'Theo vai trò' },
  { value: 'flexible', label: 'Người đề xuất tự chọn' }
];

export const COND_OP_OPTIONS = [
  { value: '>', label: 'Lớn hơn (>)' },
  { value: '>=', label: 'Từ (≥)' },
  { value: '<', label: 'Nhỏ hơn (<)' },
  { value: '<=', label: 'Không quá (≤)' },
  { value: '=', label: 'Bằng (=)' },
  { value: '!=', label: 'Khác (≠)' }
];

// Kiểu trường đặt được điều kiện (khớp crates/platform-web/src/requests/fields.rs).
export const COND_FIELD_TYPES = ['number', 'money', 'select', 'checkbox', 'formula'];
export const TREE_FIELD_TYPES = [...COND_FIELD_TYPES, 'text', 'textarea', 'table_ref', 'user', 'date'];

export function condOpsFor(field) {
  const t = field?.type;
  if (!t || ['number', 'money', 'formula', 'date'].includes(t)) return COND_OP_OPTIONS;
  const eq = COND_OP_OPTIONS.filter((o) => o.value === '=' || o.value === '!=');
  return t === 'checkbox' ? eq : [...eq, { value: 'contains', label: 'Có chứa' }];
}

export function fmtHours(h) {
  if (h === null || h === undefined || Number.isNaN(Number(h))) return '—';
  const n = Number(h);
  if (n < 1) return `${Math.max(1, Math.round(n * 60))} phút`;
  if (n < 24) return `${n.toFixed(1).replace(/\.0$/, '')} giờ`;
  return `${(n / 24).toFixed(1).replace(/\.0$/, '')} ngày`;
}

export function groupTypesByCategory(types) {
  const map = new Map();
  for (const t of types || []) {
    const cat = (t.group_name || '').trim() || 'Khác';
    if (!map.has(cat)) map.set(cat, []);
    map.get(cat).push(t);
  }
  return Array.from(map.entries()).map(([category, items]) => ({ category, items }));
}

export function tableColumnTotals(field, rows) {
  const totals = {};
  const cols = field?.columns || [];
  for (const c of cols) {
    if (c.type !== 'number' && c.type !== 'money') continue;
    totals[c.key] = (Array.isArray(rows) ? rows : []).reduce((sum, r) => {
      const v = Number(String(r?.[c.key] ?? '').replace(/,/g, ''));
      return sum + (Number.isFinite(v) ? v : 0);
    }, 0);
  }
  return totals;
}

export function computeAllFormulas(fields, data) {
  const formulaFields = (fields || []).filter((f) => f.type === 'formula' && f.formula);
  if (!formulaFields.length) return {};
  const out = {};
  const working = { ...(data || {}) };
  for (let pass = 0; pass < formulaFields.length; pass++) {
    let changed = false;
    for (const f of formulaFields) {
      let val = evalFormula(f.formula, working);
      if (val !== null && val !== undefined && f.format === 'money') {
        val = Math.round(Number(val));
      }
      if (working[f.key] !== val) {
        working[f.key] = val;
        changed = true;
      }
      out[f.key] = val;
    }
    if (!changed) break;
  }
  return out;
}

export function summarizeFlowSteps(steps) {
  if (!Array.isArray(steps) || !steps.length) return 'Tự động duyệt';
  return steps.map((s) => s.name || s.approver_type || 'Bước').join(' → ');
}
