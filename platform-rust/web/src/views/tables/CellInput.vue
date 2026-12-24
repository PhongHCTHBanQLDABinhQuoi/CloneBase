<template>
  <NInput v-if="column.type === 'text'" :value="modelValue || ''" :disabled="disabled" :maxlength="1000" @update:value="set" />
  <NInput v-else-if="column.type === 'longtext'" type="textarea" :autosize="{ minRows: 3, maxRows: 10 }" :value="modelValue || ''" :disabled="disabled" :maxlength="20000" @update:value="set" />
  <NInput v-else-if="column.type === 'number' || column.type === 'currency'" :value="modelValue === null || modelValue === undefined ? '' : String(modelValue)" :disabled="disabled" :input-props="{ inputmode: 'decimal' }" @update:value="set">
    <template v-if="column.type === 'currency'" #suffix>{{ column.options?.unit }}</template>
  </NInput>
  <NDatePicker
    v-else-if="column.type === 'date'"
    :formatted-value="modelValue || null"
    :type="column.options?.with_time ? 'datetime' : 'date'"
    :value-format="column.options?.with_time ? 'yyyy-MM-dd HH:mm' : 'yyyy-MM-dd'"
    :format="column.options?.with_time ? 'dd/MM/yyyy HH:mm' : 'dd/MM/yyyy'"
    :disabled="disabled"
    clearable
    style="width: 100%"
    @update:formatted-value="set"
  />
  <NSelect
    v-else-if="column.type === 'select' || column.type === 'multiselect'"
    :value="column.type === 'multiselect' ? modelValue || [] : modelValue || null"
    :multiple="column.type === 'multiselect'"
    :options="(column.options?.choices || []).map((c) => ({ value: c.label, label: c.label }))"
    :disabled="disabled"
    filterable
    clearable
    @update:value="set"
  />
  <NCheckbox v-else-if="column.type === 'checkbox'" :checked="!!modelValue" :disabled="disabled" @update:checked="set">Đánh dấu</NCheckbox>
  <UserSelect v-else-if="column.type === 'user'" :model-value="modelValue" :multiple="!!column.options?.multi" :disabled="disabled" include-inactive @update:model-value="set" />
  <LinkPicker v-else-if="column.type === 'link'" :table-id="column.options.table_id" :model-value="linkValue" :multiple="!!column.options?.multi" :disabled="disabled || links.some((l) => l.hidden)" :known="links" @update:model-value="set" />
  <div v-else-if="column.type === 'file'">
    <div v-for="f in selectedFiles" :key="f.id" class="file-row">
      <a :href="`/api/files/${f.id}`">{{ f.original_name || `Tệp #${f.id}` }}</a>
      <small v-if="f.size" class="faint">{{ fmtSize(f.size) }}</small>
      <button v-if="!disabled" type="button" class="x" aria-label="Bỏ tệp" @click="removeFile(f.id)"><AppIcon name="x" :size="12" /></button>
    </div>
    <label v-if="!disabled && selectedFiles.length < maxFiles" class="pick">
      <AppIcon name="upload" :size="13" />
      <span>{{ uploading ? 'Đang tải...' : `Tải tệp lên (tối đa ${maxFiles})` }}</span>
      <input type="file" multiple hidden :disabled="uploading" @change="pick" />
    </label>
    <span v-if="disabled && !selectedFiles.length" class="faint">—</span>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { NCheckbox, NDatePicker, NInput, NSelect } from 'naive-ui';
import { api } from '@/api/client';
import { useToastStore } from '@/stores/toast';
import { fmtSize } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import LinkPicker from './LinkPicker.vue';

const props = defineProps({
  column: { type: Object, required: true },
  modelValue: { type: [String, Number, Boolean, Array], default: null },
  disabled: { type: Boolean, default: false },
  links: { type: Array, default: () => [] },
  files: { type: Array, default: () => [] }
});
const emit = defineEmits(['update:modelValue', 'uploading']);
const toast = useToastStore();
const uploaded = ref([]);
const uploading = ref(false);

const set = (v) => emit('update:modelValue', v);
const linkValue = computed(() => {
  const list = Array.isArray(props.modelValue) ? props.modelValue : props.modelValue ? [props.modelValue] : [];
  return props.column.options?.multi ? list : list[0] ?? null;
});
const maxFiles = computed(() => props.column.options?.max_files || 10);
const selectedFiles = computed(() =>
  (Array.isArray(props.modelValue) ? props.modelValue : []).map(
    (id) => uploaded.value.find((f) => f.id === id) || props.files.find((f) => f.id === id) || { id }
  )
);

function removeFile(id) {
  set(props.modelValue.filter((x) => x !== id));
}
async function pick(e) {
  const list = Array.from(e.target.files || []);
  e.target.value = '';
  if (!list.length) return;
  const current = Array.isArray(props.modelValue) ? props.modelValue : [];
  if (current.length + list.length > maxFiles.value) {
    toast.push(`Cột này nhận tối đa ${maxFiles.value} tệp`, 'danger');
    return;
  }
  uploading.value = true;
  emit('uploading', true);
  try {
    const res = await api.upload(list);
    uploaded.value = uploaded.value.concat(res || []);
    set(current.concat((res || []).map((f) => f.id)));
  } catch (err) {
    toast.push(err.message, 'danger');
  } finally {
    uploading.value = false;
    emit('uploading', false);
  }
}
</script>

<style scoped>
.file-row { display: flex; gap: 8px; align-items: center; margin-bottom: 4px; font-size: 13px; overflow-wrap: anywhere; }
.x { border: none; background: transparent; color: var(--ink-faint); cursor: pointer; }
.pick { display: inline-flex; gap: 6px; align-items: center; cursor: pointer; font-size: 13px; color: var(--accent); }
</style>
