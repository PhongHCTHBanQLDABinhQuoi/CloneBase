<!-- Bản in báo cáo nộp cấp trên: cơ quan chủ quản, tên Ban, ngày lập, tiêu đề, kỳ, đơn vị tính, hai ô chữ ký. -->
<template>
  <PrintSheet
    :open="open"
    landscape
    :title="heading"
    :subtitle="notice"
    :file-title="heading"
    :doc-title="heading"
    :doc-subtitle="period"
    :place="org.place"
    :date-text="dateText"
    @close="$emit('close')"
  >
    <div v-if="unitText" class="ipm-pr-unit ps-italic">{{ unitText }}</div>
    <template v-for="(s, i) in sections" :key="i">
      <div v-if="s.heading" class="ps-sec-title">{{ s.heading }}</div>
      <table :class="['ps-table', 'ipm-pr-table', { 'ps-compact': s.columns.length > 10, 'ipm-pr-dense': s.columns.length > 12 }]">
        <colgroup>
          <col v-for="c in s.columns" :key="c.key" :style="c.key === 'name' ? { width: s.columns.length > 12 ? '11%' : '20%' } : null" />
        </colgroup>
        <thead>
          <tr><th v-for="c in s.columns" :key="c.key">{{ c.label }}</th></tr>
        </thead>
        <tbody>
          <tr v-for="(r, j) in s.rows" :key="j" :class="{ 'ps-bold': r.total }">
            <td v-for="c in s.columns" :key="c.key" :class="c.num ? 'ps-right' : ''">{{ r.cells[c.key] }}</td>
          </tr>
          <tr v-if="!s.rows.length"><td :colspan="s.columns.length" class="ps-center">Không có dữ liệu theo điều kiện đã chọn</td></tr>
        </tbody>
      </table>
    </template>
    <PrintSignatures
      :columns="[
        { title: 'NGƯỜI LẬP BIỂU', note: '(Ký, ghi rõ họ tên)' },
        { title: 'THỦ TRƯỞNG ĐƠN VỊ', note: '(Ký, ghi rõ họ tên, đóng dấu)' }
      ]"
    />
  </PrintSheet>
</template>

<script setup>
import { PrintSheet, PrintSignatures, useOrgInfo } from '@/components/print';

defineProps({
  open: { type: Boolean, default: false },
  heading: { type: String, default: '' },
  period: { type: String, default: '' },
  unitText: { type: String, default: '' },
  dateText: { type: String, default: '' },
  notice: { type: String, default: '' },
  /** [{ heading?, columns: [{ key, label, num }], rows: [{ cells, total? }] }] */
  sections: { type: Array, default: () => [] }
});
defineEmits(['close']);

const org = useOrgInfo();
</script>

<style scoped>
.ipm-pr-unit { text-align: right; font-size: 11pt; margin-bottom: 4px; }
.ipm-pr-table td { white-space: pre-wrap; }
.ipm-pr-table .ps-right { white-space: nowrap; }
/* Báo cáo 15–20 cột phải lọt khổ A4 ngang: chữ nhỏ hơn, chỉ ngắt giữa chữ khi không còn cách nào. */
.ipm-pr-table.ipm-pr-dense th,
.ipm-pr-table.ipm-pr-dense td { font-size: 7.5pt !important; padding: 2px !important; overflow-wrap: break-word; word-break: normal; }
</style>
