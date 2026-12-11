<template>
  <div class="empty-box">
    <div class="empty-badge">
      <AppIcon :name="icon" :size="26" stroke-width="1.7" />
    </div>
    <div class="empty-title">{{ title }}</div>
    <p v-if="description" class="empty-desc">{{ description }}</p>
    <div v-if="$slots.action" class="empty-act">
      <slot name="action" />
    </div>
  </div>
</template>

<script setup>
import AppIcon from './AppIcon.vue';

defineProps({
  icon: { type: String, default: 'inbox' },
  title: { type: String, required: true },
  description: { type: String, default: '' }
});
</script>

<style scoped>
.empty-box {
  background: var(--surface);
  border: 1px dashed var(--border-strong);
  border-radius: var(--r-lg);
  padding: 48px 24px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}
.empty-badge {
  width: 54px;
  height: 54px;
  border-radius: 14px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  color: var(--ink-faint);
  display: grid;
  place-items: center;
  margin-bottom: 6px;
}
.empty-title {
  font-weight: 700;
  font-size: 15.5px;
  color: var(--ink);
}
.empty-desc {
  margin: 0;
  color: var(--ink-soft);
  font-size: 13.5px;
  max-width: 440px;
}
.empty-act {
  margin-top: 12px;
}
</style>
