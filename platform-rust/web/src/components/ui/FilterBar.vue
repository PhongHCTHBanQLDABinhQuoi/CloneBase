<template>
  <div class="filter-bar">
    <div v-if="searchable" class="filter-search">
      <NInput
        :value="modelValue"
        clearable
        :placeholder="placeholder"
        :input-props="{ 'aria-label': placeholder, type: 'search' }"
        @update:value="$emit('update:modelValue', $event ?? '')"
      >
        <template #prefix>
          <AppIcon name="search" :size="15" />
        </template>
      </NInput>
    </div>
    <div class="filter-tools">
      <slot />
    </div>
  </div>
</template>

<script setup>
import { NInput } from 'naive-ui';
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
  flex: 1 1 250px;
  max-width: 360px;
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
}
</style>
