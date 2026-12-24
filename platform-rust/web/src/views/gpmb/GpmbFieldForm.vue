<template>
  <BaseModal :open="open" :title="title" :width="width" @close="$emit('close')">
    <form :id="formId" novalidate @submit.prevent="onSubmit">
      <p v-if="intro" class="ff-intro">{{ intro }}</p>
      <div v-if="serverError" class="error-banner ff-error" role="alert">
        <span>{{ serverError }}</span>
      </div>
      <div class="ff-grid">
        <template v-for="f in visibleFields" :key="f.name">
          <div :class="['field-group', 'ff-field', { 'ff-full': f.full || f.type === 'textarea' || f.type === 'checkbox' }]">
            <label v-if="f.type !== 'checkbox'" :for="`${formId}-${f.name}`">{{ f.label }}{{ f.required ? ' *' : '' }}</label>

            <NSelect
              v-if="f.type === 'select'"
              v-model:value="values[f.name]"
              :options="f.options || []"
              :clearable="!f.required"
              :filterable="(f.options || []).length > 8"
              :placeholder="f.placeholder || 'Chọn'"
              :input-props="{ id: `${formId}-${f.name}` }"
            />
            <NInputNumber
              v-else-if="f.type === 'money'"
              v-model:value="values[f.name]"
              :min="f.min ?? 0"
              :precision="0"
              :show-button="false"
              :format="formatMoney"
              :parse="parseMoney"
              clearable
              placeholder=""
              :input-props="{ id: `${formId}-${f.name}`, inputmode: 'numeric' }"
            >
              <template #suffix>đ</template>
            </NInputNumber>
            <NInputNumber
              v-else-if="f.type === 'number'"
              v-model:value="values[f.name]"
              :min="f.min ?? 0"
              :precision="f.precision"
              :show-button="false"
              clearable
              placeholder=""
              :input-props="{ id: `${formId}-${f.name}`, inputmode: 'decimal' }"
            />
            <NInput
              v-else-if="f.type === 'date'"
              v-model:value="values[f.name]"
              placeholder=""
              :input-props="{ id: `${formId}-${f.name}`, type: 'date', max: f.max || undefined }"
            />
            <NInput
              v-else-if="f.type === 'textarea'"
              v-model:value="values[f.name]"
              type="textarea"
              :maxlength="f.maxlength"
              :autosize="{ minRows: 2, maxRows: 6 }"
              :placeholder="f.placeholder || ''"
              :input-props="{ id: `${formId}-${f.name}` }"
            />
            <NCheckbox v-else-if="f.type === 'checkbox'" v-model:checked="values[f.name]">{{ f.label }}</NCheckbox>
            <NInput
              v-else
              v-model:value="values[f.name]"
              :maxlength="f.maxlength"
              :placeholder="f.placeholder || ''"
              :input-props="{ id: `${formId}-${f.name}` }"
            />

            <div v-if="f.hint" class="ff-hint">{{ f.hint }}</div>
            <div v-if="errors[f.name]" class="ff-err" role="alert">{{ errors[f.name] }}</div>
          </div>
        </template>
      </div>
      <div v-if="summaryText" class="ff-summary tabular">{{ summaryText }}</div>
    </form>
    <template #footer>
      <BaseButton variant="ghost" @click="$emit('close')">Hủy</BaseButton>
      <BaseButton type="submit" :form="formId" :variant="danger ? 'danger' : 'accent'" :loading="saving">{{ submitLabel }}</BaseButton>
    </template>
  </BaseModal>
</template>

<script setup>
// Biểu mẫu nhỏ dựng theo cấu hình trường — dùng cho các thao tác nghiệp vụ của hồ sơ GPMB
// (bước tiến trình, phương án, chi trả, trạng thái, tái định cư, bàn giao, cưỡng chế).
import { computed, reactive, ref, watch } from 'vue';
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import BaseButton from '@/components/ui/BaseButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import { errText, isBlank } from './gpmbShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, required: true },
  // [{ name, label, type: text|textarea|date|select|number|money|checkbox, options, required, max, min, precision, maxlength, hint, full, showIf(values) }]
  fields: { type: Array, default: () => [] },
  initial: { type: Object, default: () => ({}) },
  intro: { type: String, default: '' },
  submitLabel: { type: String, default: 'Lưu' },
  width: { type: String, default: '560px' },
  danger: { type: Boolean, default: false },
  // (values) => Promise — ném lỗi thì hiện ngay trong biểu mẫu.
  submit: { type: Function, required: true },
  // (values) => chuỗi tóm tắt hiển thị dưới biểu mẫu (không bắt buộc).
  summary: { type: Function, default: null }
});
const emit = defineEmits(['close', 'done']);

