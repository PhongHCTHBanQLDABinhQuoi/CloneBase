<template>
  <div>
    <PageHeader :title="title" :subtitle="subtitle" :badge="moduleId" />
    <EmptyState
      :icon="icon"
      :title="`Phân hệ ${title} đang chờ triển khai đồng loạt sau bước duyệt mẫu`"
      description="Theo lộ trình Phase 2 trong GIAO-ANTIGRAVITY-UI-DEP.md, sau khi HCTH duyệt giao diện mẫu Nghỉ phép và Chấm công trên nền Naive UI (MIT), hệ thống sẽ nhân bản sang toàn bộ 29 phân hệ."
    >
      <template #action>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
          <RouterLink :to="sampleTarget('/timeoff')" class="link-btn">Xem mẫu Nghỉ phép</RouterLink>
          <RouterLink :to="sampleTarget('/attendance')" class="link-btn">Xem mẫu Chấm công</RouterLink>
          <a href="/app" class="link-btn sec">Mở ở bản /app</a>
        </div>
      </template>
    </EmptyState>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import PageHeader from '@/components/ui/PageHeader.vue';
import EmptyState from '@/components/ui/EmptyState.vue';

const route = useRoute();
const auth = useAuthStore();

const title = computed(() => route.meta?.title || 'Phân hệ');
const subtitle = computed(() => route.meta?.subtitle || '');
const moduleId = computed(() => route.meta?.moduleId || 'module');
const icon = computed(() => route.meta?.icon || 'grid');

function sampleTarget(path) {
  return auth.previewMode ? { path, query: { preview: 'sample' } } : path;
}
</script>

<style scoped>
.link-btn {
  display: inline-flex;
  align-items: center;
  min-height: 36px;
  padding: 0 14px;
  border-radius: var(--r-sm);
  background: var(--accent);
  color: #ffffff;
  font-weight: 600;
  font-size: 13.5px;
  transition: background var(--t-fast);
}
.link-btn:hover {
  background: var(--accent-hover);
}
.link-btn.sec {
  background: var(--surface);
  color: var(--ink);
  border: 1px solid var(--border-strong);
}
.link-btn.sec:hover {
  background: var(--surface-3);
}
</style>
