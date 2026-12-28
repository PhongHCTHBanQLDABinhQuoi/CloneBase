import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { api } from '@/api/client';

/** Thông tin đơn vị cho trang đăng nhập và thanh bên — GET /api/meta (công khai). */
export const useMetaStore = defineStore('meta', () => {
  const data = ref(null);
  let inflight = null;

  async function load(force = false) {
    if (data.value && !force) return;
    if (!inflight) {
      inflight = api
        .get('/api/meta')
        .then((r) => { data.value = r; })
        .catch(() => { /* giữ giá trị mặc định */ })
        .finally(() => { inflight = null; });
    }
    await inflight;
  }

  return {
    load,
    loaded: computed(() => !!data.value),
    appName: computed(() => data.value?.appName || 'Hệ thống Quản trị – Điều hành'),
    orgName: computed(() => data.value?.orgName || ''),
    orgShort: computed(() => data.value?.orgShort || ''),
    parentOrg: computed(() => data.value?.parentOrg || ''),
    logoUrl: computed(() => data.value?.logoUrl || null),
    mailEnabled: computed(() => !!data.value?.mailEnabled)
  };
});