const formId = `gpmb-ff-${Math.random().toString(36).slice(2, 8)}`;
const values = reactive({});
const errors = reactive({});
const serverError = ref('');
const saving = ref(false);

function reset() {
  for (const k of Object.keys(values)) delete values[k];
  for (const k of Object.keys(errors)) delete errors[k];
  serverError.value = '';
  for (const f of props.fields) {
    const v = props.initial ? props.initial[f.name] : undefined;
    if (f.type === 'checkbox') values[f.name] = !!v;
    else if (f.type === 'number' || f.type === 'money') values[f.name] = isBlank(v) ? null : Number(v);
    else if (f.type === 'select') values[f.name] = isBlank(v) ? null : v;
    else if (f.type === 'date') values[f.name] = v ? String(v).slice(0, 10) : '';
    else values[f.name] = isBlank(v) ? '' : String(v);
  }
}

watch(() => props.open, (v) => { if (v) reset(); }, { immediate: true });

const visibleFields = computed(() => props.fields.filter((f) => !f.showIf || f.showIf(values)));
const summaryText = computed(() => (props.summary ? props.summary(values) : ''));

function formatMoney(v) {
  return isBlank(v) ? '' : Number(v).toLocaleString('vi-VN');
}
function parseMoney(s) {
  const digits = String(s ?? '').replace(/[^\d]/g, '');
  return digits === '' ? null : Number(digits);
}

function normalized() {
  const out = {};
  for (const f of props.fields) {
    const v = values[f.name];
    if (f.type === 'checkbox') out[f.name] = !!v;
    else if (f.type === 'number' || f.type === 'money' || f.type === 'select') out[f.name] = isBlank(v) ? null : v;
    else if (f.type === 'date') out[f.name] = v || null;
    else out[f.name] = String(v ?? '').trim();
  }
  return out;
}

function validate(out) {
  for (const k of Object.keys(errors)) delete errors[k];
  let ok = true;
  for (const f of visibleFields.value) {
    const v = out[f.name];
    if (f.required && isBlank(v)) {
      errors[f.name] = `${f.label} là bắt buộc`;
      ok = false;
    } else if (f.type === 'date' && v && f.max && v > f.max) {
      errors[f.name] = `${f.label} không được sau ngày hôm nay`;
      ok = false;
    } else if ((f.type === 'money' || f.type === 'number') && !isBlank(v) && f.min !== undefined && v < f.min) {
      errors[f.name] = `${f.label} phải từ ${f.min} trở lên`;
      ok = false;
    }
  }
  return ok;
}

async function onSubmit() {
  if (saving.value) return;
  const out = normalized();
  serverError.value = '';
  if (!validate(out)) return;
  saving.value = true;
  try {
    const res = await props.submit(out);
    emit('done', res);
  } catch (e) {
    serverError.value = errText(e, 'Không lưu được');
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.ff-intro {
  margin: 0 0 14px;
  font-size: 13px;
  color: var(--ink-soft);
}
.ff-error {
  margin-bottom: 14px;
  font-size: 13.5px;
}
.ff-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 12px;
}
.ff-field {
  min-width: 0;
}
.ff-full {
  grid-column: 1 / -1;
}
.ff-hint {
  font-size: 12px;
  color: var(--ink-faint);
}
.ff-err {
  font-size: 12.5px;
  color: var(--danger);
}
.ff-summary {
  margin-top: 2px;
  padding: 10px 12px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
  border: 1px solid var(--border);
  font-size: 13px;
  color: var(--ink);
}
@media (max-width: 560px) {
  .ff-grid {
    grid-template-columns: 1fr;
  }
}
</style>
