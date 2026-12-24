import { reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useToastStore } from '@/stores/toast';

export const EVAL_TONES = { draft: 'todo', submitted: 'review', dept_reviewed: 'doing', hr_reviewed: 'info', approved: 'done' };
export const ANNUAL_TONES = { draft: 'todo', self_submitted: 'review', reviewed: 'info', approved: 'done' };
export const SHEET_TONES = { draft: 'todo', submitted: 'review', confirmed: 'done' };
export const RANKS = {
  HTXS: { label: 'Hoàn thành xuất sắc', tone: 'done' },
  HTT: { label: 'Hoàn thành tốt', tone: 'info' },
  HT: { label: 'Hoàn thành', tone: 'review' },
  KHT: { label: 'Không hoàn thành', tone: 'danger' }
};
export const rankLabel = (r) => RANKS[r]?.label || '—';
export const rankTone = (r) => RANKS[r]?.tone || 'todo';
export const rankOptions = Object.entries(RANKS).map(([value, m]) => ({ value, label: m.label }));

/** Số điểm; giá trị bị che hoặc chưa có → "—". */
export function num(v) {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString('vi-VN', { maximumFractionDigits: 2 }) : String(v);
}

export const thisYear = () => new Date().getFullYear();
export const thisQuarter = () => Math.floor(new Date().getMonth() / 3) + 1;
export const thisMonth = () => `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;

/** Đổi liên kết backend (`/kpi/evaluations/5`, `/kpi/quarter?year=…`) sang query của trang /kpi. */
export function linkToQuery(link) {
  const [path, qs = ''] = String(link || '').replace(/^#/, '').split('?');
  const query = Object.fromEntries(new URLSearchParams(qs));
  const [, section, id] = path.split('/').filter(Boolean);
  const tabs = { evaluations: 'eval', periods: 'periods', peer: 'peer', violations: 'violations', quarter: 'quarter', annual: 'annual', products: 'products' };
  const tab = tabs[section];
  if (!tab) return {};
  return { ...query, tab, ...(id ? { id } : {}) };
}

/** Điều hướng trong module bằng query (router cố định). */
export function useKpiNav() {
  const router = useRouter();
  return (query) => router.push({ path: '/kpi', query });
}

/** Tải dữ liệu với trạng thái cho StateView; bỏ qua phản hồi cũ. */
export function useLoad(fn, { isEmpty } = {}) {
  const data = ref(null);
  const view = reactive({ state: 'loading', message: '' });
  let seq = 0;
  async function load({ silent = false } = {}) {
    const mine = ++seq;
    if (!silent) view.state = 'loading';
    view.message = '';
    try {
      const res = await fn();
      if (mine !== seq) return;
      data.value = res;
      view.state = isEmpty?.(res) ? 'empty' : 'ready';
    } catch (e) {
      if (mine !== seq) return;
      data.value = null;
      view.state = e.status === 403 ? 'forbidden' : e.status === 404 ? 'not-found' : 'error';
      view.message = e.message;
    }
  }
  return { data, view, load };
}

/** Chạy một thao tác: khóa nút, báo toast, trả true khi thành công. */
export function useRun() {
  const toast = useToastStore();
  const busy = ref(false);
  async function run(fn, okMessage) {
    if (busy.value) return false;
    busy.value = true;
    try {
      await fn();
      if (okMessage) toast.push(okMessage, 'ok');
      return true;
    } catch (e) {
      toast.push(e.message || 'Thao tác thất bại.', 'danger');
      return false;
    } finally {
      busy.value = false;
    }
  }
  return { busy, run, toast };
}
