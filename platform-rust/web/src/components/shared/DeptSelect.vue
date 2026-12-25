<template>
  <NSelect
    :value="normalizedValue"
    :options="options"
    :multiple="multiple"
    :clearable="clearable"
    :disabled="disabled"
    :loading="dir.loading"
    :placeholder="placeholder"
    filterable
    :filter="viFilter"
    :max-tag-count="multiple ? 'responsive' : undefined"
    @update:value="onUpdate"
  />
</template>

<script setup>
import { computed, onMounted } from 'vue';
import { NSelect } from 'naive-ui';
import { useDirectoryStore } from '@/stores/directory';
import { normText } from '@/utils/format';

const props = defineProps({
  modelValue: { type: [Number, String, Array], default: null },
  multiple: { type: Boolean, default: false },
  clearable: { type: Boolean, default: true },
  disabled: { type: Boolean, default: false },
  placeholder: { type: String, default: 'Chọn phòng ban...' },
  excludeIds: { type: Array, default: () => [] }
});

const emit = defineEmits(['update:modelValue']);
const dir = useDirectoryStore();

onMounted(() => {
  dir.load();
});

const normalizedValue = computed(() => {
  if (props.multiple) {
    return Array.isArray(props.modelValue) ? props.modelValue.map(Number).filter(Boolean) : [];
  }
  const n = Number(props.modelValue);
  return n > 0 ? n : null;
});

const options = computed(() => {
  const excl = new Set((props.excludeIds || []).map(Number));
  return dir.depts
    .filter((d) => !excl.has(Number(d.id)))
    .map((d) => ({
      value: Number(d.id),
      label: d.code ? `${d.name} (${d.code})` : d.name,
      _search: normText(`${d.name} ${d.code || ''}`)
    }));
});

function viFilter(pattern, option) {
  const q = normText(pattern);
  if (!q) return true;
  return (option._search || normText(option.label)).includes(q);
}

function onUpdate(val) {
  if (props.multiple) {
    emit('update:modelValue', Array.isArray(val) ? val.map(Number) : []);
  } else {
    emit('update:modelValue', val ? Number(val) : null);
  }
}
</script>
