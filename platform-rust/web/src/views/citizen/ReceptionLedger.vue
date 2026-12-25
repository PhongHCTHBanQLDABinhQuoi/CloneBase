<template>
  <PrintSheet
    :open="open"
    landscape
    title="In sổ tiếp công dân"
    :subtitle="bar"
    :loading="loading"
    :error="error"
    doc-title="Sổ tiếp công dân"
    :doc-subtitle="range"
    @close="$emit('close')"
  >
    <p v-if="!complete" class="ps-bold ps-center">SỔ CHƯA ĐỦ: mới lấy được {{ rows.length }}/{{ total }} lượt — thu hẹp khoảng ngày để in theo đợt.</p>
    <p v-if="scope" class="ps-italic ps-center">{{ scope }}</p>
    <table class="ps-table">
      <thead>
        <tr>
          <th>STT</th><th>Ngày tiếp</th><th style="width: 19%">Họ tên, địa chỉ, số CCCD</th><th style="width: 26%">Nội dung</th>
          <th>Phân loại</th><th>Hướng xử lý</th><th>Người tiếp</th><th>Ghi chú</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(x, i) in rows" :key="x.id">
          <td class="ps-center">{{ i + 1 }}</td>
          <td>{{ fmtPrintDateTime(x.received_at) }}</td>
          <td>
            <div>{{ x.full_name }}</div>
            <div v-if="x.address">{{ x.address }}</div>
            <div v-if="x.id_number">CCCD: {{ x.id_number }}</div>
            <div v-if="x.is_group">Đoàn {{ x.group_size }} người{{ repNames(x) ? `, đại diện: ${repNames(x)}` : '' }}</div>
          </td>
          <td>{{ x.content }}</td>
          <td>{{ L(meta, 'reception_category', x.category) }}</td>
          <td>{{ L(meta, 'reception_result', x.result) }}{{ x.petition_code ? `; đơn ${x.petition_code}` : '' }}</td>
          <td>{{ [x.host_name, x.receiver_name].filter(Boolean).join(', ') }}</td>
          <td>{{ x.code }}</td>
        </tr>
        <tr v-if="!rows.length"><td colspan="8" class="ps-center">Không có dữ liệu</td></tr>
      </tbody>
    </table>
    <p class="ps-note">Cột "Nội dung" ghi theo phần tóm lược của sổ (tối đa 240 ký tự); nội dung đầy đủ xem ở từng lượt tiếp.</p>
  </PrintSheet>
</template>

<script setup>
// Sổ tiếp công dân (8 cột). Chỉ dùng đúng dữ liệu máy chủ đã che theo quyền; chỉ mở cho người có quyền tiếp nhận.
import { computed, ref, watch } from 'vue';
import { PrintSheet, fmtPrintDate, fmtPrintDateTime } from '@/components/print';
import { L, fetchAllPages } from './shared';

const props = defineProps({
  open: { type: Boolean, default: false },
  meta: { type: Object, default: null },
  params: { type: Object, default: () => ({}) },
  scope: { type: String, default: '' }
});
defineEmits(['close']);

const loading = ref(false);
const error = ref('');
const rows = ref([]);
const total = ref(0);
const complete = ref(true);

const bar = computed(() => (loading.value ? 'Đang lấy đủ sổ…' : `Khổ A4 ngang · ${rows.value.length} lượt tiếp`));
const range = computed(() => {
  const { from, to } = props.params;
  return from || to ? `Từ ngày ${fmtPrintDate(from) || '…'} đến ngày ${fmtPrintDate(to) || '…'}` : '';
});
const repNames = (x) => (x.representatives || []).map((p) => p.full_name).filter(Boolean).join(', ');

watch(() => props.open, async (o) => {
  rows.value = [];
  error.value = '';
  if (!o) return;
  loading.value = true;
  try {
    const res = await fetchAllPages('/api/citizen/receptions', props.params);
    rows.value = res.items.slice().reverse(); // máy chủ trả mới nhất trước; sổ ghi theo thời gian tăng dần
    total.value = res.total;
    complete.value = res.complete;
  } catch (e) {
    error.value = e?.message || 'Không lấy được dữ liệu sổ tiếp công dân';
  } finally {
    loading.value = false;
  }
}, { immediate: true });
</script>
