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
  placeholder: { type: String, default: 'Chọn người...' },
  excludeIds: { type: Array, default: () => [] },
  onlyIds: { type: Array, default: null },
  departmentId: { type: [Number, String], default: null },
  includeInactive: { type: Boolean, default: false }
});

const emit = defineEmits(['update:modelValue']);
const dir = useDirectoryStore();

onMounted(() => {
  dir.load();
});

const normalizedValue = computed(() => {
  if (props.multiple) {
    return Array.isArray(props.modelValue) ? props.modelValue.map((x) => Number(x)).filter(Boolean) : [];
  }
  const n = Number(props.modelValue);
  return n > 0 ? n : null;
});

const options = computed(() => {
  const excl = new Set((props.excludeIds || []).map((x) => Number(x)));
  const only = Array.isArray(props.onlyIds) ? new Set(props.onlyIds.map((x) => Number(x))) : null;
  const dep = props.departmentId ? Number(props.departmentId) : null;
  const list = props.includeInactive ? dir.users : dir.activeUsers;

  return list
    .filter((u) => {
      const id = Number(u.id);
      if (excl.has(id)) return false;
      if (only && !only.has(id)) return false;
      if (dep && Number(u.department_id) !== dep) return false;
      return true;
    })
    .map((u) => {
      const extra = [u.position_name || u.title, u.department_name].filter(Boolean).join(' · ');
      return {
        value: Number(u.id),
        label: extra ? `${u.full_name} (${extra})` : u.full_name,
        _search: normText(`${u.full_name} ${u.username || ''} ${u.department_name || ''} ${u.title || ''}`)
      };
    });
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
