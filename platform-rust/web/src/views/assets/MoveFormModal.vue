<template>
  <FieldsModal
    :open="open"
    title="Lập biên bản biến động tài sản"
    :fields="fields"
    :initial="initial"
    :loading="busy"
    ok-text="Lập biên bản"
    width="760px"
    @close="$emit('close')"
    @submit="save"
  />
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import FieldsModal from './FieldsModal.vue';
import { assetsApi } from '@/api/assets';
import { opts, rowOpts, useAction } from './assetsShared';
import { todayIso } from '@/utils/format';

const props = defineProps({
  open: { type: Boolean, default: false },
  meta: { type: Object, required: true },
  type: { type: String, default: 'allocate' },
  assets: { type: Array, default: () => [] } // tài sản chọn sẵn [{id, code, name}]
});
const emit = defineEmits(['close', 'saved']);
const { busy, run, toast } = useAction();
const pool = ref([]);

watch(() => props.open, async (open) => {
  if (!open) return;
  pool.value = [...props.assets];
  if (props.assets.length && props.type === 'report') return;
  try {
    const res = await assetsApi.list({ size: 1000 });
    const seen = new Set(res.items.map((a) => a.id));
    pool.value = [...props.assets.filter((a) => !seen.has(a.id)), ...res.items];
  } catch (e) {
    toast.push(e.message, 'danger');
  }
}, { immediate: true });

const initial = computed(() => ({
  type: props.type,
  move_date: todayIso(),
  asset_ids: props.assets.map((a) => a.id),
  repair_kind: 'repair',
  report_kind: 'broken'
}));

const fields = computed(() => {
  const m = props.meta;
  const types = opts(m.moveType).filter((o) => m.perm?.manage || o.value === 'report');
  const is = (...t) => (f) => t.includes(f.type);
  return [
    { name: 'type', label: 'Nghiệp vụ', type: 'select', options: types, required: true },
    { name: 'move_date', label: 'Ngày lập', type: 'date' },
    { name: 'asset_ids', label: 'Tài sản', type: 'select', multiple: true, required: true, full: true, options: pool.value.map((a) => ({ value: a.id, label: `${a.code} — ${a.name}` })) },
    { name: 'to_user_id', label: 'Người nhận', type: 'user', when: is('allocate', 'transfer'), hint: 'Người nhận phải xác nhận đã nhận' },
    { name: 'to_dept_id', label: 'Phòng nhận', type: 'dept', when: is('allocate', 'transfer') },
    { name: 'to_location_id', label: 'Địa điểm đến', type: 'select', options: rowOpts(m.locations), when: is('allocate', 'transfer', 'revoke') },
    { name: 'giver_id', label: 'Người giao', type: 'user', when: is('allocate', 'transfer', 'revoke') },
    { name: 'receiver_id', label: 'Người nhận biên bản', type: 'user', when: is('revoke') },
    { name: 'report_kind', label: 'Báo', type: 'select', options: [{ value: 'broken', label: 'Hỏng' }, { value: 'lost', label: 'Mất' }], when: is('report'), required: true },
    { name: 'repair_kind', label: 'Hình thức', type: 'select', options: [{ value: 'repair', label: 'Sửa chữa' }, { value: 'maintenance', label: 'Bảo dưỡng' }], when: is('repair') },
    { name: 'vendor', label: 'Đơn vị thực hiện', when: is('repair'), max: 300 },
    { name: 'assignee_id', label: 'Người theo dõi (giao công việc)', type: 'user', when: is('repair') },
    { name: 'cost', label: 'Chi phí (đồng)', type: 'money', when: is('repair', 'dispose') },
    { name: 'decision_no', label: 'Số quyết định', when: is('dispose'), required: true, max: 100 },
    { name: 'decision_date', label: 'Ngày quyết định', type: 'date', when: is('dispose') },
    { name: 'method', label: 'Hình thức thanh lý', when: is('dispose'), max: 200 },
    { name: 'recovery_value', label: 'Giá trị thu hồi (đồng)', type: 'money', when: is('dispose') },
    { name: 'reason', label: 'Lý do / nội dung', type: 'textarea', max: 2000 },
    { name: 'note', label: 'Ghi chú', type: 'textarea', max: 2000 }
  ];
});

async function save(body) {
  const payload = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== null));
  const res = await run(() => assetsApi.createMove(payload));
  if (!res) return;
  toast.push(`Đã lập biên bản ${res.code}${res.status === 'pending' ? ' — chờ xác nhận' : ''}`, 'ok');
  emit('saved', res.id);
}
</script>
