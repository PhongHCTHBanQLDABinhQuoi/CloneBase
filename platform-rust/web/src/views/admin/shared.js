import { computed, reactive, ref, shallowRef } from 'vue';
import { useToastStore } from '@/stores/toast';

export const ACCOUNT_TYPES = { staff: 'Viên chức, người lao động', guest: 'Khách', service: 'Tài khoản dịch vụ' };
export const JOB_GROUPS = { leader: 'Lãnh đạo, quản lý', professional: 'Chuyên môn', support: 'Hỗ trợ, phục vụ' };
export const DEPT_KINDS = { board: 'Ban lãnh đạo', department: 'Phòng', team: 'Tổ' };

export const SUPPORT_KINDS = { driver: 'Lái xe', guard: 'Bảo vệ', janitor: 'Tạp vụ', other: 'Khác' };
// Màu huy hiệu vai trò (mã vai trò hệ thống); vai trò tự tạo dùng màu xám.
export const ROLE_COLORS = { admin: '#dc2626', director: '#7c3aed', manager: '#2563eb', hr: '#0d9488', clerk: '#d97706', staff: '#64748b' };
/** Tạm khóa do đăng nhập sai còn hiệu lực hay không (máy chủ trả giờ địa phương "YYYY-MM-DD HH:MM:SS"). */
export const isLocked = (u) => !!u?.locked_until && new Date(String(u.locked_until).replace(' ', 'T')) > new Date();

export const toOptions = (map) => Object.entries(map).map(([value, label]) => ({ value, label }));

/** Tải dữ liệu có trạng thái; bỏ kết quả cũ khi gọi chồng. */
export function useLoader(fetcher) {
  const data = shallowRef(null);
  const loading = ref(false);
  const error = ref(null);
  let seq = 0;

  async function load() {
    const mine = ++seq;
    loading.value = true;
    error.value = null;
    try {
      const out = await fetcher();
      if (mine === seq) data.value = out;
    } catch (e) {
      if (mine === seq) {
        data.value = null;
        error.value = e;
      }
    } finally {
      if (mine === seq) loading.value = false;
    }
  }

  const state = computed(() => {
    if (error.value) return error.value.status === 403 ? 'forbidden' : 'error';
    // Giữ nội dung cũ khi tải lại để hộp thoại trong vùng này không bị gỡ.
    if (data.value === null) return 'loading';
    return 'ready';
  });
  const message = computed(() => error.value?.message || '');

  return reactive({ data, loading, error, state, message, load });
}

/** Chạy thao tác ghi: cờ bận, thông báo lỗi/thành công. Trả true khi thành công. */
export function useAction() {
  const toast = useToastStore();
  const busy = ref(false);

  async function run(fn, okMsg = '') {
    if (busy.value) return false;
    busy.value = true;
    try {
      await fn();
      if (okMsg) toast.push(okMsg, 'ok');
      return true;
    } catch (e) {
      toast.push(e?.message || 'Thao tác thất bại', 'danger');
      return false;
    } finally {
      busy.value = false;
    }
  }

  return { busy, run, toast };
}

/**
 * Khóa tài khoản qua hộp xác nhận. Máy chủ báo còn việc chưa bàn giao (nghỉ việc) thì hỏi lại lần nữa
 * trước khi khóa khẩn cấp. Trả `false` để hộp xác nhận ở lại với câu hỏi mới.
 */
export async function lockAccount(confirm, lock, done, toast) {
  try {
    await lock(false);
  } catch (e) {
    if (e?.data?.details?.code !== 'HANDOVER_PENDING') {
      toast.push(e?.message || 'Thao tác thất bại', 'danger');
      return false;
    }
    confirm.ask({
      title: 'Còn việc chưa bàn giao',
      message: `${e.message}. Nên bàn giao ở Hồ sơ nhân sự trước. Vẫn khóa ngay (ví dụ vì an toàn)?`,
      okText: 'Vẫn khóa',
      action: async () => {
        try { await lock(true); done(); return true; } catch (err) { toast.push(err?.message || 'Thao tác thất bại', 'danger'); return false; }
      }
    });
    return false;
  }
  done();
  return true;
}

/** Hộp xác nhận dùng với ConfirmModal. */
export function useConfirm() {
  const state = reactive({ open: false, title: '', message: '', okText: 'Xác nhận', danger: true, reasonMode: 'none', reasonLabel: '', loading: false });
  let handler = null;

  function ask(opts) {
    handler = opts.action;
    Object.assign(state, {
      open: true,
      title: opts.title,
      message: opts.message || '',
      okText: opts.okText || 'Xác nhận',
      danger: opts.danger !== false,
      reasonMode: opts.reasonMode || 'none',
      reasonLabel: opts.reasonLabel || 'Ghi chú',
      loading: false
    });
  }
  function close() {
    state.open = false;
    handler = null;
  }
  async function confirm(reason) {
    if (!handler || state.loading) return;
    state.loading = true;
    const done = await handler(reason);
    state.loading = false;
    if (done !== false) close();
  }

  return { state, ask, close, confirm };
}

export const listOf = (v) => (Array.isArray(v) ? v : []);

/** Dòng cho SecretModal: liên kết đặt mật khẩu, mã đặt ở phần # nên không lên nhật ký máy chủ. */
export const linkItems = (links) => (Array.isArray(links) ? links : []).map((l) => ({
  label: `${l.full_name} (@${l.username})`,
  value: `${window.location.origin}${import.meta.env.BASE_URL}#/reset-password?token=${l.token}`
}));
export const LINK_TITLE = 'Liên kết đặt mật khẩu (dùng một lần, hạn 24 giờ)';
