<template>
  <header class="page-head">
    <div class="page-head-main">
      <div class="page-title-row">
        <h1>{{ title }}</h1>
        <StatusChip v-if="badge" tone="accent">{{ badge }}</StatusChip>
      </div>
      <p v-if="subtitle" class="page-sub">{{ subtitle }}</p>
    </div>
    <div v-if="$slots.actions" class="page-actions">
      <slot name="actions" />
    </div>
  </header>
</template>

<script setup>
import StatusChip from './StatusChip.vue';

defineProps({
  title: { type: String, required: true },
  subtitle: { type: String, default: '' },
  badge: { type: String, default: '' }
});
</script>

<style scoped>
.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}
.page-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.page-title-row h1 {
  font-size: 20px;
  font-weight: 700;
  color: var(--ink);
}
.page-sub {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--ink-soft);
}
.page-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
</style>
