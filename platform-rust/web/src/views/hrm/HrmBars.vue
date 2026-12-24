<template>
  <section class="hb">
    <h4>{{ title }}</h4>
    <p v-if="!items?.length" class="faint">Chưa có dữ liệu.</p>
    <div v-for="it in items" :key="it.label" class="hb-row">
      <span class="hb-label">{{ it.label }}</span>
      <span class="hb-track"><span class="hb-fill" :style="{ width: `${(it.value / max) * 100}%` }" /></span>
      <span class="tabular">{{ it.value }}</span>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue';

const props = defineProps({ title: { type: String, required: true }, items: { type: Array, default: () => [] } });
const max = computed(() => Math.max(1, ...(props.items || []).map((x) => x.value)));
</script>

<style scoped>
.hb { border: 1px solid var(--border); border-radius: var(--r); background: var(--surface); padding: 12px; }
.hb h4 { font-size: 13px; margin-bottom: 8px; }
.hb-row { display: grid; grid-template-columns: minmax(0, 1.3fr) 1fr auto; gap: 8px; align-items: center; font-size: 12.5px; padding: 2px 0; }
.hb-label { overflow-wrap: anywhere; }
.hb-track { height: 6px; background: var(--surface-3); border-radius: var(--r-pill); overflow: hidden; }
.hb-fill { display: block; height: 100%; background: var(--accent); }
</style>
