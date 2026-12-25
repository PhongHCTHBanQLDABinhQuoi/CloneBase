<template>
  <div class="das">
    <button type="button" class="das-toggle" :aria-expanded="open" @click="open = !open">
      <AppIcon name="filter" :size="14" /><span>Tìm kiếm nâng cao{{ count ? ` (${count})` : '' }}</span>
    </button>
    <form v-if="open" class="das-body" @submit.prevent="emit('apply')">
      <label v-if="kind === 'in'">Cơ quan ban hành<NInput v-model:value="value.issuer" size="small" /></label>
      <label v-if="kind === 'out'">Dãy số<NSelect v-model:value="value.series" :options="seriesOpts" clearable size="small" /></label>
      <label>{{ kind === 'in' ? 'Ngày văn bản từ' : 'Ban hành từ' }}
        <NDatePicker v-model:formatted-value="value[fromKey]" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable size="small" />
      </label>
      <label>đến ngày
        <NDatePicker v-model:formatted-value="value[toKey]" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable size="small" />
      </label>
      <label v-if="kind !== 'internal'">Độ mật<NSelect v-model:value="value.secrecy" :options="secrecyOpts" clearable size="small" /></label>
      <label>Hiệu lực<NSelect v-model:value="value.validity" :options="opts(meta?.validity)" clearable size="small" /></label>
      <label>Nhãn<NSelect v-model:value="value.tag" :options="tagOptions(meta)" clearable filterable size="small" /></label>
      <template v-if="fields.length">
        <label>Trường bổ sung<NSelect v-model:value="value.cf_code" :options="fields.map((f) => ({ value: f.code, label: f.label }))" clearable size="small" @update:value="value.cf_value = ''" /></label>
        <label v-if="field">Giá trị
          <NSelect v-if="field.field_type === 'select'" v-model:value="value.cf_value" :options="(field.options || []).map((o) => ({ value: o, label: o }))" clearable size="small" />
          <NDatePicker v-else-if="field.field_type === 'date'" v-model:formatted-value="value.cf_value" type="date" value-format="yyyy-MM-dd" format="dd/MM/yyyy" clearable size="small" />
          <NInput v-else v-model:value="value.cf_value" size="small" />
        </label>
      </template>
      <div class="das-actions">
        <BaseButton type="submit" size="sm">Tìm</BaseButton>
        <BaseButton variant="ghost" size="sm" @click="clear">Xóa điều kiện</BaseButton>
      </div>
    </form>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { NDatePicker, NInput, NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import { advQuery, fieldsFor, opts, tagOptions } from './docsFields';

const props = defineProps({
  kind: { type: String, required: true }, // in | out | internal
  meta: { type: Object, default: null },
  value: { type: Object, required: true } // sửa tại chỗ
});
const emit = defineEmits(['apply']);
const count = computed(() => Object.keys(advQuery(props.value)).length);
// Đang có điều kiện nâng cao (vd mở từ liên kết) thì tự mở khối.
const open = ref(count.value > 0);
const fromKey = computed(() => (props.kind === 'in' ? 'doc_from' : 'from'));
const toKey = computed(() => (props.kind === 'in' ? 'doc_to' : 'to'));
const fields = computed(() => fieldsFor(props.meta, props.kind));
const field = computed(() => fields.value.find((f) => f.code === props.value.cf_code));
// Máy chủ hiểu `secrecy=secret` là mọi văn bản mật.
const secrecyOpts = computed(() => [
  { value: 'normal', label: 'Thường' },
  { value: 'secret', label: 'Mọi văn bản mật' },
  { value: 'confidential', label: props.meta?.secrecy?.confidential || 'Mật' },
  { value: 'top_secret', label: props.meta?.secrecy?.top_secret || 'Tuyệt mật' }
]);
const seriesOpts = computed(() => [
  { value: 'CHUNG', label: 'Dãy số chung' },
  { value: 'MAT', label: 'Dãy số văn bản mật' },
  ...(props.meta?.separateSeries || []).map((code) => ({ value: code, label: `Dãy riêng: ${(props.meta?.types || []).find((t) => t.code === code)?.name || code}` }))
]);
function clear() {
  for (const k of Object.keys(props.value)) delete props.value[k];
  emit('apply');
}
</script>

<style scoped>
.das { margin-bottom: 12px; }
.das-toggle { display: inline-flex; gap: 6px; align-items: center; border: none; background: transparent; color: var(--accent-strong); font-weight: 600; font-size: 13px; padding: 4px 0; }
.das-body { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px; border: 1px solid var(--border); border-radius: var(--r-lg); background: var(--surface); padding: 12px; margin-top: 6px; }
.das-body label { display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; font-weight: 600; color: var(--ink-soft); min-width: 0; }
.das-actions { display: flex; gap: 8px; align-items: flex-end; }
</style>
