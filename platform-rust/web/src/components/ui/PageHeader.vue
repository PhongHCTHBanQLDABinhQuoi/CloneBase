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
  margin-bottom: 18px;
}
.page-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.page-title-row h1 {
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--ink);
}
.page-sub {
  margin: 5px 0 0;
  font-size: 13.5px;
  color: var(--ink-soft);
}
.page-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
@media (max-width: 640px) {
  .page-head {
    gap: 10px;
    margin-bottom: 14px;
  }
  .page-title-row h1 {
    font-size: 19px;
    overflow-wrap: anywhere;
  }
  .page-actions {
    width: 100%;
  }
}
</style>
