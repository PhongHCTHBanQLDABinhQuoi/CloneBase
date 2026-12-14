<template>
  <nav class="subnav" role="tablist" :aria-label="ariaLabel">
    <button
      v-for="tab in tabs"
      :key="tab.key"
      type="button"
      role="tab"
      :aria-selected="modelValue === tab.key"
      :class="['subnav-btn', { active: modelValue === tab.key }]"
      @click="$emit('update:modelValue', tab.key)"
    >
      <span>{{ tab.label }}</span>
      <span v-if="tab.count !== undefined && tab.count !== null && Number(tab.count) > 0" class="subnav-count tabular">
        {{ tab.count }}
      </span>
    </button>
  </nav>
</template>

<script setup>
defineProps({
  tabs: { type: Array, required: true }, // [{ key, label, count? }]
  modelValue: { type: String, required: true },
  ariaLabel: { type: String, default: 'Điều hướng phụ' }
});

defineEmits(['update:modelValue']);
</script>

<style scoped>
.subnav {
  display: flex;
  align-items: center;
  gap: 4px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 18px;
  overflow-x: auto;
}
.subnav-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  min-height: 42px;
  background: transparent;
  border: 0;
  border-bottom: 2px solid transparent;
  color: var(--ink-soft);
  font-weight: 600;
  font-size: 13.5px;
  cursor: pointer;
  white-space: nowrap;
  transition: color var(--t-fast), border-color var(--t-fast), background var(--t-fast);
  border-radius: var(--r-xs) var(--r-xs) 0 0;
}
.subnav-btn:hover {
  color: var(--ink);
  background: var(--surface-3);
}
.subnav-btn.active {
  color: var(--accent-strong);
  border-bottom-color: var(--accent);
}
.subnav-count {
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: var(--r-pill);
  background: var(--surface-3);
  color: var(--ink-soft);
  font-size: 11px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.subnav-btn.active .subnav-count {
  background: var(--accent-soft);
  color: var(--accent-strong);
}
@media (max-width: 768px) {
  .subnav-btn {
    min-height: 44px;
  }
}
</style>
