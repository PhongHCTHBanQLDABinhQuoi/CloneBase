<template>
  <div v-for="f in fields" :key="f.code" class="field-group">
    <label>{{ f.label }}<span v-if="f.required" class="cfi-req"> *</span></label>
    <NInput v-if="f.field_type === 'textarea'" :value="val(f)" type="textarea" :rows="2" :maxlength="5000" :input-props="{ 'aria-label': f.label }" @update:value="(v) => set(f, v)" />
    <NDatePicker v-else-if="f.field_type === 'date'" :formatted-value="modelValue[f.code] || null" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable style="width: 100%" @update:formatted-value="(v) => set(f, v)" />
    <NSelect v-else-if="f.field_type === 'select'" :value="modelValue[f.code] || null" :options="(f.options || []).map((o) => ({ value: o, label: o }))" clearable filterable @update:value="(v) => set(f, v)" />
    <NInput v-else :value="val(f)" :maxlength="500" :input-props="{ 'aria-label': f.label, inputmode: f.field_type === 'number' ? 'decimal' : 'text' }" @update:value="(v) => set(f, v)" />
    <small v-if="f.help" class="faint">{{ f.help }}</small>
  </div>
</template>

<script setup>
import { NDatePicker, NInput, NSelect } from 'naive-ui';

const props = defineProps({
  fields: { type: Array, default: () => [] },
  modelValue: { type: Object, required: true }
});
const emit = defineEmits(['update:modelValue']);
const val = (f) => (props.modelValue[f.code] === undefined || props.modelValue[f.code] === null ? '' : String(props.modelValue[f.code]));
const set = (f, v) => emit('update:modelValue', { ...props.modelValue, [f.code]: v ?? '' });
</script>

<style scoped>
.cfi-req { color: var(--danger, #dc2626); }
</style>
