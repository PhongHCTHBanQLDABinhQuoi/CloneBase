<template>
  <div class="skel-stack" aria-busy="true" aria-label="Đang tải dữ liệu">
    <div v-for="n in count" :key="n" class="skel-card" :style="{ height: `${height}px` }" />
  </div>
</template>

<script setup>
defineProps({
  count: { type: Number, default: 3 },
  height: { type: Number, default: 76 }
});
</script>

<style scoped>
.skel-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.skel-card {
  border-radius: var(--r);
  background: linear-gradient(100deg, var(--surface-3) 30%, var(--surface) 50%, var(--surface-3) 70%);
  background-size: 200% 100%;
  animation: skel-shimmer 1.2s infinite;
  border: 1px solid var(--border);
}
@keyframes skel-shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}
@media (prefers-reduced-motion: reduce) {
  .skel-card { animation: none; }
}
</style>
