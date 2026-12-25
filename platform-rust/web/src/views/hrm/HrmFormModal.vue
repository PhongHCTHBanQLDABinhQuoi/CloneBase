<template>
  <BaseModal :open="open" :title="title" :width="width" @close="$emit('close')">
    <slot />
    <div class="hf-grid">
      <template v-for="(fd, i) in visible" :key="fd.key">
        <h4 v-if="fd.group && fd.group !== visible[i - 1]?.group" class="hf-group">{{ fd.group }}</h4>
        <div :class="['field-group', { wide: ['textarea', 'files'].includes(fd.type) }]">
          <label>{{ fd.label }}<span v-if="fd.required" class="hf-req"> *</span><span v-if="fd.hint" class="faint"> · {{ fd.hint }}</span></label>
          <NInput v-if="fd.type === 'textarea'" v-model:value="model[fd.key]" type="textarea" :rows="3" />
          <NInputNumber v-else-if="fd.type === 'number'" v-model:value="model[fd.key]" :show-button="false" clearable />
          <NDatePicker v-else-if="fd.type === 'date'" v-model:formatted-value="model[fd.key]" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable />
          <NSelect v-else-if="fd.type === 'select' || fd.type === 'multiselect'" v-model:value="model[fd.key]" :options="fd.options || []" :multiple="fd.type === 'multiselect'" :disabled="fd.disabled" filterable clearable />
          <NSwitch v-else-if="fd.type === 'bool'" v-model:value="model[fd.key]" :checked-value="1" :unchecked-value="0" />
          <UserSelect v-else-if="fd.type === 'user'" v-model="model[fd.key]" />
          <UserSelect v-else-if="fd.type === 'users'" v-model="model[fd.key]" multiple />
          <DeptSelect v-else-if="fd.type === 'dept'" v-model="model[fd.key]" />
          <div v-else-if="fd.type === 'files'" class="hf-files">
            <input type="file" :multiple="!fd.single" :accept="fd.accept" :disabled="uploading" @change="(e) => pick(fd, e)" />
            <span class="faint">{{ uploading ? 'Đang tải lên...' : names[fd.key] || '' }}</span>
          </div>
          <NInput v-else v-model:value="model[fd.key]" />
        </div>
      </template>
    </div>
    <div v-if="errorMsg" class="hf-err" role="alert">{{ errorMsg }}</div>
    <template #footer>
      <BaseButton variant="ghost" :disabled="saving" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :loading="saving" :disabled="uploading" @click="submit">{{ okText }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NDatePicker, NInput, NInputNumber, NSelect, NSwitch } from 'naive-ui';
import { api } from '@/api/client';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '' },
  fields: { type: Array, default: () => [] },
  initial: { type: Object, default: () => ({}) },
  okText: { type: String, default: 'Lưu' },
  saving: { type: Boolean, default: false },
  width: { type: String, default: '720px' }
});
const emit = defineEmits(['close', 'submit', 'change']);

const model = reactive({});
const names = reactive({});
const uploading = ref(false);
const errorMsg = ref('');
const visible = computed(() => props.fields.filter((fd) => !fd.show || fd.show(model)));

function reset() {
  for (const k of Object.keys(model)) delete model[k];
  for (const k of Object.keys(names)) delete names[k];
  errorMsg.value = '';
  for (const fd of props.fields) {
    let v = props.initial?.[fd.key] ?? fd.default ?? (['multiselect', 'users', 'files'].includes(fd.type) ? [] : null);
    if (fd.type === 'number' && v !== null) v = v === '' ? null : Number(v);
    if (fd.type === 'bool') v = Number(v) ? 1 : 0;
    if (fd.type === 'date') v = v ? String(v).slice(0, 10) : null;
    if (fd.type === 'select' && v === '') v = null;
    model[fd.key] = v;
  }
}
watch(() => props.open, (v) => { if (v) reset(); }, { immediate: true });
watch(model, () => emit('change', model), { deep: true });

async function pick(fd, e) {
  if (!e.target.files?.length) return;
  uploading.value = true;
  errorMsg.value = '';
  try {
    const res = await api.upload(e.target.files);
    model[fd.key] = (res || []).map((x) => x.id);
    names[fd.key] = (res || []).map((x) => x.original_name).join(', ');
  } catch (err) {
    errorMsg.value = err.message;
  } finally {
    uploading.value = false;
    e.target.value = '';
  }
}

function submit() {
  const missing = visible.value.find((fd) => fd.required && (model[fd.key] == null || model[fd.key] === '' || (Array.isArray(model[fd.key]) && !model[fd.key].length)));
  if (missing) {
    errorMsg.value = `${missing.label} là bắt buộc.`;
    return;
  }
  errorMsg.value = '';
  emit('submit', JSON.parse(JSON.stringify(model)));
}
</script>

<style scoped>
.hf-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 12px; max-height: 66vh; overflow-y: auto; padding-right: 4px; }
.hf-grid .wide, .hf-group { grid-column: 1 / -1; }
.hf-group { font-size: 13.5px; margin: 4px 0 10px; padding-bottom: 6px; border-bottom: 1px solid var(--border); }
.hf-req, .hf-err { color: var(--danger); }
.hf-err { font-size: 13px; margin-top: 8px; }
.hf-files { display: flex; flex-direction: column; gap: 4px; }
@media (max-width: 640px) { .hf-grid { grid-template-columns: 1fr; } }
</style>
