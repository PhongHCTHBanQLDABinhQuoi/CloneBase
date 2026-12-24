<template>
  <StateView :state="state" :message="error" @retry="load()">
    <dl v-if="data" class="kv">
      <template v-for="f in fields" :key="f.name"><dt>{{ f.label }}</dt><dd>{{ show(f) }}</dd></template>
    </dl>
    <BaseButton v-if="meta.perm?.manage" size="sm" @click="open = true">Sửa cấu hình</BaseButton>
  </StateView>
  <FieldsModal :open="open" title="Cấu hình tài sản" :fields="fields" :initial="initial" :loading="busy" @close="open = false" @submit="save" />
</template>

<script setup>
import { computed, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StateView from '@/components/shared/StateView.vue';
import FieldsModal from './FieldsModal.vue';
import { assetsApi } from '@/api/assets';
import { dash, fmtMoney, opts, rowOpts, useAction, useLoader } from './assetsShared';

const props = defineProps({ meta: { type: Object, required: true } });
const emit = defineEmits(['changed']);
const { busy, run } = useAction();
const { data, state, error, load } = useLoader(() => assetsApi.settings());
const open = ref(false);
load();

const fields = computed(() => [
  { name: 'code_pattern', label: 'Mẫu mã tài sản', hint: 'Biến: {prefix} {yyyy} {yy} {seq:4}', max: 60 },
  { name: 'first_year_rule', label: 'Quy tắc hao mòn năm đầu', type: 'select', options: opts(props.meta.firstYearRules), full: true },
  { name: 'fixed_threshold', label: 'Ngưỡng nguyên giá TSCĐ', type: 'money' },
  { name: 'maintenance_remind_days', label: 'Nhắc bảo dưỡng trước (ngày)', type: 'number', maxValue: 90 },
  { name: 'store_location_id', label: 'Kho mặc định', type: 'select', options: rowOpts(props.meta.locations) },
  { name: 'qr_base_url', label: 'Địa chỉ hệ thống in trên mã QR', max: 200 },
  { name: 'place_name', label: 'Địa danh ghi trên biên bản', max: 100 }
]);
const initial = computed(() => {
  if (!data.value) return null;
  const d = data.value;
  return { ...d, fixed_threshold: Number(d.fixed_threshold) || 0, maintenance_remind_days: Number(d.maintenance_remind_days) || 0, store_location_id: Number(d.store_location_id) || null };
});
function show(f) {
  const v = data.value[f.name];
  if (f.options) return f.options.find((o) => String(o.value) === String(v))?.label || '—';
  return f.type === 'money' ? fmtMoney(v) : dash(v);
}
async function save(body) {
  // Chuỗi trống = đặt lại mặc định
  const payload = Object.fromEntries(Object.entries(body).map(([k, v]) => [k, v === null && ['code_pattern', 'qr_base_url', 'place_name'].includes(k) ? '' : v]).filter(([, v]) => v !== null));
  if (await run(() => assetsApi.saveSettings(payload), 'Đã lưu cấu hình')) {
    open.value = false;
    load(true);
    emit('changed');
  }
}
</script>

<style scoped>
.kv { display: grid; grid-template-columns: 240px 1fr; gap: 9px 14px; font-size: 13.5px; }
.kv dt { color: var(--ink-faint); }
.kv dd { margin: 0; overflow-wrap: anywhere; }
@media (max-width: 560px) { .kv { grid-template-columns: 1fr; gap: 2px; } }
</style>
