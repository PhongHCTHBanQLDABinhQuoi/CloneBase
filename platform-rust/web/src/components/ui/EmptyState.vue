<template>
  <div class="empty-box">
    <span class="empty-ic">
      <AppIcon :name="icon" :size="36" stroke-width="1.6" />
    </span>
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
  border-radius: var(--r);
  padding: 44px 20px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}
.empty-ic {
  color: var(--ink-faint);
  margin-bottom: 4px;
}
.empty-title {
  font-weight: 700;
  font-size: 15px;
  color: var(--ink);
}
.empty-desc {
  margin: 0;
  color: var(--ink-soft);
  font-size: 13.5px;
  max-width: 420px;
}
.empty-act {
  margin-top: 10px;
}
</style>
