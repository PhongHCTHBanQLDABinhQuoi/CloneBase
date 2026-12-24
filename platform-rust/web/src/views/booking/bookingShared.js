import { fmtDate, fmtNumber, pad2 } from '@/utils/format';

export const BK_STATUS = {
  pending: { label: 'Chờ duyệt', tone: 'review' },
  approved: { label: 'Đã duyệt', tone: 'info' },
  rejected: { label: 'Từ chối', tone: 'danger' },
  cancelled: { label: 'Đã hủy', tone: 'cancelled' },
  completed: { label: 'Đã hoàn thành', tone: 'done' },
  meeting: { label: 'Cuộc họp', tone: 'accent' }
};

export const KIND_LABELS = { vehicle: 'Xe công', equipment: 'Thiết bị', room: 'Phòng họp' };

export const ISO_WEEKDAYS = [
  [1, 'Thứ Hai'], [2, 'Thứ Ba'], [3, 'Thứ Tư'], [4, 'Thứ Năm'], [5, 'Thứ Sáu'], [6, 'Thứ Bảy'], [7, 'Chủ nhật']
];

export const resKey = (r) => `${r.kind}:${r.id}`;

export const hm = (s) => String(s || '').slice(11, 16);

/** Chuỗi giờ địa phương "YYYY-MM-DD HH:mm:ss" (cùng dạng máy chủ lưu). */
export function localStamp(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:00`;
}

/** Chuẩn hóa chuỗi máy chủ về đủ giây để NDatePicker đọc được. */
export function toPickerValue(s) {
  if (!s) return null;
  const t = String(s).replace('T', ' ');
  return t.length === 16 ? `${t}:00` : t.slice(0, 19);
}

export function fmtRange(a, b) {
  if (!a || !b) return '—';
  if (a.slice(0, 10) === b.slice(0, 10)) return `${hm(a)}–${hm(b)} ${fmtDate(a)}`;
  return `${hm(a)} ${fmtDate(a)} đến ${hm(b)} ${fmtDate(b)}`;
}

export function addDaysIso(iso, n) {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  const x = new Date(y, m - 1, d + n);
  return `${x.getFullYear()}-${pad2(x.getMonth() + 1)}-${pad2(x.getDate())}`;
}

export function rulesText(r) {
  if (!r) return '';
  return [
    r.max_per_month ? `tối đa ${r.max_per_month} lượt/tháng mỗi người` : '',
    r.max_hours ? `tối đa ${fmtNumber(r.max_hours)} giờ/lượt` : '',
    r.buffer_min ? `đệm ${r.buffer_min} phút giữa các lượt` : ''
  ].filter(Boolean).join(', ');
}

export const notReturned = (b) => b.status === 'approved' && b.resource_kind !== 'room' && b.end_at < localStamp();
