<template>
  <div class="wti">
    <div class="wti-scroll">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th v-for="c in field.columns || []" :key="c.key">{{ c.label }}<span v-if="c.required" class="req"> *</span></th>
            <th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, i) in rows" :key="i">
            <td class="faint">{{ i + 1 }}</td>
            <td v-for="c in field.columns || []" :key="c.key">
              <NSelect v-if="c.type === 'select'" :value="row[c.key] ?? null" :options="(c.options || []).map((o) => ({ label: o, value: o }))" clearable size="small" @update:value="set(i, c.key, $event)" />
              <NInputNumber v-else-if="c.type === 'money'" :value="row[c.key] ?? null" :show-button="false" :format="formatMoneyInput" :parse="parseMoneyInput" size="small" @update:value="set(i, c.key, $event)" />
              <NInputNumber v-else-if="c.type === 'number'" :value="row[c.key] ?? null" :show-button="false" size="small" @update:value="set(i, c.key, $event)" />
              <NDatePicker v-else-if="c.type === 'date'" :formatted-value="row[c.key] || null" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable size="small" @update:formatted-value="set(i, c.key, $event)" />
              <NInput v-else :value="row[c.key] ?? ''" size="small" @update:value="set(i, c.key, $event)" />
            </td>
            <td><BaseButton variant="ghost" size="sm" aria-label="Xóa dòng" @click="remove(i)"><AppIcon name="trash" :size="13" /></BaseButton></td>
          </tr>
        </tbody>
        <tfoot v-if="hasTotals && rows.length">
          <tr class="wti-total">
            <td>Tổng</td>
            <td v-for="c in field.columns || []" :key="c.key">
              <b v-if="showColTotal(c)" class="tabular">{{ colTotal(c) }}</b>
            </td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
    <div class="wti-foot">
      <BaseButton variant="secondary" size="sm" :disabled="atLimit" @click="add"><AppIcon name="plus" :size="13" /><span>Thêm dòng</span></BaseButton>
      <span v-if="field.max_rows" class="faint tabular">{{ rows.length }}/{{ field.max_rows }} dòng</span>
      <label class="wti-file">
        <AppIcon name="upload" :size="13" />
        <span>Nạp từ Excel / CSV</span>
        <input type="file" class="wti-input" accept=".xlsx,.csv,.txt" @change="load" />
      </label>
      <NCheckbox v-if="rows.length" v-model:checked="replace">Nạp tệp sẽ thay toàn bộ dòng đang có</NCheckbox>
    </div>
    <div v-for="w in warnings" :key="w" class="faint">{{ w }}</div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { NCheckbox, NDatePicker, NInput, NInputNumber, NSelect } from 'naive-ui';
import { workflowApi } from '@/api/workflow';
import { useToastStore } from '@/stores/toast';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import { fileToB64, formatMoneyInput, parseMoneyInput } from './wfUtils';

const props = defineProps({
  field: { type: Object, required: true },
  modelValue: { type: Array, default: () => [] }
});
const emit = defineEmits(['update:modelValue']);
const toast = useToastStore();
const warnings = ref([]);
const replace = ref(false);
const rows = computed(() => (Array.isArray(props.modelValue) ? props.modelValue : []));
const atLimit = computed(() => props.field.max_rows > 0 && rows.value.length >= Number(props.field.max_rows));
const showColTotal = (c) => ['number', 'money'].includes(c.type) && c.total !== false;
const hasTotals = computed(() => (props.field.columns || []).some(showColTotal));
function colTotal(c) {
  const sum = rows.value.reduce((acc, r) => acc + (Number(r[c.key]) || 0), 0);
  return sum.toLocaleString('vi-VN') + (c.type === 'money' ? ' đ' : '');
}

const set = (i, key, v) => emit('update:modelValue', rows.value.map((r, x) => (x === i ? { ...r, [key]: v } : r)));
const add = () => {
  if (atLimit.value) return toast.push(`Tối đa ${props.field.max_rows} dòng.`, 'warn');
  emit('update:modelValue', [...rows.value, {}]);
};
const remove = (i) => emit('update:modelValue', rows.value.filter((_, x) => x !== i));

async function load(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const res = await workflowApi.tableParse({ name: file.name, data: await fileToB64(file), columns: props.field.columns });
    warnings.value = res.warnings || [];
    const next = [...(replace.value ? [] : rows.value), ...(res.rows || [])];
    const max = Number(props.field.max_rows) || 0;
    if (max && next.length > max) return toast.push(`Tệp làm bảng vượt ${max} dòng — chưa nạp.`, 'warn', 5000);
    emit('update:modelValue', next);
    toast.push(`Đã nạp ${res.total} dòng`, 'ok');
  } catch (err) {
    toast.push(err.message, 'danger');
  }
}
</script>

<style scoped>
.wti { width: 100%; }
.wti-scroll { overflow-x: auto; border: 1px solid var(--border); border-radius: var(--r-sm); }
table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
th, td { padding: 5px 6px; border-bottom: 1px solid var(--border); text-align: left; min-width: 30px; }
td:not(:first-child):not(:last-child) { min-width: 130px; }
.req { color: #be123c; }
.wti-foot { display: flex; gap: 10px; align-items: center; margin-top: 6px; flex-wrap: wrap; }
.wti-input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.wti-file:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
.wti-file { display: inline-flex; gap: 5px; align-items: center; cursor: pointer; font-size: 12.5px; color: var(--accent); }
</style>
