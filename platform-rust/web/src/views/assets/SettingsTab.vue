<template>
  <StateView :state="state" :message="error" @retry="load()">
    <dl v-if="data" class="kv">
      <template v-for="f in fields" :key="f.name"><dt>{{ f.label }}</dt><dd>{{ show(f) }}<div v-if="f.hint" class="faint">{{ f.hint }}</div></dd></template>
    </dl>
    <BaseButton v-if="meta.perm?.manage" size="sm" @click="open = true">Sửa cấu hình</BaseButton>
  </StateView>
  <section class="info-banner perms">
    <div>
      <b>Ai được làm gì</b>
      <ul>
        <li>Quản lý tài sản (ghi tăng, cấp phát, thu hồi, thanh lý, kiểm kê): gán vai trò <b>Quản lý tài sản công</b> tại Quản trị hệ thống → Tài khoản.</li>
        <li>Lãnh đạo có quyền xem toàn bộ sẽ thấy tất cả tài sản; trưởng, phó phòng thấy tài sản của phòng mình.</li>
        <li>Phòng Kế hoạch - Tài chính tham gia qua tổ kiểm kê.</li>
      </ul>
    </div>
  </section>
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
  { name: 'code_pattern', label: 'Mẫu mã tài sản', hint: 'Biến: {prefix} tiền tố của loại, {yyyy}/{yy} năm sử dụng, {seq:4} số thứ tự 4 chữ số đếm riêng theo tiền tố và năm. Ví dụ {prefix}-{yyyy}-{seq:4} → MT-2026-0001', max: 60 },
  { name: 'first_year_rule', label: 'Quy tắc hao mòn năm đầu', type: 'select', options: opts(props.meta.firstYearRules), full: true, hint: 'Xác nhận quy tắc với Phòng Kế hoạch - Tài chính theo Thông tư 23/2023/TT-BTC trước khi chốt.' },
  { name: 'fixed_threshold', label: 'Ngưỡng nguyên giá TSCĐ', type: 'money' },
  { name: 'maintenance_remind_days', label: 'Nhắc bảo dưỡng trước (ngày)', type: 'number', maxValue: 90 },
  { name: 'store_location_id', label: 'Kho mặc định', type: 'select', options: rowOpts(props.meta.locations) },
  { name: 'qr_base_url', label: 'Địa chỉ hệ thống in trên mã QR', max: 200, hint: 'Đổi địa chỉ sau khi đã in tem: tem cũ vẫn tra được theo mã nhưng liên kết trên tem có thể sai — nên in lại.' },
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
.perms { margin-top: 16px; }
.perms ul { margin: 6px 0 0; padding-left: 18px; }
.kv dt { color: var(--ink-faint); }
.kv dd { margin: 0; overflow-wrap: anywhere; }
@media (max-width: 560px) { .kv { grid-template-columns: 1fr; gap: 2px; } }
</style>
