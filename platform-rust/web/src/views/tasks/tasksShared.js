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

// `id` và danh sách mặc định giữ đúng tên của giao diện cũ (public/js/modules/tasks.js) để
// "chế độ xem đã lưu" dùng chung được giữa hai giao diện; `key` là tên trường máy chủ trả.
export const ALL_TASK_COLUMNS = [
  { id: 'code', key: 'code', label: 'Mã', width: 105 },
  { id: 'title', key: 'title', label: 'Công việc', minWidth: 250 },
  { id: 'project', key: 'project_name', label: 'Dự án', width: 160 },
  { id: 'section', key: 'section_name', label: 'Nhóm việc', width: 140 },
  { id: 'assignee', key: 'assignee_name', label: 'Chủ trì / Phối hợp', width: 165 },
  { id: 'assigner', key: 'assigner_name', label: 'Người giao', width: 135 },
  { id: 'start', key: 'start_date', label: 'Bắt đầu', width: 105 },
  { id: 'due', key: 'due_date', label: 'Hạn', width: 115 },
  { id: 'priority', key: 'priority', label: 'Ưu tiên', width: 105 },
  { id: 'flags', key: 'is_urgent', label: 'Cờ', width: 130 },
  { id: 'labels', key: 'label_ids', label: 'Nhãn', width: 160 },
  { id: 'hours', key: 'estimated_hours', label: 'Định mức (giờ)', width: 120, align: 'right' },
  { id: 'progress', key: 'progress', label: 'Tiến độ', width: 120 },
  { id: 'status', key: 'status', label: 'Trạng thái', width: 135 }
];

export const DEFAULT_VISIBLE_COLS = ['title', 'assignee', 'assigner', 'due', 'priority', 'progress', 'status'];

/** Chuỗi "a,b,c" (URL / chế độ xem) → danh sách id cột hợp lệ theo đúng thứ tự chuẩn. */
export function parseCols(text) {
  const want = String(text || '').split(',');
  const list = ALL_TASK_COLUMNS.map((c) => c.id).filter((id) => want.includes(id));
  return list.length ? list : [...DEFAULT_VISIBLE_COLS];
}

export const GROUP_OPTIONS = [
  { value: '', label: 'Không nhóm' },
  { value: 'status', label: 'Trạng thái' },
  { value: 'assignee', label: 'Người chủ trì' },
  { value: 'project', label: 'Dự án' },
  { value: 'section', label: 'Nhóm việc' },
  { value: 'priority', label: 'Mức ưu tiên' },
  { value: 'due_month', label: 'Tháng của hạn' },
  { value: 'label', label: 'Nhãn' }
];

export function isDueSoon(dueDate) {
  if (!dueDate) return false;
  const d = new Date(String(dueDate).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return false;
  const diff = d.getTime() - Date.now();
  return diff >= 0 && diff <= 24 * 3600 * 1000;
}

export function groupTasks(tasks, groupBy, labels = []) {
  if (!GROUP_OPTIONS.some((g) => g.value && g.value === groupBy)) return [{ key: 'all', label: '', items: tasks }];
  const map = new Map();
  for (const t of tasks) {
    let key;
    let label;
    let sort;
    if (groupBy === 'status') {
      key = t.status || 'todo';
      label = TASK_STATUS[key]?.label || key;
      sort = Object.keys(TASK_STATUS).indexOf(key);
    } else if (groupBy === 'priority') {
      key = t.priority || 'normal';
      label = TASK_PRIORITY[key]?.label || key;
      sort = ['urgent', 'high', 'normal', 'low'].indexOf(key);
    } else if (groupBy === 'assignee') {
      key = `u${t.assignee_id || 0}`;
      label = t.assignee_name || 'Chưa có người chủ trì';
      sort = t.assignee_name ? `1${t.assignee_name}` : '2';
    } else if (groupBy === 'project') {
      key = `p${t.project_id || 0}`;
      label = t.project_name || 'Không thuộc dự án';
      sort = t.project_id ? `1${t.project_name}` : '2';
    } else if (groupBy === 'section') {
      key = `s${t.section_id || 0}`;
      label = t.section_name ? `${t.section_name}${t.project_name ? ` (${t.project_name})` : ''}` : 'Chưa phân nhóm';
      sort = t.section_name ? `1${t.project_name} ${t.section_name}` : '2';
    } else if (groupBy === 'due_month') {
      const m = t.due_date ? String(t.due_date).slice(0, 7) : '';
      key = m || 'none';
      label = m ? `Tháng ${m.slice(5, 7)}/${m.slice(0, 4)}` : 'Không thời hạn';
      sort = m || '9999';
    } else {
      // Việc nhiều nhãn chỉ xếp vào nhãn đầu tiên để không đếm trùng.
      const l = (t.label_ids || []).map((id) => labels.find((x) => x.id === id)).find(Boolean);
      key = l ? `l${l.id}` : 'l0';
      label = l ? l.name : 'Không có nhãn';
      sort = l ? `1${l.name}` : '2';
    }
    if (!map.has(key)) map.set(key, { key, label, sort, items: [] });
    map.get(key).items.push(t);
  }
  return [...map.values()].sort((a, b) =>
    typeof a.sort === 'number' && typeof b.sort === 'number' ? a.sort - b.sort : String(a.sort).localeCompare(String(b.sort), 'vi')
  );
}

export function showWarnings(toast, res) {
  if (Array.isArray(res?.warnings)) {
    for (const w of res.warnings) toast.push(String(w), 'warning', 5000);
  }
  if (Array.isArray(res?.shifted) && res.shifted.length) {
    toast.push(`Đã tự động dời ngày ${res.shifted.length} công việc phụ thuộc.`, 'info', 4500);
  }
}
