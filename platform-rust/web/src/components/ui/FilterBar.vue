<template>
  <div class="filter-bar">
    <div v-if="searchable" class="filter-search">
      <AppIcon name="search" :size="15" />
      <InputText
        :model-value="modelValue"
        type="search"
        :placeholder="placeholder"
        :aria-label="placeholder"
        fluid
        class="filter-input"
        @update:model-value="$emit('update:modelValue', $event ?? '')"
      />
    </div>
    <div class="filter-tools">
      <slot />
    </div>
  </div>
</template>

<script setup>
import InputText from 'primevue/inputtext';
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
  flex: 1 1 250px;
  max-width: 360px;
}
.filter-search svg {
  position: absolute;
  left: 12px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--ink-faint);
  pointer-events: none;
  z-index: 1;
}
.filter-search :deep(.filter-input) {
  padding-left: 36px;
  min-height: 38px;
}
.filter-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
@media (max-width: 768px) {
  .filter-search {
    max-width: none;
    flex-basis: 100%;
  }
  .filter-search :deep(.filter-input) {
    min-height: 44px;
  }
}
</style>
