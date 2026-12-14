import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { api, setUnauthorizedHandler } from '@/api/client';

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
        previewMode.value = true;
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

  async function login(username, password) {
    const me = await api.post('/api/auth/login', { username, password });
    previewMode.value = false;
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
    logout
  };
});
