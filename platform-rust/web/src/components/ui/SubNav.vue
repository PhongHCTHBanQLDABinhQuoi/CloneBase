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
      <span v-if="tab.count !== undefined && tab.count !== null && Number(tab.count) > 0" class="subnav-count">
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
  gap: 6px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 16px;
  overflow-x: auto;
}
.subnav-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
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
  transition: color 0.14s, border-color 0.14s;
}
.subnav-btn:hover {
  color: var(--ink);
}
.subnav-btn.active {
  color: var(--accent-strong);
  border-bottom-color: var(--accent);
}
.subnav-count {
  min-width: 18px;
  height: 18px;
  padding: 0 6px;
  border-radius: var(--r-pill);
  background: var(--accent-soft);
  color: var(--accent-strong);
  font-size: 11px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
@media (max-width: 768px) {
  .subnav-btn {
    min-height: 44px;
  }
}
</style>
