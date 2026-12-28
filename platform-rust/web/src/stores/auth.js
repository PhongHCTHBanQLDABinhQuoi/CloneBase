import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { api, setUnauthorizedHandler, setAccountGateHandler, setSamplePreview } from '@/api/client';

/**
 * Hình dạng của `/api/auth/login` và `/api/auth/me`: bản Node trả `{ user, nav }`, còn cổng Rust
 * trước đây trả phẳng. Kho này dùng một đối tượng người dùng PHẲNG có kèm `nav` (xem
 * `components/layout/nav.js` đọc `auth.user?.nav`), nên gỡ vỏ `user` ra nếu có. Viết chịu cả hai
 * hình dạng để giao diện không phụ thuộc bên nào trả kiểu gì.
 */
function flatUser(me) {
  if (!me || !me.user) return me;
  return { ...me.user, nav: me.nav ?? me.user.nav };
}

export const useAuthStore = defineStore('auth', () => {
  const user = ref(null);
  const booting = ref(true);
  const previewMode = ref(false);

  const isAuthenticated = computed(() => !!user.value);
  // Chỉ để hiển thị màn chặn; máy chủ vẫn tự từ chối mọi chức năng.
  const mustSetup2fa = ref(false);
  const notice = ref('');

  setUnauthorizedHandler(() => {
    if (!previewMode.value) {
      if (user.value) notice.value = 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.';
      user.value = null;
      mustSetup2fa.value = false;
    }
  });

  setAccountGateHandler((code) => {
    if (!user.value || previewMode.value) return;
    if (code === 'MUST_SETUP_2FA') mustSetup2fa.value = true;
    else if (code === 'MUST_CHANGE_PASSWORD') user.value = { ...user.value, must_change_password: true };
  });

  /**
   * `/api/auth/me` của cổng Rust chưa trả cờ `must_setup_2fa`, nên hỏi `/api/me/security` (máy chủ cho phép
   * gọi cả khi đang bị chặn). Gọi TRƯỚC khi đặt `user` để giao diện không kịp dựng vỏ ứng dụng.
   * Còn nợ đổi mật khẩu thì tuyến này bị chặn — bỏ qua, sẽ hỏi lại sau khi đổi.
   */
  async function refreshSecurity(me = user.value) {
    if (!me || me.must_change_password) {
      mustSetup2fa.value = false;
      return;
    }
    try {
      const t = (await api.get('/api/me/security', { skipUnauthorized: true }))?.twofa;
      mustSetup2fa.value = !!(t?.required && !t.enabled);
    } catch (e) {
      // Không đọc được (mất kết nối…): giữ nguyên cờ; mã 403 MUST_SETUP_2FA của máy chủ sẽ bật lại màn chặn.
      if (e?.data?.details?.code === 'MUST_SETUP_2FA') mustSetup2fa.value = true;
    }
  }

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
      const me = flatUser(await api.get('/api/auth/me'));
      await refreshSecurity(me);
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
  async function login(username, password, remember = false) {
    const me = flatUser(await api.post('/api/auth/login', { username, password, remember }));
    previewMode.value = false;
    setSamplePreview(false);
    if (me && me.twofa_required) return me;
    await refreshSecurity(me);
    notice.value = '';
    user.value = me;
    return me;
  }

  /** Bước 2: mã 6 số trong ứng dụng xác thực hoặc mã dự phòng. Thành công thì nạp lại người dùng từ phiên mới. */
  async function verifyTwoFactor(challenge, code) {
    const out = await api.post('/api/auth/login/2fa', { challenge, code });
    const me = flatUser(await api.get('/api/auth/me'));
    previewMode.value = false;
    setSamplePreview(false);
    await refreshSecurity(me);
    notice.value = '';
    user.value = me;
    return { me, backupRemaining: out?.backup_remaining };
  }

  /** Đổi mật khẩu (bắt buộc ở lần đăng nhập đầu); xong thì nạp lại người dùng để bỏ cờ `must_change_password`. */
  async function changePassword(oldPassword, newPassword) {
    await api.post('/api/auth/change-password', { old_password: oldPassword, new_password: newPassword });
    const me = flatUser(await api.get('/api/auth/me'));
    await refreshSecurity(me);
    user.value = me;
    return me;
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
    mustSetup2fa.value = false;
    notice.value = '';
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
    mustSetup2fa,
    notice,
    refreshSecurity,
    hasPerm,
    checkSession,
    login,
    verifyTwoFactor,
    changePassword,
    logout
  };
});
