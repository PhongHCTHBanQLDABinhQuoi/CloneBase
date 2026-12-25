import { pad2, todayIso } from '@/utils/format';

/** Kỳ máy chủ chấp nhận cho một bảng (`board.preset`). Không có "Tùy chọn". */
export const BOARD_PRESETS = [
  { value: 'month', label: 'Tháng này' },
  { value: 'last_month', label: 'Tháng trước' },
  { value: 'quarter', label: 'Quý này' },
  { value: 'year', label: 'Năm nay' },
  { value: 'd30', label: '30 ngày qua' },
  { value: 'd90', label: '90 ngày qua' }
];

const fmt = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

export function presetRange(preset) {
  const t = new Date();
  const y = t.getFullYear();
  const m = t.getMonth();
  const to = todayIso();
  if (preset === 'last_month') return { from: fmt(new Date(y, m - 1, 1)), to: fmt(new Date(y, m, 0)) };
  if (preset === 'quarter') return { from: fmt(new Date(y, Math.floor(m / 3) * 3, 1)), to };
  if (preset === 'year') return { from: `${y}-01-01`, to };
  if (preset === 'd30') return { from: fmt(new Date(y, m, t.getDate() - 29)), to };
  if (preset === 'd90') return { from: fmt(new Date(y, m, t.getDate() - 89)), to };
  return { from: `${y}-${pad2(m + 1)}-01`, to };
}

/** Liên kết máy chủ trả → đường dẫn trong ứng dụng; không có thì `null` (không bấm được). */
export function appLink(link) {
  if (!link) return null;
  const s = String(link).replace(/^#/, '');
  return s.startsWith('/') ? s : `/${s}`;
}
