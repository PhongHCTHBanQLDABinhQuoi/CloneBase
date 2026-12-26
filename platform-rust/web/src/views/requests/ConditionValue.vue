<template>
  <NSelect
    v-if="type === 'checkbox'"
    :value="modelValue === true || modelValue === 'true' || modelValue === 1"
    :options="[{ value: true, label: 'Có' }, { value: false, label: 'Không' }]"
    size="small"
    class="cv"
    aria-label="Giá trị so sánh"
    @update:value="(v) => $emit('update:modelValue', v)"
  />
  <NSelect
    v-else-if="type === 'select' && op !== 'contains'"
    :value="modelValue || null"
    :options="(field?.options || []).filter(Boolean).map((o) => ({ value: o.trim(), label: o.trim() }))"
    size="small"
    class="cv"
    placeholder="Chọn giá trị"
    aria-label="Giá trị so sánh"
    @update:value="(v) => $emit('update:modelValue', v)"
  />
  <UserSelect
    v-else-if="type === 'user'"
    :model-value="modelValue"
    class="cv"
    @update:model-value="(v) => $emit('update:modelValue', v ? String(v) : '')"
  />
  <NInput
    v-else
    :value="modelValue === null || modelValue === undefined ? '' : String(modelValue)"
    size="small"
    class="cv"
    :placeholder="type === 'date' ? 'năm-tháng-ngày' : 'Giá trị'"
    aria-label="Giá trị so sánh"
    @update:value="(v) => $emit('update:modelValue', v)"
  />
</template>

<script setup>
import { computed } from 'vue';
import { NInput, NSelect } from 'naive-ui';
import UserSelect from '@/components/shared/UserSelect.vue';

// Ô nhập giá trị so sánh theo kiểu của trường được chọn trong điều kiện.
const props = defineProps({
  modelValue: { type: [String, Number, Boolean], default: '' },
  field: { type: Object, default: null },
  op: { type: String, default: '=' }
});
defineEmits(['update:modelValue']);
const type = computed(() => props.field?.type || '');
</script>

<style scoped>
.cv { width: 170px; max-width: 100%; }
</style>
