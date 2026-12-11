<template>
  <div>
    <PageHeader :title="title" :subtitle="subtitle" :badge="moduleId" />
    <EmptyState
      :icon="icon"
      :title="`Phân hệ ${title} đang được chuyển sang Vue 3 ở đợt kế tiếp`"
      description="Theo lộ trình tại GIAO-ANTIGRAVITY-FRONTEND.md, đợt 1 ưu tiên hoàn thiện kiến trúc chung cùng hai module mẫu Nghỉ phép và Chấm công trước khi nhân ra toàn bộ 29 phân hệ."
    >
      <template #action>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
          <RouterLink to="/timeoff" class="link-btn">Xem mẫu Nghỉ phép</RouterLink>
          <RouterLink to="/attendance" class="link-btn">Xem mẫu Chấm công</RouterLink>
          <a href="/app" class="link-btn sec">Mở ở bản /app</a>
        </div>
      </template>
    </EmptyState>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import PageHeader from '@/components/ui/PageHeader.vue';
import EmptyState from '@/components/ui/EmptyState.vue';

const route = useRoute();
const title = computed(() => route.meta?.title || 'Phân hệ');
const subtitle = computed(() => route.meta?.subtitle || '');
const moduleId = computed(() => route.meta?.moduleId || 'module');
const icon = computed(() => route.meta?.icon || 'grid');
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
}
.link-btn.sec {
  background: var(--surface);
  color: var(--accent-strong);
  border: 1px solid var(--border-strong);
}
</style>
