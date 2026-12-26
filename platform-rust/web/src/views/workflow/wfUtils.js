import { fmtDate, fmtDateTime, fmtMoney, fmtNumber } from '@/utils/format';

export const JOB_STATUS = {
  active: { label: 'Đang xử lý', tone: 'doing' },
  done: { label: 'Hoàn thành', tone: 'done' },
  failed: { label: 'Thất bại', tone: 'danger' },
  cancelled: { label: 'Đã hủy', tone: 'cancelled' }
};
export const jobStatus = (s) => JOB_STATUS[s] || { label: s || '—', tone: 'todo' };

export const NO_INPUT = ['title', 'formula'];

export function isEmptyValue(v) {
  return v === null || v === undefined || v === '' || v === false || (Array.isArray(v) && !v.length);
}

export function emptyOf(f) {
  if (f.type === 'checkbox') return false;
  if (['users', 'select_multi', 'file', 'table'].includes(f.type)) return [];
  return null;
}

export const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
export const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function isMoney(f) {
  return f.type === 'money' || f.type === 'currency' || (f.type === 'formula' && f.format === 'money');
}

/** Ô số tiền: hiện có dấu chấm phân cách nghìn khi rời ô, nhận cả "1.234.567" lẫn số trần. */
export const formatMoneyInput = (v) => (v === null || v === undefined ? '' : Number(v).toLocaleString('vi-VN'));
export function parseMoneyInput(text) {
  const t = String(text || '').replace(/[.\s]/g, '').replace(',', '.');
  const n = t ? Number(t) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** Gom quy trình theo phòng phụ trách; không rõ phòng xếp cuối vào "Quy trình khác". */
export function groupByDept(templates) {
  const map = new Map();
  for (const t of templates) {
    const name = t.department_name || 'Quy trình khác';
    if (!map.has(name)) map.set(name, []);
    map.get(name).push(t);
  }
  const rank = (n) => (n === 'Quy trình khác' ? 1 : 0);
  return [...map]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b, 'vi'))
    .map(([name, items]) => ({ name, items: items.sort((a, b) => String(a.name).localeCompare(String(b.name), 'vi')) }));
}

export function cellText(col, v) {
  if (v === null || v === undefined || v === '') return '';
  if (col.type === 'money') return fmtNumber(v);
  if (col.type === 'number') return fmtNumber(v);
  if (col.type === 'date') return fmtDate(v);
  return String(v);
}

/** Chữ hiển thị cho một trường (không dùng cho richtext / table / file). */
export function valueText(f, v, dir) {
  if (f.type === 'checkbox') return v ? 'Có' : 'Không';
  if (isEmptyValue(v)) return '—';
  if (isMoney(f)) return fmtMoney(v);
  if (['number', 'float', 'int', 'formula'].includes(f.type)) return fmtNumber(v);
  if (f.type === 'date') return fmtDate(v);
  if (f.type === 'datetime') return fmtDateTime(v);
  if (f.type === 'user') return dir.userName(v);
  if (f.type === 'users') return [].concat(v).map((x) => dir.userName(x)).join(', ');
  if (f.type === 'table_ref') return v?.label || (v?.id ? `#${v.id}` : String(v));
  if (Array.isArray(v)) return v.join('; ');
  return String(v);
}

export function fileToB64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || '').split(',')[1] || '');
    r.onerror = () => reject(new Error('Không đọc được tệp'));
    r.readAsDataURL(file);
  });
}

export function genStepKey(used) {
  let k;
  do {
    k = `b${Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0')}`;
  } while (used.includes(k));
  return k;
}

/**
 * Kéo một phiếu vào một cột Kanban thì được làm thao tác nào. `job` là chi tiết phiếu máy chủ trả
 * (cờ `perm`, `next_step`, `later_steps`, `prev_steps`, `can_complete`) — không tự suy quyền.
 * Trả `{ action, step? }` hoặc `{ reason }`.
 */
export function dropPlan(job, col) {
  const perm = job.perm || {};
  if (job.status !== 'active') return { reason: 'Phiếu đã kết thúc.' };
  if (col.kind === 'done') {
    if (!perm.handle) return { reason: 'Chỉ người đang xử lý hoặc quản lý quy trình được hoàn thành phiếu.' };
    if (!job.can_complete) return { reason: 'Chỉ hoàn thành được ở bước kết thúc của quy trình.' };
    return { action: 'complete' };
  }
  if (col.kind === 'failed') {
    if (!perm.fail) return { reason: 'Chỉ người đang xử lý hoặc quản lý quy trình được đánh dấu thất bại.' };
    return { action: 'fail' };
  }
  if (col.kind !== 'step' || col.step.id === job.current_step_id) return { reason: 'Không chuyển được vào cột này.' };
  if (!perm.handle) return { reason: 'Bạn không phải người đang xử lý phiếu này.' };
  const id = col.step.id;
  if (col.step.step_no > (job.current_step?.step_no || 0)) {
    if (job.next_step?.id === id || (perm.manage && (job.later_steps || []).some((s) => s.id === id))) return { action: 'forward', step: id };
    return { reason: job.next_step ? `Chỉ chuyển được sang bước kế tiếp “${job.next_step.name}” (chuyển vượt bước dành cho quản lý quy trình).` : 'Phiếu đang ở bước cuối, hãy thả vào cột Hoàn thành.' };
  }
  if ((job.prev_steps || []).some((s) => s.id === id)) return { action: 'back', step: id };
  return { reason: 'Quy trình không cho phép trả phiếu về bước này.' };
}
