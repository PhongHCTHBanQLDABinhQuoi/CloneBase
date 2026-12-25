<template>
  <div class="stat-tile">
    <div class="stat-top">
      <span class="stat-label">{{ label }}</span>
      <span v-if="icon" :class="['stat-ic', tone]">
        <AppIcon :name="icon" :size="15" />
      </span>
    </div>
    <div :class="['stat-val', 'tabular', tone]">{{ value }}</div>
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
  border-radius: var(--r-lg);
  box-shadow: var(--sh-1);
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  transition: border-color var(--t-fast), box-shadow var(--t-fast), transform var(--t-fast);
}
.stat-tile:hover {
  border-color: var(--border-strong);
  box-shadow: var(--sh-2);
  transform: translateY(-1px);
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
  width: 30px;
  height: 30px;
  border-radius: var(--r-sm);
  display: grid;
  place-items: center;
  border: 1px solid transparent;
}
.stat-ic.accent { background: var(--accent-soft); color: var(--accent-strong); border-color: rgba(3, 105, 161, 0.16); }
.stat-ic.ok { background: var(--ok-soft); color: var(--ok); border-color: var(--ok-border); }
.stat-ic.warn { background: var(--warn-soft); color: var(--warn); border-color: var(--warn-border); }
.stat-ic.danger { background: var(--danger-soft); color: var(--danger); border-color: var(--danger-border); }
.stat-ic.info { background: var(--info-soft); color: var(--info); border-color: var(--info-border); }
.stat-val {
  font-size: 24px;
  font-weight: 700;
  letter-spacing: -0.025em;
  color: var(--ink);
  line-height: 1.15;
}
.stat-val.ok, .stat-val.done { color: var(--ok); }
.stat-val.warn, .stat-val.review { color: var(--warn); }
.stat-val.danger { color: var(--danger); }
.stat-val.info { color: var(--info); }
.stat-hint {
  font-size: 12px;
  color: var(--ink-faint);
}
</style>
