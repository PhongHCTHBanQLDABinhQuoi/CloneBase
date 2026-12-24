import { computed, reactive, ref, shallowRef } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useToastStore } from '@/stores/toast';

/** Tải dữ liệu có trạng thái; bỏ qua phản hồi cũ khi gọi chồng. */
export function useLoader(fetcher, { isEmpty } = {}) {
  const data = shallowRef(null);
  const loading = ref(true);
  const error = ref(null);
  let seq = 0;

  async function load(silent = false) {
    const mine = ++seq;
    if (silent !== true) loading.value = true;
    error.value = null;
    try {
      const res = await fetcher();
      if (mine === seq) data.value = res;
    } catch (e) {
      if (mine === seq) {
        error.value = e;
        data.value = null;
      }
    } finally {
      if (mine === seq) loading.value = false;
    }
  }

  const state = computed(() => {
    if (loading.value) return 'loading';
    if (error.value) {
      if (error.value.status === 403) return 'forbidden';
      if (error.value.status === 404) return 'not-found';
      return 'error';
    }
    return isEmpty && isEmpty(data.value) ? 'empty' : 'ready';
  });
  const message = computed(() => error.value?.message || '');

  return { data, state, message, load };
}

/** Chạy thao tác ghi: chống bấm lặp, báo kết quả. Trả true khi thành công. */
export function useAction() {
  const toast = useToastStore();
  const busy = ref('');

  async function run(key, fn, okMsg) {
    if (busy.value) return false;
    busy.value = key;
    try {
      const res = await fn();
      const msg = typeof okMsg === 'function' ? okMsg(res) : okMsg;
      if (msg) toast.push(msg, 'ok');
      return true;
    } catch (e) {
      toast.push(e?.message || 'Thao tác không thành công', 'danger');
      return false;
    } finally {
      busy.value = '';
    }
  }

  return { busy, run, toast };
}

/** Hộp xác nhận dùng chung: ask({title, message, ..., run: async (reason) => bool}). */
export function useConfirm() {
  const box = reactive({ open: false, title: '', message: '', okText: 'Xác nhận', danger: false, reasonMode: 'none', reasonLabel: 'Lý do / ý kiến', loading: false, run: null });
  function ask(opts) {
    Object.assign(box, { okText: 'Xác nhận', danger: false, reasonMode: 'none', reasonLabel: 'Lý do / ý kiến', message: '', loading: false }, opts, { open: true });
  }
  async function confirm(reason) {
    box.loading = true;
    const ok = await box.run(reason);
    box.loading = false;
    if (ok !== false) box.open = false;
  }
  const bind = computed(() => ({
    open: box.open, title: box.title, message: box.message, okText: box.okText, danger: box.danger,
    reasonMode: box.reasonMode, reasonLabel: box.reasonLabel, loading: box.loading
  }));
  return { box, bind, ask, confirm };
}

/** Điều hướng trang con bằng query (?tab=, ?id=, ?sec=, ?learn=, ?attempt=). */
export function useNav() {
  const route = useRoute();
  const router = useRouter();
  const q = (k) => {
    const v = route.query[k];
    return (Array.isArray(v) ? v[0] : v) || '';
  };
  function go(query, replace = false) {
    const clean = {};
    for (const [k, v] of Object.entries(query)) if (v !== null && v !== undefined && v !== '') clean[k] = String(v);
    return router[replace ? 'replace' : 'push']({ path: route.path, query: clean });
  }
  return {
    route,
    q,
    go,
    openCourse: (id, sec) => go({ tab: 'courses', id, sec }),
    openPlan: (id) => go({ tab: 'plans', id }),
    openLearn: (id) => go({ tab: q('tab'), learn: id }),
    openAttempt: (id) => go({ tab: q('tab'), learn: q('learn'), attempt: id })
  };
}

export const toOptions = (map) => Object.entries(map || {}).map(([value, label]) => ({ value, label }));

export const COURSE_TONE = { draft: 'review', published: 'done', archived: 'cancelled' };
export const PLAN_TONE = { draft: 'todo', submitted: 'review', approved: 'done', rejected: 'danger' };
export const ITEM_TONE = { planned: 'todo', ongoing: 'doing', done: 'done', cancelled: 'cancelled' };
export const ATTEMPT_STATUS = { in_progress: 'Đang làm', pending_grading: 'Chờ chấm tự luận', graded: 'Đã chấm' };

export function enrChip(e, meta) {
  if (e.overdue) return { tone: 'danger', label: 'Quá hạn' };
  const tone = { active: 'doing', completed: 'done', cancelled: 'cancelled' }[e.status] || 'todo';
  return { tone, label: meta?.enr_status?.[e.status] || e.status || '—' };
}

export const num = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('vi-VN'));
export const pct = (v) => (v === null || v === undefined ? '—' : `${num(v)}%`);
export const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
