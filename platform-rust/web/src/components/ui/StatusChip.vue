<template>
  <span :class="['chip', tone]">
    <AppIcon v-if="icon" :name="icon" :size="13" />
    <slot />
  </span>
</template>

<script setup>
import AppIcon from './AppIcon.vue';

defineProps({
  tone: { type: String, default: 'todo' }, // todo | doing | review | done | cancelled | danger | accent | purple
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
  padding: 3px 10px;
  border-radius: var(--r-pill);
  background: var(--surface-3);
  color: var(--ink-soft);
  white-space: nowrap;
}
.chip.doing { background: var(--info-soft); color: var(--info); }
.chip.review { background: var(--warn-soft); color: var(--warn); }
.chip.done { background: var(--ok-soft); color: var(--ok); }
.chip.cancelled,
.chip.danger { background: var(--danger-soft); color: var(--danger); }
.chip.accent { background: var(--accent-soft); color: var(--accent-strong); }
.chip.purple { background: var(--purple-soft); color: var(--purple); }
</style>
