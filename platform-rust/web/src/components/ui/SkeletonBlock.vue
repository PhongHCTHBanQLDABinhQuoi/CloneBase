<template>
  <div class="skel-stack" aria-busy="true" aria-label="Đang tải dữ liệu">
    <div v-for="n in count" :key="n" class="skel-item">
      <Skeleton width="100%" :height="`${height}px`" borderRadius="10px" />
    </div>
  </div>
</template>

<script setup>
import Skeleton from 'primevue/skeleton';

defineProps({
  count: { type: Number, default: 3 },
  height: { type: Number, default: 64 }
});
</script>

<style scoped>
.skel-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.skel-item {
  border: 1px solid var(--border);
  border-radius: var(--r);
  overflow: hidden;
  background: var(--surface);
}
</style>
