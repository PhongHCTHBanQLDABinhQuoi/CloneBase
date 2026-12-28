import { computed, reactive, ref } from 'vue';
import { useToastStore } from '@/stores/toast';
import { fmtDate, pad2 } from '@/utils/format';

export const RESPONSE = {
  pending: { label: 'Chưa phản hồi', tone: 'review' },
  accept: { label: 'Tham dự', tone: 'done' },
  decline: { label: 'Không tham dự', tone: 'danger' },
  tentative: { label: 'Có thể tham dự', tone: 'info' }
};
export const ATTEND = {
  present: { label: 'Có mặt', tone: 'done' },
  late: { label: 'Đến muộn', tone: 'review' },
  absent: { label: 'Vắng', tone: 'danger' }
};
export const MEETING_STATUS = {
  scheduled: { label: 'Đã lên lịch', tone: 'info' },
  cancelled: { label: 'Đã hủy', tone: 'cancelled' }
};
export const SERIES_TONE = { active: 'done', paused: 'review', ended: 'cancelled' };
export const WEEKDAY_NAMES = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];

export const KIND_COLORS = {
  weekly_briefing: '#0369a1',
  topic: '#2563eb',
  dept: '#059669',
  external: '#7c3aed',
  citizen: '#d97706',
  flag_ceremony: '#dc2626',
  business_trip: '#0891b2'
};
export const kindColor = (k) => KIND_COLORS[k] || '#0369a1';

export const hm = (s) => String(s || '').slice(11, 16);

/** Kết quả tạo / sửa chuỗi họp, hiện trong SeriesResultModal; giữ được qua lần chuyển trang sau khi lưu. */
export const seriesResult = reactive({ open: false, title: '', summary: '', conflicts: [], warnings: [], groups: [] });
export function showSeriesResult({ title, summary = '', conflicts = [], warnings = [], groups = [] }) {
  Object.assign(seriesResult, { open: true, title, summary, conflicts, warnings, groups });
}

export function whenText(row) {
  if (!row?.start_at) return '—';
  const sameDay = String(row.start_at).slice(0, 10) === String(row.end_at || '').slice(0, 10);
  return sameDay
    ? `${fmtDate(row.start_at)} · ${hm(row.start_at)}–${hm(row.end_at)}`
    : `${hm(row.start_at)} ${fmtDate(row.start_at)} → ${hm(row.end_at)} ${fmtDate(row.end_at)}`;
}

function isoOf(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  return isoOf(d);
}

export function mondayOf(iso) {
  const d = new Date(`${iso}T00:00:00`);
  return addDays(iso, -((d.getDay() + 6) % 7));
}

export const optionsOf = (obj) => Object.entries(obj || {}).map(([value, label]) => ({ value, label }));

/** Chạy một thao tác ghi: khóa nút, báo kết quả. Trả `null` khi lỗi. */
export function useAct() {
  const toast = useToastStore();
  const busy = ref(false);
  async function run(fn, okMsg) {
    if (busy.value) return null;
    busy.value = true;
    try {
      const out = await fn();
      if (okMsg) toast.push(okMsg, 'ok');
      return out ?? {};
    } catch (e) {
      toast.push(e?.message || 'Không thực hiện được thao tác.', 'danger', 4500);
      return null;
    } finally {
      busy.value = false;
    }
  }
  return { busy, run, toast };
}

/** Hộp xác nhận dùng chung với ConfirmModal. `action(reason)` trả `null`/`false` thì giữ hộp mở. */
export function useConfirm() {
  const base = { open: false, title: '', message: '', okText: 'Xác nhận', danger: false, reasonMode: 'none', reasonLabel: 'Lý do', loading: false };
  const state = reactive({ ...base });
  let action = null;
  const bind = computed(() => ({ ...state }));
  function ask(opts, fn) {
    action = fn;
    Object.assign(state, base, opts, { open: true });
  }
  async function confirm(text) {
    state.loading = true;
    const out = await action?.(text);
    state.loading = false;
    if (out !== null && out !== false) state.open = false;
  }
  const close = () => { state.open = false; };
  return { bind, ask, confirm, close };
}
