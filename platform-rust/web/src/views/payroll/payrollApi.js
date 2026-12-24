// Lớp gọi API của phân hệ Tiền lương: gom chế độ xem mẫu + cờ quyền vào một chỗ.
// Quyền `payroll.*` được backend kiểm TRỰC TIẾP trên tập quyền (KHÔNG tính `*` của quản trị) —
// giao diện phản chiếu đúng như vậy để ẩn/hiện tab; quyết định cuối cùng luôn ở backend.
import { computed, reactive } from 'vue';
import { api } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/stores/toast';
import { errInfo } from './payrollUtil';
import { sampleGet } from './payrollSample';

const BASE = '/api/payroll';

export function usePayroll() {
  const auth = useAuthStore();
  const toast = useToastStore();

  const preview = computed(() => auth.previewMode);

  const perms = computed(() => {
    if (auth.previewMode) return { manage: true, approve: true, viewAll: true, read: true, wildcardOnly: false };
    const list = Array.isArray(auth.user?.perms) ? auth.user.perms : [];
    const manage = list.includes('payroll.manage');
    const approve = list.includes('payroll.approve');
    const viewAll = list.includes('payroll.view_all');
    const read = manage || approve || viewAll;
    return { manage, approve, viewAll, read, wildcardOnly: !read && (list.includes('*') || !!auth.user?.is_admin) };
  });

  async function get(path) {
    if (auth.previewMode) return sampleGet(path);
    return api.get(`${BASE}${path}`);
  }
  function write(method, path, body) {
    if (auth.previewMode) return Promise.reject(new Error('Chế độ xem mẫu — không gửi lên máy chủ.'));
    return api[method](`${BASE}${path}`, body);
  }

  /** true nếu đang xem mẫu (đã báo cho người dùng) — nơi gọi dừng thao tác ghi. */
  function blockedInPreview() {
    if (!auth.previewMode) return false;
    toast.push('Đang ở chế độ xem mẫu — không gửi lên máy chủ.');
    return true;
  }

  return {
    auth,
    toast,
    preview,
    perms,
    get,
    post: (path, body = {}) => write('post', path, body),
    put: (path, body = {}) => write('put', path, body),
    del: (path) => write('del', path),
    blockedInPreview
  };
}

/** Trạng thái dùng chung giữa các tab (danh sách kỳ lương + phiếu của tôi) — chỉ giữ trong bộ nhớ trang. */
export function createPayrollStore(pr) {
  const store = reactive({
    tick: 0, // tăng khi người dùng bấm "Tải lại" ở đầu trang
    periods: null,
    periodsLoading: false,
    periodsError: null,
    slips: null,
    slipsLoading: false,
    slipsError: null,

    async reloadPeriods() {
      if (!pr.perms.value.read) return;
      store.periodsLoading = true;
      store.periodsError = null;
      try {
        const res = await pr.get('/periods');
        store.periods = Array.isArray(res) ? res : [];
      } catch (e) {
        store.periodsError = errInfo(e);
        store.periods = null;
      } finally {
        store.periodsLoading = false;
      }
    },

    async reloadSlips() {
      store.slipsLoading = true;
      store.slipsError = null;
      try {
        const res = await pr.get('/slips');
        store.slips = Array.isArray(res) ? res : [];
      } catch (e) {
        store.slipsError = errInfo(e);
        store.slips = null;
      } finally {
        store.slipsLoading = false;
      }
    },

    reloadAll() {
      return Promise.all([store.reloadPeriods(), store.reloadSlips()]);
    }
  });
  return store;
}

export const PAYROLL_STORE = Symbol('payrollStore');
