import { fmtNumber } from '@/utils/format';

export const LEVEL = {
  org: { label: 'Cấp Ban', tone: 'accent' },
  dept: { label: 'Cấp phòng', tone: 'info' },
  personal: { label: 'Cá nhân', tone: 'todo' }
};
export const LEVEL_RANK = { org: 0, dept: 1, personal: 2 };
export const CONFIDENCE = {
  on_track: { label: 'Đúng hướng', tone: 'done' },
  at_risk: { label: 'Có rủi ro', tone: 'review' },
  off_track: { label: 'Chệch hướng', tone: 'danger' }
};
export const GOAL_STATUS = {
  active: { label: 'Đang thực hiện', tone: 'doing' },
  done: { label: 'Đã hoàn thành', tone: 'done' },
  cancelled: { label: 'Đã hủy', tone: 'cancelled' }
};
export const KR_KIND = { number: 'Số lượng', percent: 'Phần trăm', boolean: 'Hoàn thành có/không' };
export const FREQ = { weekly: 'Hằng tuần', biweekly: 'Hai tuần một lần', monthly: 'Hằng tháng', none: 'Không nhắc' };
export const PROGRESS_MODE = { auto: 'Theo KR và mục tiêu con', kr: 'Chỉ theo KR', children: 'Chỉ theo mục tiêu con' };
export const VISIBILITY = { public: 'Công khai (toàn Ban)', dept: 'Nội bộ phòng', private: 'Hạn chế (người liên quan, lãnh đạo)' };
export const PERIOD_KIND = { year: 'Năm', quarter: 'Quý', month: 'Tháng' };

export const toOptions = (map) => Object.entries(map).map(([value, m]) => ({ value, label: typeof m === 'string' ? m : m.label }));

export function pct(v) {
  return v === null || v === undefined ? '—' : `${fmtNumber(Math.round(Number(v) * 10) / 10)}%`;
}

export function krAmount(v, kr) {
  if (v === null || v === undefined) return '—';
  if (kr.kind === 'boolean') return Number(v) >= 1 ? 'Đã đạt' : 'Chưa đạt';
  const s = fmtNumber(v);
  if (!kr.unit) return s;
  return kr.unit === '%' ? `${s}%` : `${s} ${kr.unit}`;
}

export function krValueText(k) {
  if (k.auto_tasks) {
    return k.task_total !== undefined ? `${k.task_done}/${k.task_total} công việc liên kết hoàn thành` : 'Tự tính theo công việc liên kết';
  }
  if (k.kind === 'boolean') return krAmount(k.current_value, k);
  return `${krAmount(k.current_value, k)} trên đích ${krAmount(k.target_value, k)}`;
}

/** Đang thực hiện, kỳ còn mở và đã hơn 7 ngày không check-in (chưa lần nào thì tính từ ngày tạo). */
export function isStale(g, period, now = Date.now()) {
  if (g.status !== 'active' || (g.period_status || period?.status) !== 'open') return false;
  const last = Date.parse(String(g.last_checkin_at || g.created_at || '').replace(' ', 'T'));
  return Number.isFinite(last) && now - last > 7 * 86400000;
}

/** Cây mục tiêu từ danh sách phẳng; mục tiêu có cha không nằm trong danh sách thành gốc. */
export function buildTree(rows) {
  const byId = new Map(rows.map((g) => [g.id, { ...g, kids: [] }]));
  const roots = [];
  for (const g of byId.values()) {
    const p = g.parent_id && byId.get(g.parent_id);
    if (p) p.kids.push(g);
    else roots.push(g);
  }
  const order = (a, b) =>
    LEVEL_RANK[a.level] - LEVEL_RANK[b.level] ||
    String(a.department_name || '').localeCompare(String(b.department_name || ''), 'vi') ||
    (a.sort_order || 0) - (b.sort_order || 0) ||
    a.id - b.id;
  const sort = (list) => {
    list.sort(order);
    list.forEach((x) => sort(x.kids));
  };
  sort(roots);
  return roots;
}
