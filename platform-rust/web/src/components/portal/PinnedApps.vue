<template>
  <nav v-if="pinned.length || showEmpty" class="pa" aria-label="Ứng dụng đã ghim">
    <RouterLink v-for="a in pinned" :key="a.module" :to="a.path" class="pa-app">
      <AppIcon :name="a.icon" :size="18" />
      <span>{{ a.label }}</span>
    </RouterLink>
    <RouterLink :to="{ path: '/portal', query: { tab: 'apps' } }" class="pa-app pa-manage">
      <AppIcon name="grid" :size="18" />
      <span>{{ pinned.length ? 'Tất cả ứng dụng' : 'Ghim ứng dụng hay dùng' }}</span>
    </RouterLink>
  </nav>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { portalApi } from '@/api/portal';
import AppIcon from '@/components/ui/AppIcon.vue';

const props = defineProps({ items: { type: Array, default: null }, showEmpty: { type: Boolean, default: true } });
const pinned = ref(props.items || []);

onMounted(async () => {
  try {
    pinned.value = (await portalApi.apps())?.pinned || [];
  } catch {
    // Dải lối tắt là phần phụ: không tải được thì ẩn, trang vẫn dùng bình thường.
    pinned.value = [];
  }
});
</script>

<style scoped>
.pa { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
.pa-app { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; padding: 8px 14px; border: 1px solid var(--border); border-radius: var(--r); background: var(--surface); box-shadow: var(--sh-1); font-size: 13px; font-weight: 600; color: var(--ink); }
.pa-app:hover { border-color: var(--accent); color: var(--accent-strong); background: var(--accent-soft); }
.pa-manage { border-style: dashed; color: var(--ink-soft); }
</style>
