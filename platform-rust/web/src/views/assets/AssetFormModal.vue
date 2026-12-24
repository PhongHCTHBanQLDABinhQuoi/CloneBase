<template>
  <FieldsModal
    :open="open"
    :title="asset ? `Sửa tài sản ${asset.code}` : 'Ghi tăng tài sản'"
    :fields="fields"
    :initial="initial"
    :loading="busy"
    width="760px"
    @close="$emit('close')"
    @submit="save"
  />
</template>

<script setup>
import { computed } from 'vue';
import FieldsModal from './FieldsModal.vue';
import { assetsApi } from '@/api/assets';
import { opts, rowOpts, useAction } from './assetsShared';

const props = defineProps({
  open: { type: Boolean, default: false },
  asset: { type: Object, default: null },
  meta: { type: Object, required: true }
});
const emit = defineEmits(['close', 'saved']);
const { busy, run, toast } = useAction();

const fields = computed(() => {
  const m = props.meta;
  const statuses = opts(m.status).filter((o) => ['in_use', 'unused', 'broken', 'pending_disposal'].includes(o.value));
  const f = [
    { name: 'name', label: 'Tên tài sản', required: true, full: true, max: 300 },
    { name: 'category_id', label: 'Loại tài sản', type: 'select', options: rowOpts(m.categories), required: true },
    { name: 'code', label: 'Mã tài sản', hint: 'Để trống để hệ thống tự sinh', max: 40 },
    { name: 'spec', label: 'Quy cách, thông số', type: 'textarea', max: 2000 },
    { name: 'serial_no', label: 'Số seri', max: 100 },
    { name: 'origin_country', label: 'Nước sản xuất', max: 100 },
    { name: 'manufacture_year', label: 'Năm sản xuất', type: 'number', min: 1900, maxValue: 2100 },
    { name: 'purchase_date', label: 'Ngày mua', type: 'date' },
    { name: 'in_use_date', label: 'Ngày đưa vào sử dụng', type: 'date' },
    { name: 'original_cost', label: 'Nguyên giá (đồng)', type: 'money' },
    { name: 'source_id', label: 'Nguồn hình thành', type: 'select', options: rowOpts(m.sources) },
    { name: 'supplier', label: 'Nhà cung cấp', max: 200 },
    { name: 'voucher_no', label: 'Số chứng từ', max: 100 },
    { name: 'voucher_date', label: 'Ngày chứng từ', type: 'date' },
    { name: 'warranty_until', label: 'Hạn bảo hành', type: 'date' },
    { name: 'quantity', label: 'Số lượng', type: 'number', min: 1, maxValue: 1000000 },
    { name: 'unit', label: 'Đơn vị tính', max: 30 },
    { name: 'department_id', label: 'Phòng sử dụng', type: 'dept' },
    { name: 'holder_id', label: 'Người sử dụng', type: 'user' },
    { name: 'location_id', label: 'Địa điểm', type: 'select', options: rowOpts(m.locations) },
    { name: 'status', label: 'Tình trạng', type: 'select', options: statuses },
    { name: 'depreciation_rate', label: 'Tỷ lệ hao mòn (%/năm)', type: 'number', maxValue: 100, hint: 'Trống = theo loại tài sản' },
    { name: 'useful_life_years', label: 'Thời gian sử dụng (năm)', type: 'number', maxValue: 200 },
    { name: 'opening_depreciation', label: 'Hao mòn lũy kế đầu kỳ', type: 'money' },
    { name: 'opening_year', label: 'Năm của số dư đầu kỳ', type: 'number', min: 1900, maxValue: 2100 },
    { name: 'maintenance_months', label: 'Chu kỳ bảo dưỡng (tháng)', type: 'number', maxValue: 120 },
    { name: 'last_maintenance_date', label: 'Bảo dưỡng gần nhất', type: 'date' },
    { name: 'next_maintenance_date', label: 'Hạn bảo dưỡng kế tiếp', type: 'date' },
    { name: 'note', label: 'Ghi chú', type: 'textarea', max: 2000 }
  ];
  // Tài sản đang sửa/đã ghi giảm: không cho đổi tình trạng ở đây.
  return props.asset && !['in_use', 'unused', 'broken', 'pending_disposal'].includes(props.asset.status)
    ? f.filter((x) => x.name !== 'status')
    : f;
});

const initial = computed(() => props.asset);

async function save(body) {
  let payload = body;
  if (props.asset) {
    // Chỉ gửi trường đã đổi
    payload = Object.fromEntries(Object.entries(body).filter(([k, v]) => v !== (props.asset[k] === '' ? null : props.asset[k] ?? null)));
    if (!Object.keys(payload).length) return emit('close');
  } else {
    payload = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== null));
  }
  const res = await run(() => (props.asset ? assetsApi.update(props.asset.id, payload) : assetsApi.create(payload)), props.asset ? 'Đã lưu thay đổi' : 'Đã ghi tăng tài sản');
  if (!res) return;
  if (res.warning) toast.push(res.warning, 'warn', 6000);
  emit('saved', res.id ?? props.asset?.id);
}
</script>
