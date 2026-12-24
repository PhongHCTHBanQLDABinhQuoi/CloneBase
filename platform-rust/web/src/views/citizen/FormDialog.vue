<template>
  <BaseModal :open="open" :title="title" :width="width" @close="$emit('close')">
    <form :id="formId" novalidate @submit.prevent="submit">
      <div v-if="intro" :class="['fd-intro', introTone]">
        <AppIcon :name="introTone === 'warn' ? 'alert' : 'shield'" :size="15" />
        <span>{{ intro }}</span>
      </div>

      <template v-for="f in visibleFields" :key="f.name">
        <div class="field-group">
          <label v-if="f.type !== 'checkbox' || f.label" :for="`${formId}-${f.name}`">{{ f.label }}{{ f.required ? ' *' : '' }}</label>

          <NSelect
            v-if="f.type === 'select'"
            v-model:value="vals[f.name]"
            :options="f.options || []"
            :placeholder="f.placeholder || 'Chọn'"
            :clearable="!f.required"
            :filterable="(f.options || []).length > 8"
            :multiple="!!f.multiple"
            :input-props="{ id: `${formId}-${f.name}` }"
            @update:value="(v) => onPick(f, v)"
          />
          <NCheckbox v-else-if="f.type === 'checkbox'" v-model:checked="vals[f.name]">{{ f.checkLabel || f.label }}</NCheckbox>
          <NInputNumber
            v-else-if="f.type === 'number'"
            v-model:value="vals[f.name]"
            :min="f.min"
            :max="f.max"
            :show-button="false"
            :placeholder="f.placeholder || ''"
            :input-props="{ id: `${formId}-${f.name}` }"
          />
          <NInput
            v-else-if="f.type === 'textarea'"
            v-model:value="vals[f.name]"
            type="textarea"
            :autosize="{ minRows: f.rows || 3, maxRows: 8 }"
            :placeholder="f.placeholder || ''"
            :input-props="{ id: `${formId}-${f.name}` }"
          />
          <NInput
            v-else
            v-model:value="vals[f.name]"
            :placeholder="f.placeholder || ''"
            :maxlength="f.max || undefined"
            :input-props="{ id: `${formId}-${f.name}`, type: nativeType(f.type) }"
          />
          <div v-if="f.hint" class="faint">{{ f.hint }}</div>
          <div v-if="errors[f.name]" class="fd-err" role="alert">{{ errors[f.name] }}</div>
        </div>
      </template>

      <div v-if="error" class="error-banner fd-server" role="alert">
        <span>{{ error }}</span>
      </div>
    </form>
    <template #footer>
      <BaseButton variant="ghost" :disabled="busy" @click="$emit('close')">Đóng</BaseButton>
      <BaseButton type="submit" :form="formId" :variant="variant" :loading="busy">{{ submitText }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
// Hộp thoại biểu mẫu chung, dựng theo mô tả trường (dùng cho thao tác xử lý đơn, giao việc, tống đạt, lịch tiếp…).
import { computed, reactive, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '' },
  intro: { type: String, default: '' },
  introTone: { type: String, default: 'info' }, // info | warn
  // [{ name, label, type: text|textarea|date|time|datetime|number|select|checkbox, required, options, value, show(vals), fill, transient, hint }]
  fields: { type: Array, default: () => [] },
  initial: { type: Object, default: () => ({}) },
  submitText: { type: String, default: 'Lưu' },
  variant: { type: String, default: 'accent' },
  busy: { type: Boolean, default: false },
  error: { type: String, default: '' },
  width: { type: String, default: '520px' },
  formId: { type: String, default: 'citizen-form-dialog' }
});
const emit = defineEmits(['submit', 'close']);

const vals = reactive({});
const errors = reactive({});

function emptyOf(f) {
  if (f.type === 'checkbox') return false;
  if (f.type === 'select') return f.multiple ? [] : null;
  if (f.type === 'number') return null;
  return '';
}

function reset() {
  for (const k of Object.keys(vals)) delete vals[k];
  for (const k of Object.keys(errors)) delete errors[k];
  for (const f of props.fields) {
    const init = props.initial?.[f.name];
    let v = init !== undefined && init !== null ? init : f.value;
    if (v === undefined || v === null) v = emptyOf(f);
    if (f.type === 'checkbox') v = !!v && v !== '0';
    if (f.type === 'datetime' && typeof v === 'string') v = v.replace(' ', 'T').slice(0, 16);
    vals[f.name] = v;
  }
}

watch(() => props.open, (o) => { if (o) reset(); }, { immediate: true });

const visibleFields = computed(() => props.fields.filter((f) => (typeof f.show === 'function' ? f.show(vals) : true)));

function nativeType(t) {
  if (t === 'date') return 'date';
  if (t === 'time') return 'time';
  if (t === 'datetime') return 'datetime-local';
  return 'text';
}

function onPick(f, v) {
  if (f.fill && v) vals[f.fill] = v;
}

function isEmpty(f, v) {
  if (f.type === 'checkbox') return false;
  if (Array.isArray(v)) return v.length === 0;
  return v === null || v === undefined || String(v).trim() === '';
}

function submit() {
  for (const k of Object.keys(errors)) delete errors[k];
  const out = {};
  let ok = true;
  for (const f of visibleFields.value) {
    let v = vals[f.name];
    if (f.required && isEmpty(f, v)) {
      errors[f.name] = `${f.label || 'Trường này'} là bắt buộc`;
      ok = false;
      continue;
    }
    if (f.transient) continue;
    if (f.type === 'checkbox') v = !!v;
    else if (f.type === 'datetime') v = v ? `${String(v).replace('T', ' ').slice(0, 16)}:00` : null;
    else if (f.type === 'text' || f.type === 'textarea' || !f.type) v = String(v ?? '').trim();
    else if (isEmpty(f, v)) v = f.multiple ? [] : null;
    out[f.name] = v;
  }
  if (!ok) return;
  emit('submit', out);
}
</script>

<style scoped>
.fd-intro {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  margin-bottom: 14px;
  border-radius: var(--r-sm);
  font-size: 13px;
  line-height: 1.5;
  background: var(--info-soft);
  border: 1px solid var(--info-border);
  color: var(--info);
}
.fd-intro.warn {
  background: var(--warn-soft);
  border-color: var(--warn-border);
  color: var(--warn);
}
.fd-intro :deep(svg) {
  flex-shrink: 0;
  margin-top: 2px;
}
.fd-err {
  font-size: 12.5px;
  color: var(--danger);
}
.fd-server {
  margin-top: 4px;
  font-size: 13px;
}
</style>
