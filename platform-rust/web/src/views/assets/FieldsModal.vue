<template>
  <BaseModal :open="open" :title="title" :width="width" @close="$emit('close')">
    <p v-if="message" class="muted">{{ message }}</p>
    <form :id="formId" class="fm-grid" @submit.prevent="submit">
      <div v-for="f in shown" :key="f.name" :class="['field-group', { full: f.full || f.type === 'textarea' }]">
        <label :for="`${formId}-${f.name}`">{{ f.label }}<span v-if="f.required"> *</span></label>
        <NInput v-if="!f.type || f.type === 'text' || f.type === 'textarea'" v-model:value="form[f.name]" :type="f.type === 'textarea' ? 'textarea' : 'text'" :maxlength="f.max" :input-props="{ id: `${formId}-${f.name}` }" />
        <NInputNumber v-else-if="f.type === 'number'" v-model:value="form[f.name]" :min="f.min ?? 0" :max="f.maxValue" clearable :show-button="false" style="width: 100%" />
        <NInputNumber v-else-if="f.type === 'money'" v-model:value="form[f.name]" :min="0" :precision="0" clearable :show-button="false" :format="money" :parse="unmoney" style="width: 100%" />
        <NDatePicker v-else-if="f.type === 'date'" v-model:formatted-value="form[f.name]" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" />
        <NSelect v-else-if="f.type === 'select'" v-model:value="form[f.name]" :options="f.options" :multiple="f.multiple" clearable filterable />
        <UserSelect v-else-if="f.type === 'user'" v-model="form[f.name]" :multiple="f.multiple" />
        <DeptSelect v-else-if="f.type === 'dept'" v-model="form[f.name]" :multiple="f.multiple" />
        <NSwitch v-else-if="f.type === 'bool'" v-model:value="form[f.name]" />
        <div v-if="f.hint" class="faint hint">{{ f.hint }}</div>
      </div>
    </form>
    <div v-if="error" class="error-banner" role="alert">{{ error }}</div>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton :variant="danger ? 'danger' : 'accent'" :loading="loading" @click="submit">{{ okText }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { NDatePicker, NInput, NInputNumber, NSelect, NSwitch } from 'naive-ui';
import BaseModal from '@/components/ui/BaseModal.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, required: true },
  fields: { type: Array, required: true }, // [{ name, label, type, required, options, multiple, when(form) }]
  initial: { type: Object, default: null },
  message: { type: String, default: '' },
  okText: { type: String, default: 'Lưu' },
  danger: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  width: { type: String, default: '620px' }
});
const emit = defineEmits(['close', 'submit']);

const formId = `ast-f-${Math.random().toString(36).slice(2, 8)}`;
const form = reactive({});
const error = ref('');
const shown = computed(() => props.fields.filter((f) => !f.when || f.when(form)));

const money = (v) => (v === null || v === undefined ? '' : Number(v).toLocaleString('vi-VN'));
const unmoney = (s) => {
  const d = String(s).replace(/\D/g, '');
  return d ? Number(d) : null;
};

watch(() => props.open, (open) => {
  if (!open) return;
  error.value = '';
  for (const k of Object.keys(form)) delete form[k];
  for (const f of props.fields) {
    const v = props.initial?.[f.name];
    if (f.type === 'bool') form[f.name] = !!v;
    else if (f.multiple) form[f.name] = Array.isArray(v) ? [...v] : [];
    else if (!f.type || f.type === 'text' || f.type === 'textarea') form[f.name] = v ?? '';
    else form[f.name] = v === '' || v === undefined ? null : v;
  }
}, { immediate: true });

function submit(e) {
  e?.preventDefault();
  if (props.loading) return;
  const body = {};
  for (const f of shown.value) {
    let v = form[f.name];
    if (typeof v === 'string') v = v.trim() || null;
    if (f.required && (v === null || v === undefined || (Array.isArray(v) && !v.length))) {
      error.value = `Vui lòng nhập: ${f.label}`;
      return;
    }
    body[f.name] = v ?? null;
  }
  error.value = '';
  emit('submit', body);
}
</script>

<style scoped>
.fm-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 14px; }
.full { grid-column: 1 / -1; }
.hint { margin-top: 4px; }
@media (max-width: 560px) { .fm-grid { grid-template-columns: 1fr; } }
</style>
