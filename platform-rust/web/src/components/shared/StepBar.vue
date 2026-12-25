<template>
  <div class="sb-bar" role="list" aria-label="Tiến trình các bước">
    <div
      v-for="(step, idx) in steps"
      :key="step.key || idx"
      role="listitem"
      :class="['sb-step', step.state || 'todo']"
    >
      <div class="sb-track">
        <span class="sb-node">
          <AppIcon v-if="step.state === 'done'" name="check" :size="12" />
          <AppIcon v-else-if="step.state === 'danger'" name="x" :size="12" />
          <template v-else>{{ idx + 1 }}</template>
        </span>
        <span v-if="idx < steps.length - 1" class="sb-line" />
      </div>
      <div class="sb-label">
        <div class="sb-name">{{ step.label }}</div>
        <div v-if="step.sub" class="sb-sub">{{ step.sub }}</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import AppIcon from '@/components/ui/AppIcon.vue';

defineProps({
  steps: { type: Array, default: () => [] } // [{ key, label, sub?, state: 'done'|'active'|'danger'|'skipped'|'todo' }]
});
</script>

<style scoped>
.sb-bar {
  display: flex;
  align-items: flex-start;
  gap: 0;
  overflow-x: auto;
  padding: 6px 2px;
}
.sb-step {
  flex: 1 1 0;
  min-width: 110px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.sb-track {
  display: flex;
  align-items: center;
}
.sb-node {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 11.5px;
  font-weight: 700;
  flex-shrink: 0;
  background: var(--surface-3);
  border: 1.5px solid var(--border-strong);
  color: var(--ink-faint);
}
.sb-line {
  flex: 1;
  height: 2px;
  background: var(--border);
  margin: 0 6px;
}
.sb-step.done .sb-node {
  background: var(--ok);
  border-color: var(--ok);
  color: #fff;
}
.sb-step.done .sb-line {
  background: var(--ok);
}
.sb-step.active .sb-node {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
  box-shadow: var(--focus-ring);
}
.sb-step.danger .sb-node {
  background: var(--danger);
  border-color: var(--danger);
  color: #fff;
}
.sb-step.skipped .sb-node {
  border-style: dashed;
  opacity: 0.6;
}
.sb-label {
  padding-right: 10px;
}
.sb-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-soft);
  line-height: 1.3;
}
.sb-step.active .sb-name {
  color: var(--accent-strong);
}
.sb-step.done .sb-name {
  color: var(--ink);
}
.sb-step.danger .sb-name {
  color: var(--danger);
}
.sb-step.skipped .sb-name {
  text-decoration: line-through;
  opacity: 0.65;
}
.sb-sub {
  font-size: 11px;
  color: var(--ink-faint);
  margin-top: 2px;
}
</style>
