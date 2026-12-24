<template>
  <div>
    <NSelect
      :value="modelValue"
      :options="options"
      :multiple="multiple"
      :loading="loading"
      :disabled="disabled"
      filterable
      remote
      clearable
      placeholder="Tìm bản ghi..."
      @search="search"
      @focus="search('')"
      @update:value="(v) => emit('update:modelValue', v)"
    />
    <small v-if="error" class="faint">{{ error }}</small>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { NSelect } from 'naive-ui';
import { tablesApi } from '@/api/tables';

const props = defineProps({
  tableId: { type: Number, required: true },
  modelValue: { type: [Number, Array], default: null },
  multiple: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  known: { type: Array, default: () => [] }
});
const emit = defineEmits(['update:modelValue']);

const found = ref([]);
const loading = ref(false);
const error = ref('');
const seen = new Map();
let seq = 0;

const options = computed(() => {
  const m = new Map();
  for (const l of props.known) m.set(l.id, l.hidden ? '(không có quyền xem)' : l.label || `#${l.id}`);
  const selected = Array.isArray(props.modelValue) ? props.modelValue : [props.modelValue];
  for (const id of selected) if (seen.has(id)) m.set(id, seen.get(id));
  for (const o of found.value) m.set(o.id, o.label);
  return [...m].map(([value, label]) => ({ value, label }));
});

async function search(q) {
  const n = ++seq;
  loading.value = true;
  error.value = '';
  try {
    const res = await tablesApi.options(props.tableId, q);
    if (n !== seq) return;
    found.value = res || [];
    for (const o of found.value) seen.set(o.id, o.label);
  } catch (e) {
    if (n === seq) error.value = e.message;
  } finally {
    if (n === seq) loading.value = false;
  }
}
</script>
