<template>
  <NAutoComplete
    :value="modelValue || ''"
    :options="filtered"
    :get-show="() => true"
    :placeholder="placeholder"
    :input-props="{ 'aria-label': placeholder }"
    @update:value="(v) => $emit('update:modelValue', v ?? '')"
  />
</template>

<script setup>
import { computed } from 'vue';
import { NAutoComplete } from 'naive-ui';

// Ô nhập tên trường có gợi ý; vẫn cho gõ tự do.
const props = defineProps({
  modelValue: { type: String, default: '' },
  suggestions: { type: Array, default: () => [] },
  placeholder: { type: String, default: 'Tên trường' }
});
defineEmits(['update:modelValue']);

const filtered = computed(() => {
  const v = String(props.modelValue || '');
  if (!v || props.suggestions.includes(v)) return props.suggestions;
  return props.suggestions.filter((s) => s.includes(v));
});
</script>
