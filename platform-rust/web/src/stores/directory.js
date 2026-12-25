import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { api } from '@/api/client';

export const useDirectoryStore = defineStore('directory', () => {
  const users = ref([]);
  const depts = ref([]);
  const positions = ref([]);
  const loaded = ref(false);
  const loading = ref(false);
  let inflight = null;

  const userMap = computed(() => {
    const m = new Map();
    for (const u of users.value) m.set(Number(u.id), u);
    return m;
  });

  const deptMap = computed(() => {
    const m = new Map();
    for (const d of depts.value) m.set(Number(d.id), d);
    return m;
  });

  const activeUsers = computed(() =>
    users.value.filter((u) => (u.status === undefined || u.status === 'active') && u.username !== 'admin')
  );

  async function load(force = false) {
    if (loaded.value && !force) return;
    if (inflight && !force) return inflight;
    loading.value = true;
    inflight = (async () => {
      try {
        const [u, d, p] = await Promise.allSettled([
          api.get('/api/directory/users', { query: { all: '1' } }),
          api.get('/api/directory/departments'),
          api.get('/api/directory/positions')
        ]);
        if (u.status === 'fulfilled' && Array.isArray(u.value)) users.value = u.value;
        if (d.status === 'fulfilled' && Array.isArray(d.value)) depts.value = d.value;
        if (p.status === 'fulfilled' && Array.isArray(p.value)) positions.value = p.value;
        loaded.value = u.status === 'fulfilled' || d.status === 'fulfilled';
      } finally {
        loading.value = false;
        inflight = null;
      }
    })();
    return inflight;
  }

  function reset() {
    users.value = [];
    depts.value = [];
    positions.value = [];
    loaded.value = false;
  }

  function user(id) {
    if (id === null || id === undefined || id === '') return null;
    return userMap.value.get(Number(id)) || null;
  }

  function dept(id) {
    if (id === null || id === undefined || id === '') return null;
    return deptMap.value.get(Number(id)) || null;
  }

  function userName(id, fallback = '—') {
    if (!id) return fallback;
    const u = user(id);
    return u?.full_name || u?.username || `#${id}`;
  }

  function deptName(id, fallback = '—') {
    if (!id) return fallback;
    return dept(id)?.name || `#${id}`;
  }

  function managedDeptIds(userId) {
    const uid = Number(userId);
    if (!uid) return [];
    return depts.value
      .filter((d) => Number(d.head_user_id) === uid || Number(d.leader_user_id) === uid)
      .map((d) => Number(d.id));
  }

  function directReports(userId) {
    const uid = Number(userId);
    if (!uid) return [];
    return activeUsers.value.filter((u) => Number(u.manager_id) === uid);
  }

  return {
    users,
    depts,
    positions,
    loaded,
    loading,
    activeUsers,
    load,
    reset,
    user,
    dept,
    userName,
    deptName,
    managedDeptIds,
    directReports
  };
});
