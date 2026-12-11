<template>
  <div class="stat-tile">
    <div class="stat-top">
      <span class="stat-label">{{ label }}</span>
      <span v-if="icon" :class="['stat-ic', tone]">
        <AppIcon :name="icon" :size="16" />
      </span>
    </div>
    <div class="stat-val tabular">{{ value }}</div>
    <div v-if="hint" class="stat-hint">{{ hint }}</div>
  </div>
</template>

<script setup>
import AppIcon from './AppIcon.vue';

defineProps({
  label: { type: String, required: true },
  value: { type: [String, Number], required: true },
  hint: { type: String, default: '' },
  icon: { type: String, default: '' },
  tone: { type: String, default: 'accent' } // accent | ok | warn | danger | info
});
</script>

<style scoped>
.stat-tile {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--r);
  box-shadow: var(--sh-1);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.stat-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.stat-label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-soft);
}
.stat-ic {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  display: grid;
  place-items: center;
}
.stat-ic.accent { background: var(--accent-soft); color: var(--accent); }
.stat-ic.ok { background: var(--ok-soft); color: var(--ok); }
.stat-ic.warn { background: var(--warn-soft); color: var(--warn); }
.stat-ic.danger { background: var(--danger-soft); color: var(--danger); }
.stat-ic.info { background: var(--info-soft); color: var(--info); }
.stat-val {
  font-size: 22px;
  font-weight: 700;
  color: var(--ink);
  line-height: 1.2;
}
.stat-hint {
  font-size: 12px;
  color: var(--ink-faint);
}
</style>
