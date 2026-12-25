<template>
  <PrintSheet
    :open="open"
    landscape
    title="In lịch tiếp công dân tháng"
    :loading="loading"
    :error="error"
    :doc-title="`Lịch tiếp công dân tháng ${month.slice(5, 7)}/${month.slice(0, 4)}`"
    :doc-subtitle="`Địa điểm: Phòng Tiếp công dân, ${org.orgName}`"
    @close="$emit('close')"
  >
    <p v-if="kind" class="ps-italic ps-center">Chỉ gồm hình thức: {{ L(meta, 'reception_kind', kind) }}</p>
    <table class="ps-table">
      <thead>
        <tr><th>STT</th><th>Thứ, ngày</th><th>Thời gian</th><th>Hình thức</th><th>Người chủ trì tiếp</th><th>Người tiếp, thành phần</th><th>Địa điểm</th><th>Ghi chú</th></tr>
      </thead>
      <tbody>
        <tr v-for="(s, i) in rows" :key="s.id">
          <td class="ps-center">{{ i + 1 }}</td>
          <td>{{ weekdayName(s.date) }}, {{ fmtPrintDate(s.date) }}</td>
          <td class="ps-center">{{ s.start_time }}–{{ s.end_time }}</td>
          <td>{{ L(meta, 'reception_kind', s.kind) }}</td>
          <td>{{ s.host_name }}</td>
          <td>{{ (s.member_ids || []).map((id) => names.get(id)).filter(Boolean).join(', ') }}</td>
          <td>{{ s.location || '' }}</td>
          <td>{{ s.note || '' }}</td>
        </tr>
        <tr v-if="!rows.length"><td colspan="8" class="ps-center">Không có lịch</td></tr>
      </tbody>
    </table>
    <p>Ngoài lịch trên, Tổ Tiếp dân tiếp công dân thường xuyên trong giờ hành chính: Thứ Hai đến Thứ Sáu, sáng 07:30 đến 11:30, chiều 13:00 đến 17:00.</p>
    <SheetFoot :date-text="`${org.place}, ${fmtLongDate()}`" />
  </PrintSheet>
</template>

<script setup>
// Lịch tiếp công dân tháng để niêm yết (bỏ buổi đã hủy).
import { ref, watch } from 'vue';
import { api } from '@/api/client';
import { PrintSheet, fmtLongDate, fmtPrintDate, useOrgInfo } from '@/components/print';
import SheetFoot from './SheetFoot.vue';
import { L, loadUserNames, weekdayName } from './shared';

const props = defineProps({
  open: { type: Boolean, default: false },
  meta: { type: Object, default: null },
  month: { type: String, required: true },
  kind: { type: String, default: '' }
});
defineEmits(['close']);

const org = useOrgInfo();
const loading = ref(false);
const error = ref('');
const rows = ref([]);
const names = ref(new Map());

watch(() => props.open, async (o) => {
  rows.value = [];
  error.value = '';
  if (!o) return;
  loading.value = true;
  try {
    const [y, m] = props.month.split('-').map(Number);
    const qs = new URLSearchParams({ from: `${props.month}-01`, to: `${props.month}-${new Date(y, m, 0).getDate()}` });
    if (props.kind) qs.set('kind', props.kind);
    const [res, map] = await Promise.all([api.get(`/api/citizen/schedules?${qs.toString()}`), loadUserNames()]);
    names.value = map;
    rows.value = (res?.items || []).filter((s) => s.status !== 'cancelled');
  } catch (e) {
    error.value = e?.message || 'Không lấy được lịch tiếp công dân';
  } finally {
    loading.value = false;
  }
}, { immediate: true });
</script>
