import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { api, setUnauthorizedHandler, setSamplePreview } from '@/api/client';

export const useAuthStore = defineStore('auth', () => {
  const user = ref(null);
  const booting = ref(true);
  const previewMode = ref(false);

  const isAuthenticated = computed(() => !!user.value);

  setUnauthorizedHandler(() => {
    if (!previewMode.value) {
      user.value = null;
    }
  });

  function isSamplePreviewRequested() {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('preview') === 'sample';
  }

  async function checkSession() {
    booting.value = true;
    try {
      if (isSamplePreviewRequested()) {
        // Kết thúc phiên thật TRƯỚC khi vào chế độ xem mẫu: nếu không, cookie phiên vẫn
        // còn và dữ liệu thật sẽ hiện ra dưới dải báo "dữ liệu giả lập".
        try {
          await api.post('/api/auth/logout');
        } catch {
          // Không có phiên nào để kết thúc — bỏ qua
        }
        previewMode.value = true;
        setSamplePreview(true);
        user.value = {
          id: 0,
          username: 'demo_preview',
          full_name: 'Chế độ xem mẫu',
          title: 'Không kết nối backend',
          is_admin: false
        };
        return true;
      }
      previewMode.value = false;
      setSamplePreview(false);
      const me = await api.get('/api/auth/me');
      user.value = me;
      return true;
    } catch {
      user.value = null;
      return false;
    } finally {
      booting.value = false;
    }
  }

  /**
   * Bước 1. Tài khoản bật xác thực hai lớp nhận `{ twofa_required, challenge }` — CHƯA có phiên, chưa đặt `user`;
   * màn đăng nhập phải gọi tiếp `verifyTwoFactor`.
   */
  async function login(username, password) {
    const me = await api.post('/api/auth/login', { username, password });
    previewMode.value = false;
    setSamplePreview(false);
    if (me && me.twofa_required) return me;
    user.value = me;
    return me;
  }

  /** Bước 2: mã 6 số trong ứng dụng xác thực hoặc mã dự phòng. Thành công thì nạp lại người dùng từ phiên mới. */
  async function verifyTwoFactor(challenge, code) {
    const out = await api.post('/api/auth/login/2fa', { challenge, code });
    const me = await api.get('/api/auth/me');
    previewMode.value = false;
    setSamplePreview(false);
    user.value = me;
    return { me, backupRemaining: out?.backup_remaining };
  }

  /** Đổi mật khẩu (bắt buộc ở lần đăng nhập đầu); xong thì nạp lại người dùng để bỏ cờ `must_change_password`. */
  async function changePassword(oldPassword, newPassword) {
    await api.post('/api/auth/change-password', { old_password: oldPassword, new_password: newPassword });
    user.value = await api.get('/api/auth/me');
    return user.value;
  }

  async function logout() {
    if (!previewMode.value) {
      try {
        await api.post('/api/auth/logout');
      } catch {
        // Bỏ qua lỗi mạng khi kết thúc phiên cục bộ
      }
    }
    previewMode.value = false;
    setSamplePreview(false);
    user.value = null;
  }

  function hasPerm(code) {
    if (previewMode.value) return true;
    const perms = user.value?.perms;
    if (!Array.isArray(perms)) return false;
    return perms.includes('*') || perms.includes(code);
  }

  return {
    user,
    booting,
    previewMode,
    isAuthenticated,
    hasPerm,
    checkSession,
    login,
    verifyTwoFactor,
    changePassword,
    logout
  };
});
