<template>
  <p v-if="!items.length" class="faint">Chưa có dữ liệu.</p>
  <ul v-else class="bl">
    <li v-for="(it, i) in items" :key="i">
      <span class="bl-label">{{ it.label }}</span>
      <span class="bl-track" aria-hidden="true"><span :style="{ width: `${(it.value / max) * 100}%` }" /></span>
      <span class="bl-note tabular">{{ it.note }}</span>
    </li>
  </ul>
</template>

<script setup>
import { computed } from 'vue';
const props = defineProps({ items: { type: Array, required: true } }); // [{ label, value, note }]
const max = computed(() => Math.max(1, ...props.items.map((i) => Number(i.value) || 0)));
</script>

<style scoped>
.bl { list-style: none; margin: 0; padding: 0; }
.bl li { display: grid; grid-template-columns: minmax(0, 34%) minmax(0, 1fr) auto; gap: 8px; align-items: center; padding: 3px 0; font-size: 12.5px; }
.bl-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bl-track { height: 10px; border-radius: var(--r-pill); background: var(--surface-2); overflow: hidden; }
.bl-track span { display: block; height: 100%; background: var(--accent); }
.bl-note { white-space: nowrap; color: var(--ink-faint); }
</style>
