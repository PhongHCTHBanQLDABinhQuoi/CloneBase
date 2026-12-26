<template>
  <div>
    <div class="field-row">
      <div class="field-group"><label>Tên trường *</label><NInput v-model:value="field.label" :maxlength="200" @blur="autoKey" /></div>
      <div class="field-group"><label>Mã trường (a-z, số, _)</label><NInput v-model:value="field.key" :maxlength="40" /></div>
    </div>
    <div class="field-row">
      <div class="field-group"><label>Kiểu</label><NSelect v-model:value="field.type" :options="opts(meta.fieldTypes)" @update:value="onType" /></div>
      <div class="field-group"><label>Thuộc</label><NSelect v-model:value="field.stage_key" :options="[{ value: '', label: 'Thông tin chung' }, ...steps]" /></div>
    </div>
    <div v-if="field.stage_key" class="field-group"><label>Đầu vào / đầu ra</label><NSelect :value="field.io || 'output'" :options="opts(meta.ioTypes)" @update:value="field.io = $event" /></div>
    <div v-if="!['title', 'formula'].includes(field.type)" class="field-group"><NCheckbox v-model:checked="field.required">Bắt buộc</NCheckbox></div>
    <div class="field-group"><label>Gợi ý nhập</label><NInput v-model:value="field.help" :maxlength="300" /></div>

    <div v-if="['select', 'select_multi'].includes(field.type)" class="field-group"><label>Lựa chọn (mỗi dòng một)</label><NInput v-model:value="field.optionsText" type="textarea" :autosize="{ minRows: 3, maxRows: 10 }" /></div>

    <template v-if="field.type === 'table'">
      <div v-for="(c, i) in field.columns" :key="i" class="wf-col">
        <NInput v-model:value="c.label" placeholder="Tên cột" />
        <NSelect v-model:value="c.type" :options="opts(meta.colTypes)" style="width: 160px" />
        <NCheckbox v-model:checked="c.required">Bắt buộc</NCheckbox>
        <NCheckbox v-if="['number', 'money'].includes(c.type)" :checked="c.total !== false" @update:checked="c.total = $event">Cộng tổng</NCheckbox>
        <NInput v-if="c.type === 'select'" :value="Array.isArray(c.options) ? c.options.join(';') : c.options" placeholder="Lựa chọn, cách nhau ;" @update:value="c.options = $event" />
        <BaseButton variant="ghost" size="sm" aria-label="Xóa cột" @click="field.columns.splice(i, 1)"><AppIcon name="x" :size="12" /></BaseButton>
      </div>
      <BaseButton variant="secondary" size="sm" @click="field.columns.push({ label: '', type: 'text' })">Thêm cột</BaseButton>
      <div class="field-group"><label>Số dòng tối đa</label><NInputNumber v-model:value="field.max_rows" :min="1" :max="500" clearable /></div>
    </template>

    <template v-if="field.type === 'formula'">
      <div class="field-group"><label>Công thức * (dùng mã trường; bang.cot cho cột bảng; sum, round, if...)</label><NInput v-model:value="field.formula" :maxlength="500" />
        <div v-if="field.formula && formulaError(field.formula)" class="wf-err" role="alert">{{ formulaError(field.formula) }}</div></div>
      <div class="field-row">
        <div class="field-group"><label>Định dạng</label><NSelect :value="field.format || 'number'" :options="[{ value: 'number', label: 'Số' }, { value: 'money', label: 'Số tiền' }]" @update:value="field.format = $event" /></div>
        <div v-if="field.format !== 'money'" class="field-group"><label>Số chữ số lẻ</label><NInputNumber v-model:value="field.decimals" :min="0" :max="6" clearable /></div>
      </div>
    </template>

    <div v-if="field.type === 'table_ref'" class="field-group">
      <label>Bảng dữ liệu nguồn *</label>
      <NSelect :value="field.table_id || null" :options="(meta.tables || []).map((t) => ({ value: t.id, label: t.name }))" filterable @update:value="pickTable" />
    </div>

    <template v-if="!['title', 'file'].includes(field.type)">
      <h5>Bảo mật trường (để trống cả hai: ai xem được phiếu đều thấy)</h5>
      <div class="field-row">
        <div class="field-group"><label>Chỉ những người</label><UserSelect v-model="field.secure.users" multiple /></div>
        <div class="field-group"><label>Hoặc người xử lý các bước</label><NSelect v-model:value="field.secure.steps" multiple :options="steps" /></div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { NCheckbox, NInput, NInputNumber, NSelect } from 'naive-ui';
import { slugKey } from '@/utils/format';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import UserSelect from '@/components/shared/UserSelect.vue';
import { formulaError } from './wfFormula';

const props = defineProps({
  /** Trường trong bản nháp — sửa tại chỗ. */
  field: { type: Object, required: true },
  steps: { type: Array, default: () => [] },
  meta: { type: Object, default: () => ({}) }
});
const opts = (o) => Object.entries(o || {}).map(([value, label]) => ({ value, label }));

function autoKey() {
  if (props.field.key || !props.field.label) return;
  let k = slugKey(props.field.label).slice(0, 36);
  if (!/^[a-z]/.test(k)) k = `f_${k}`;
  if (['title', 'description', 'followers', 'file_ids', 'urgent'].includes(k)) k = `${k}_1`;
  props.field.key = k;
}
function onType(t) {
  if (t === 'table' && !props.field.columns?.length) props.field.columns = [{ label: '', type: 'text' }];
}
function pickTable(id) {
  props.field.table_id = id;
  props.field.table_name = (props.meta.tables || []).find((t) => t.id === id)?.name || '';
}
</script>

<style scoped>
h5 { margin: 14px 0 6px; font-size: 13px; }
.wf-err { color: var(--danger); font-size: 12px; margin-top: 3px; }
.wf-col { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin-bottom: 6px; }
</style>
