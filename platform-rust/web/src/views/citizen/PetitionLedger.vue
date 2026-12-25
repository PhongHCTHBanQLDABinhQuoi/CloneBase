<template>
  <PrintSheet
    :open="open"
    landscape
    title="In sổ theo dõi đơn thư"
    :subtitle="bar"
    :loading="loading"
    :error="error"
    doc-title="Sổ theo dõi tiếp nhận, xử lý đơn thư"
    :doc-subtitle="range"
    @close="$emit('close')"
  >
    <p v-if="!complete" class="ps-bold ps-center">SỔ CHƯA ĐỦ: mới lấy được {{ rows.length }}/{{ total }} đơn — thu hẹp khoảng ngày để in theo đợt.</p>
    <p v-if="scope" class="ps-italic ps-center">{{ scope }}</p>
    <table class="ps-table">
      <thead>
        <tr>
          <th>STT</th><th>Số vào sổ</th><th>Ngày nhận</th><th style="width: 13%">Người đứng đơn</th><th style="width: 24%">Tóm tắt nội dung</th>
          <th>Phân loại</th><th>Nguồn</th><th>Trạng thái, kết quả</th><th>Hạn</th><th>Người xử lý</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(p, i) in rows" :key="p.id">
          <td class="ps-center">{{ i + 1 }}</td>
          <td>{{ p.code }}</td>
          <td>{{ fmtPrintDate(p.received_date) }}</td>
          <td>{{ p.petitioner }}</td>
          <td>{{ p.summary }}</td>
          <td>{{ catLabel(meta, p) }}</td>
          <td>{{ shortLabel(L(meta, 'source', p.source)) }}</td>
          <td>{{ L(meta, 'status', p.status) }}{{ p.result_kind ? `: ${L(meta, 'result', p.result_kind)}` : '' }}{{ p.closed_at ? `, ${fmtPrintDate(p.closed_at)}` : '' }}</td>
          <td>{{ fmtPrintDate(p.due) }}</td>
          <td>{{ p.handler_name || '' }}</td>
        </tr>
        <tr v-if="!rows.length"><td colspan="10" class="ps-center">Không có dữ liệu</td></tr>
      </tbody>
    </table>
  </PrintSheet>
</template>

<script setup>
// Sổ theo dõi tiếp nhận, xử lý đơn thư (10 cột). Người đứng đơn là đúng chuỗi máy chủ trả (đã che theo quyền).
import { computed, ref, watch } from 'vue';
import { PrintSheet, fmtPrintDate } from '@/components/print';
import { L, catLabel, fetchAllPages, shortLabel } from './shared';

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

const bar = computed(() => (loading.value ? 'Đang lấy đủ sổ…' : `Khổ A4 ngang · ${rows.value.length} đơn`));
const range = computed(() => {
  const { from, to } = props.params;
  return from || to ? `Đơn nhận từ ngày ${fmtPrintDate(from) || '…'} đến ngày ${fmtPrintDate(to) || '…'}` : '';
});

watch(() => props.open, async (o) => {
  rows.value = [];
  error.value = '';
  if (!o) return;
  loading.value = true;
  try {
    const { sort, ...params } = props.params; // sổ luôn xếp theo ngày nhận
    const res = await fetchAllPages('/api/citizen/petitions', params);
    rows.value = res.items.slice().reverse();
    total.value = res.total;
    complete.value = res.complete;
  } catch (e) {
    error.value = e?.message || 'Không lấy được dữ liệu sổ đơn thư';
  } finally {
    loading.value = false;
  }
}, { immediate: true });
</script>
