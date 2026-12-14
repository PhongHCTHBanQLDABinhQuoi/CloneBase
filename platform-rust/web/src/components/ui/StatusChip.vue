<template>
  <span :class="['chip', tone]">
    <AppIcon v-if="icon" :name="icon" :size="12" />
    <slot />
  </span>
</template>

<script setup>
import AppIcon from './AppIcon.vue';

defineProps({
  tone: { type: String, default: 'todo' }, // todo | doing | review | done | cancelled | danger | accent | info
  icon: { type: String, default: '' }
});
</script>

<style scoped>
.chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
  padding: 3px 10px;
  border-radius: var(--r-pill);
  background: var(--surface-3);
  border: 1px solid var(--border);
  color: var(--ink-soft);
  white-space: nowrap;
}
.chip.doing,
.chip.info {
  background: var(--info-soft);
  border-color: var(--info-border);
  color: var(--info);
}
.chip.review {
  background: var(--warn-soft);
  border-color: var(--warn-border);
  color: var(--warn);
}
.chip.done {
  background: var(--ok-soft);
  border-color: var(--ok-border);
  color: var(--ok);
}
.chip.cancelled,
.chip.danger {
  background: var(--danger-soft);
  border-color: var(--danger-border);
  color: var(--danger);
}
.chip.accent {
  background: var(--accent-soft);
  border-color: rgba(3, 105, 161, 0.25);
  color: var(--accent-strong);
}
</style>
