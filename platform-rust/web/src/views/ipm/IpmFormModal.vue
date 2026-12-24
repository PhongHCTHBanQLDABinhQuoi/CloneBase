<template>
  <BaseModal :open="open" :title="title" :width="width" @close="$emit('close')">
    <form :id="formId" novalidate @submit.prevent="onSubmit">
      <p v-if="note" class="ipm-form-note">{{ note }}</p>
      <div class="ipm-form-grid">
        <template v-for="f in visibleFields" :key="f.key">
          <div v-if="f.type === 'section'" class="ipm-form-section">{{ f.label }}</div>

          <div v-else-if="f.type === 'switch'" class="field-group ipm-form-full">
            <NCheckbox :checked="!!values[f.key]" @update:checked="(val) => (values[f.key] = val)">{{ f.label }}</NCheckbox>
          </div>

          <div v-else :class="['field-group', { 'ipm-form-full': f.full }]">
            <label :for="fid(f)">{{ f.label }}<span v-if="f.required" aria-hidden="true"> *</span></label>

            <NInput
              v-if="f.type === 'text'"
              v-model:value="values[f.key]"
              :maxlength="f.maxlength"
              :placeholder="f.placeholder || ''"
              :status="errors[f.key] ? 'error' : undefined"
              :input-props="{ id: fid(f), required: !!f.required }"
            />
            <NInput
              v-else-if="f.type === 'textarea'"
              v-model:value="values[f.key]"
              type="textarea"
              :maxlength="f.maxlength"
              :autosize="{ minRows: 2, maxRows: 5 }"
              :placeholder="f.placeholder || ''"
              :input-props="{ id: fid(f) }"
            />
            <NInput
              v-else-if="f.type === 'date'"
              v-model:value="values[f.key]"
              placeholder=""
              :status="errors[f.key] ? 'error' : undefined"
              :input-props="{ id: fid(f), type: 'date', required: !!f.required, max: f.max || undefined }"
            />
            <NInputNumber
              v-else-if="f.type === 'money'"
              v-model:value="values[f.key]"
              :show-button="false"
              :min="f.allowNegative ? undefined : (f.min ?? 0)"
              :max="1000000000000000"
              :format="fmtThousand"
              :parse="parseThousand"
              :status="errors[f.key] ? 'error' : undefined"
              :input-props="{ id: fid(f), inputmode: 'numeric' }"
              placeholder=""
              style="width: 100%"
            >
              <template #suffix>đồng</template>
            </NInputNumber>
            <NInputNumber
              v-else-if="f.type === 'int' || f.type === 'percent'"
              v-model:value="values[f.key]"
              :show-button="false"
              :min="f.type === 'percent' ? 0 : f.min"
              :max="f.type === 'percent' ? 100 : f.max"
              :precision="f.type === 'percent' ? undefined : 0"
              :status="errors[f.key] ? 'error' : undefined"
              :input-props="{ id: fid(f), inputmode: f.type === 'percent' ? 'decimal' : 'numeric' }"
              placeholder=""
              style="width: 100%"
            >
              <template v-if="f.type === 'percent' && !f.noSuffix" #suffix>%</template>
            </NInputNumber>
            <NSelect
              v-else-if="f.type === 'select' || f.type === 'multi'"
              :value="values[f.key]"
              :options="optionsOf(f)"
              :multiple="f.type === 'multi'"
              :clearable="!f.required"
              :filterable="optionsOf(f).length > 8"
              :status="errors[f.key] ? 'error' : undefined"
              :input-props="{ id: fid(f) }"
              :aria-label="f.label"
              placeholder="— Chọn —"
              @update:value="(val) => onSelect(f, val)"
            />

            <div v-if="errors[f.key]" class="ipm-field-err" role="alert">{{ errors[f.key] }}</div>
            <div v-else-if="f.hint" class="faint">{{ f.hint }}</div>
          </div>
        </template>
      </div>

      <div v-if="error" class="error-banner ipm-form-error" role="alert">
        <span>{{ error }}</span>
      </div>
    </form>
    <template #footer>
      <BaseButton variant="ghost" :disabled="busy" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton type="submit" :form="formId" :loading="busy">{{ submitLabel }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
import { computed, reactive, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { buildFormPayload, formInitialValues, isFieldShown, validateFormValues } from './ipmForms';

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, required: true },
  fields: { type: Array, default: () => [] },
  initial: { type: Object, default: () => ({}) },
  mode: { type: String, default: 'create' }, // create | edit
  validate: { type: Function, default: null },
  submitLabel: { type: String, default: 'Lưu' },
  busy: { type: Boolean, default: false },
  error: { type: String, default: '' },
  note: { type: String, default: '' },
  width: { type: String, default: '720px' }
});
const emit = defineEmits(['close', 'submit']);

const formId = 'ipm-form';
const values = reactive({});
const errors = reactive({});

function fid(f) {
  return `ipmf-${f.key}`;
}

const visibleFields = computed(() => props.fields.filter((f) => isFieldShown(f, values)));

function optionsOf(f) {
  return typeof f.options === 'function' ? f.options(values) : (f.options || []);
}

function reset() {
  Object.keys(values).forEach((k) => delete values[k]);
  Object.keys(errors).forEach((k) => delete errors[k]);
  Object.assign(values, formInitialValues(props.fields, props.initial));
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) reset();
  },
  { immediate: true }
);

function onSelect(f, val) {
  values[f.key] = f.type === 'multi' ? (val || []) : (val ?? null);
  (f.resets || []).forEach((k) => {
    values[k] = null;
  });
  delete errors[f.key];
}

function fmtThousand(v) {
  if (v === null || v === undefined) return '';
  const n = Math.round(Number(v));
  const digits = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return n < 0 ? `-${digits}` : digits;
}

function parseThousand(input) {
  const t = String(input ?? '').replace(/[^\d-]/g, '');
  if (!t || t === '-') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function onSubmit() {
  if (props.busy) return;
  Object.keys(errors).forEach((k) => delete errors[k]);
  const res = validateFormValues(props.fields, values, props.validate);
  if (Object.keys(res.errors).length) {
    Object.assign(errors, res.errors);
    return;
  }
  emit('submit', buildFormPayload(props.fields, props.initial, values, res.out, props.mode));
}
</script>
