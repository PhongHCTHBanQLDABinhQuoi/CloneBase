import { TASK_STATUS, TASK_PRIORITY } from '@/utils/status';
export { TASK_STATUS, TASK_PRIORITY };

export const DEP_TYPE_OPTIONS = [
  { value: 'FS', label: 'FS — Xong trước, bắt đầu sau' },
  { value: 'SS', label: 'SS — Bắt đầu cùng nhau' },
  { value: 'FF', label: 'FF — Hoàn thành cùng nhau' },
  { value: 'SF', label: 'SF — Bắt đầu trước, xong sau' }
];

export const TASK_FLAG_OPTIONS = [
  { value: 'urgent', label: 'Khẩn cấp' },
  { value: 'important', label: 'Quan trọng' },
  { value: 'both', label: 'Khẩn & Quan trọng' }
];

export const ALL_TASK_COLUMNS = [
  { key: 'code', label: 'Mã', width: 105 },
  { key: 'title', label: 'Công việc', minWidth: 240 },
  { key: 'project_name', label: 'Dự án', width: 160 },
  { key: 'assignee_name', label: 'Chủ trì', width: 145 },
  { key: 'assigner_name', label: 'Người giao', width: 135 },
  { key: 'start_date', label: 'Bắt đầu', width: 105 },
  { key: 'due_date', label: 'Hạn', width: 115 },
  { key: 'priority', label: 'Ưu tiên', width: 105 },
  { key: 'estimated_hours', label: 'Định mức (h)', width: 105, align: 'right' },
  { key: 'progress', label: 'Tiến độ', width: 110 },
  { key: 'status', label: 'Trạng thái', width: 135 }
];

export const DEFAULT_VISIBLE_COLS = ['title', 'assignee_name', 'assigner_name', 'due_date', 'priority', 'progress', 'status'];

export function isDueSoon(dueDate) {
  if (!dueDate) return false;
  const d = new Date(String(dueDate).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return false;
  const diff = d.getTime() - Date.now();
  return diff >= 0 && diff <= 24 * 3600 * 1000;
}

export function groupTasks(tasks, groupBy) {
  if (!groupBy) return [{ key: 'all', label: '', items: tasks }];
  const map = new Map();
  for (const t of tasks) {
    let key = 'other';
    let label = 'Khác';
    if (groupBy === 'status') {
      key = t.status || 'todo';
      label = TASK_STATUS[key]?.label || key;
    } else if (groupBy === 'priority') {
      key = t.priority || 'normal';
      label = TASK_PRIORITY[key]?.label || key;
    } else if (groupBy === 'assignee') {
      key = String(t.assignee_id || 0);
      label = t.assignee_name || 'Chưa giao';
    } else if (groupBy === 'project') {
      key = String(t.project_id || 0);
      label = t.project_name || 'Không thuộc dự án';
    } else if (groupBy === 'due_month') {
      key = t.due_date ? String(t.due_date).slice(0, 7) : 'none';
      label = key === 'none' ? 'Chưa có hạn' : `Tháng ${key.slice(5, 7)}/${key.slice(0, 4)}`;
    }
    if (!map.has(key)) map.set(key, { key, label, items: [] });
    map.get(key).items.push(t);
  }
  return Array.from(map.values());
}

export function showWarnings(toast, res) {
  if (Array.isArray(res?.warnings)) {
    for (const w of res.warnings) toast.push(String(w), 'warning', 5000);
  }
  if (Array.isArray(res?.shifted) && res.shifted.length) {
    toast.push(`Đã tự động dời ngày ${res.shifted.length} công việc phụ thuộc.`, 'info', 4500);
  }
}
