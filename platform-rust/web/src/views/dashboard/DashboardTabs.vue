<template>
  <nav class="db-tabs no-print">
    <RouterLink v-if="canMain" to="/dashboard?main=1" :class="['db-tab', { active: active === 'main' }]">Bảng điều hành chung</RouterLink>
    <RouterLink to="/dashboard/boards" :class="['db-tab', { active: active === 'boards' }]">
      Bảng tùy chỉnh<template v-if="count !== null"> ({{ count }})</template>
    </RouterLink>
  </nav>
</template>

<script setup>
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { useAuthStore } from '@/stores/auth';

defineProps({
  active: { type: String, default: 'main' },
  count: { type: Number, default: null }
});
const auth = useAuthStore();
// Khớp `can_dash` của máy chủ: chỉ xét hai quyền này, không xét cờ quản trị.
const canMain = computed(() => auth.hasPerm('dashboard.view') || auth.hasPerm('dashboard.view_all'));
</script>

<style scoped>
.db-tabs { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 14px; border-bottom: 1px solid var(--border); padding-bottom: 10px; }
.db-tab { padding: 6px 14px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--surface); color: var(--ink-soft); font-size: 13px; font-weight: 600; }
.db-tab.active { background: var(--accent); border-color: var(--accent); color: #fff; }
</style>
