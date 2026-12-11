<template>
  <div class="skel-stack" aria-busy="true" aria-label="Đang tải dữ liệu">
    <NSkeleton
      v-for="n in count"
      :key="n"
      width="100%"
      :height="`${height}px`"
      :sharp="false"
      style="border-radius: 10px"
    />
  </div>
</template>

<script setup>
import { NSkeleton } from 'naive-ui';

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
</style>
