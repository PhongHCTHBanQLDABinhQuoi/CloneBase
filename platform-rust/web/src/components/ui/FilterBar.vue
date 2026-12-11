<template>
  <div class="filter-bar">
    <div v-if="searchable" class="filter-search">
      <AppIcon name="search" :size="15" />
      <input
        :value="modelValue"
        type="search"
        :placeholder="placeholder"
        :aria-label="placeholder"
        @input="$emit('update:modelValue', $event.target.value)"
      />
    </div>
    <div class="filter-tools">
      <slot />
    </div>
  </div>
</template>

<script setup>
import AppIcon from './AppIcon.vue';

defineProps({
  modelValue: { type: String, default: '' },
  placeholder: { type: String, default: 'Tìm kiếm...' },
  searchable: { type: Boolean, default: true }
});

defineEmits(['update:modelValue']);
</script>

<style scoped>
.filter-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}
.filter-search {
  position: relative;
  flex: 1 1 240px;
  max-width: 340px;
}
.filter-search svg {
  position: absolute;
  left: 11px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--ink-faint);
  pointer-events: none;
}
.filter-search input {
  width: 100%;
  padding: 8px 12px 8px 34px;
  border: 1px solid var(--border-strong);
  border-radius: var(--r-sm);
  background: var(--surface);
  min-height: 36px;
}
.filter-search input:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: var(--focus-ring);
}
.filter-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
@media (max-width: 768px) {
  .filter-search { max-width: none; }
  .filter-search input { min-height: 44px; }
}
</style>
