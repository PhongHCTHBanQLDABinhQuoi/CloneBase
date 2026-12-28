import { reactive } from 'vue';
import { useToastStore } from '@/stores/toast';
import { fmtDate } from '@/utils/format';

export const thisMonth = () => new Date().toLocaleDateString('sv-SE').slice(0, 7);
export const todayStr = () => new Date().toLocaleDateString('sv-SE');
export const hm = (ts) => (ts ? String(ts).slice(11, 16) : '—');
export const dmhm = (ts) => (ts ? `${fmtDate(String(ts).slice(0, 10))} ${hm(ts)}` : '—');
export const num = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 2 }));
export const DAY_TYPE = { normal: 'Ngày thường', weekend: 'Ngày nghỉ hằng tuần', holiday: 'Ngày lễ, Tết' };
export const DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

export const REQ_TONE = { pending: 'review', approved: 'done', rejected: 'danger', cancelled: 'cancelled' };
export const REQ_LABEL = { pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Không duyệt', cancelled: 'Đã hủy' };
export const DAY_TONE = { present: 'done', late: 'review', early: 'review', late_early: 'review', absent: 'danger', incomplete: 'danger', leave: 'info', business: 'info', leave_business: 'info', holiday: 'accent', extra: 'accent', ongoing: 'doing' };
export const toOptions = (map) => Object.entries(map || {}).map(([value, label]) => ({ value, label }));

/** Chạy một thao tác ghi: khóa nút, báo kết quả, trả về dữ liệu hoặc null khi lỗi. */
export function useRunner() {
  const toast = useToastStore();
  const state = reactive({ busy: false });
  async function run(fn, okMsg) {
    if (state.busy) return null;
    state.busy = true;
    try {
      const res = await fn();
      if (okMsg) toast.push(okMsg, 'ok');
      (res?.warnings || []).forEach((w) => toast.push(w, 'warn', 6000));
      if (typeof res?.warning === 'string') toast.push(res.warning, 'warn', 6000);
      return res ?? {};
    } catch (e) {
      toast.push(e.message || 'Thao tác không thành công', 'danger', 5000);
      return null;
    } finally {
      state.busy = false;
    }
  }
  return { state, run, toast };
}

/** Trạng thái tải cho một khối dữ liệu (dùng với StateView). */
export function useLoader(fn) {
  const s = reactive({ data: null, state: 'loading', message: '' });
  let seq = 0;
  async function load() {
    const mine = ++seq;
    if (s.data === null) s.state = 'loading';
    try {
      const d = await fn();
      if (mine !== seq) return;
      s.data = d;
      s.state = 'ready';
    } catch (e) {
      if (mine !== seq) return;
      s.data = null;
      s.state = e.status === 403 ? 'forbidden' : 'error';
      s.message = e.message;
    }
  }
  return { s, load };
}
