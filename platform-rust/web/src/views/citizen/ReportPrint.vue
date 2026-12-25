<template>
  <PrintSheet
    :open="open && !!report"
    title="In báo cáo định kỳ"
    doc-no="        /BC-BQLDA"
    :place="org.place"
    :date-text="fmtLongDate()"
    doc-title="Báo cáo"
    @close="$emit('close')"
  >
    <template v-if="report">
      <p class="ps-center ps-bold">Kết quả công tác tiếp công dân, xử lý đơn thư<br />{{ report.range?.label }}</p>
      <table class="ps-table">
        <thead><tr><th>Chỉ tiêu</th><th>Số liệu</th><th>Đơn vị</th></tr></thead>
        <tbody>
          <template v-for="(r, i) in report.rows || []" :key="i">
            <tr v-if="r.group"><td colspan="3" class="ps-bold">{{ r.label }}</td></tr>
            <tr v-else><td>{{ r.label }}</td><td class="ps-right ps-bold">{{ r.value }}</td><td>{{ r.note }}</td></tr>
          </template>
        </tbody>
      </table>
      <p class="ps-sec-title">Theo loại đơn</p>
      <table class="ps-table ps-compact">
        <thead><tr><th v-for="c in COLS" :key="c[0]">{{ c[1] }}</th></tr></thead>
        <tbody>
          <tr v-for="x in report.byType || []" :key="x.category">
            <td v-for="c in COLS" :key="c[0]" :class="{ 'ps-right': c[0] !== 'label' }">{{ x[c[0]] }}</td>
          </tr>
        </tbody>
      </table>
      <SheetFoot :receivers="['UBND phường Bình Quới;', 'Giám đốc Ban;', 'Lưu: VT, HCTH.']" />
    </template>
  </PrintSheet>
</template>

<script setup>
// Báo cáo định kỳ theo thể thức văn bản — số liệu tổng hợp đúng như màn hình (không có dữ liệu công dân).
import { PrintSheet, fmtLongDate, useOrgInfo } from '@/components/print';
import SheetFoot from './SheetFoot.vue';

defineProps({
  open: { type: Boolean, default: false },
  report: { type: Object, default: null }
});
defineEmits(['close']);
const org = useOrgInfo();
const COLS = [
  ['label', 'Loại đơn'], ['total', 'Tổng số'], ['prior', 'Kỳ trước chuyển sang'], ['incoming', 'Tiếp nhận trong kỳ'], ['resolved', 'Đã giải quyết'],
  ['closed_other', 'Kết thúc khác'], ['open', 'Đang giải quyết'], ['on_time', 'Đúng hạn'], ['late', 'Quá hạn']
];
</script>
