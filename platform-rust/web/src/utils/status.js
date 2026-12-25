export const REQUEST_STATUS = {
  draft: { label: 'Nháp', tone: 'todo' },
  pending: { label: 'Chờ duyệt', tone: 'review' },
  approved: { label: 'Đã duyệt', tone: 'done' },
  rejected: { label: 'Từ chối', tone: 'danger' },
  returned: { label: 'Trả lại bổ sung', tone: 'review' },
  cancelled: { label: 'Đã hủy', tone: 'cancelled' },
  invalidated: { label: 'Đã vô hiệu', tone: 'cancelled' }
};

export const APPROVER_STATUS = {
  pending: { label: 'Đang chờ', tone: 'review' },
  queued: { label: 'Chờ lượt', tone: 'todo' },
  approved: { label: 'Đã duyệt', tone: 'done' },
  rejected: { label: 'Từ chối', tone: 'danger' },
  returned: { label: 'Trả lại', tone: 'review' },
  forwarded: { label: 'Đã chuyển tiếp', tone: 'info' },
  skipped: { label: 'Bỏ qua', tone: 'todo' }
};

export const TASK_STATUS = {
  todo: { label: 'Chưa thực hiện', tone: 'todo' },
  doing: { label: 'Đang thực hiện', tone: 'doing' },
  review: { label: 'Chờ duyệt', tone: 'review' },
  done: { label: 'Hoàn thành', tone: 'done' },
  cancelled: { label: 'Đã hủy', tone: 'cancelled' }
};

export const TASK_PRIORITY = {
  low: { label: 'Thấp', tone: 'todo' },
  normal: { label: 'Bình thường', tone: 'info' },
  high: { label: 'Cao', tone: 'review' },
  urgent: { label: 'Khẩn', tone: 'danger' }
};

export const TIMEOFF_STATUS = {
  pending: { label: 'Chờ duyệt', tone: 'review' },
  approved: { label: 'Đã duyệt', tone: 'done' },
  rejected: { label: 'Không duyệt', tone: 'danger' },
  cancelled: { label: 'Đã hủy', tone: 'cancelled' }
};

export const DOC_IN_STATUS = {
  registered: { label: 'Mới vào sổ', tone: 'todo' },
  pending_direction: { label: 'Chờ chỉ đạo', tone: 'review' },
  processing: { label: 'Đang xử lý', tone: 'doing' },
  done: { label: 'Hoàn thành', tone: 'done' },
  archived: { label: 'Đã lưu (để biết)', tone: 'info' }
};

export const DOC_OUT_STATUS = {
  draft: { label: 'Dự thảo', tone: 'todo' },
  reviewing: { label: 'Chờ ký nháy', tone: 'review' },
  signing: { label: 'Chờ ký', tone: 'info' },
  signed: { label: 'Đã ký (chờ cấp số)', tone: 'accent' },
  issued: { label: 'Đã phát hành', tone: 'done' },
  returned: { label: 'Bị trả lại', tone: 'danger' }
};

export const DOC_INT_STATUS = {
  draft: { label: 'Dự thảo', tone: 'todo' },
  pending_issue: { label: 'Chờ cấp số, ban hành', tone: 'review' },
  issued: { label: 'Đã ban hành', tone: 'done' },
  returned: { label: 'Bị trả lại', tone: 'danger' }
};

export const ARCHIVE_STATUS = {
  open: { label: 'Đang lập', tone: 'doing' },
  closed: { label: 'Đã đóng', tone: 'info' },
  submitted: { label: 'Đã nộp lưu', tone: 'done' }
};

export const LABEL_COLORS = [
  { key: 'blue', label: 'Xanh dương', bg: 'var(--info-soft)', color: 'var(--info)', border: 'var(--info-border)' },
  { key: 'green', label: 'Xanh lá', bg: 'var(--ok-soft)', color: 'var(--ok)', border: 'var(--ok-border)' },
  { key: 'orange', label: 'Cam', bg: 'var(--warn-soft)', color: 'var(--warn)', border: 'var(--warn-border)' },
  { key: 'red', label: 'Đỏ', bg: 'var(--danger-soft)', color: 'var(--danger)', border: 'var(--danger-border)' },
  { key: 'violet', label: 'Tím', bg: 'rgba(124, 58, 237, 0.12)', color: '#6d28d9', border: 'rgba(124, 58, 237, 0.3)' },
  { key: 'cyan', label: 'Xanh ngọc', bg: 'var(--accent-soft)', color: 'var(--accent-strong)', border: 'rgba(3, 105, 161, 0.3)' },
  { key: 'gray', label: 'Xám', bg: 'var(--surface-3)', color: 'var(--ink-soft)', border: 'var(--border)' }
];

export function statusMeta(map, key, fallbackLabel = '') {
  return map[key] || { label: fallbackLabel || key || '—', tone: 'todo' };
}

export function labelColorStyle(colorKey) {
  const c = LABEL_COLORS.find((x) => x.key === colorKey) || LABEL_COLORS[6];
  return { background: c.bg, color: c.color, borderColor: c.border };
}
