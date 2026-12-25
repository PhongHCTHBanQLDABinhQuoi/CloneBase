<template>
  <PrintSheet
    :open="open"
    :landscape="true"
    :title="`In danh sách xếp loại năm ${year}`"
    :file-title="`kpi-xep-loai-nam-${year}`"
    :subtitle="`Danh sách xếp loại chất lượng viên chức, người lao động năm ${year} · Khổ A4 ngang`"
    :doc-title="`DANH SÁCH XẾP LOẠI CHẤT LƯỢNG VIÊN CHỨC, NGƯỜI LAO ĐỘNG NĂM ${year}`"
    @close="$emit('close')"
  >
    <table class="ps-table ps-compact">
      <thead>
        <tr>
          <th style="width: 4%">STT</th>
          <th style="width: 17%">Họ và tên</th>
          <th style="width: 14%">Phòng</th>
          <th v-for="q in [1, 2, 3, 4]" :key="q" style="width: 6.5%">Quý {{ KPI_ROMAN[q] }}</th>
          <th style="width: 7%">Điểm năm</th>
          <th style="width: 8%">Theo tính toán</th>
          <th style="width: 8%">Tự xếp loại</th>
          <th style="width: 8%">Lãnh đạo đề xuất</th>
          <th style="width: 9%">Xếp loại năm</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(r, i) in rows" :key="r.id || r.user_id || i">
          <td class="ps-center">{{ i + 1 }}</td>
          <td>
            <b>{{ r.full_name }}</b>
            <div v-if="r.title || r.position_name" style="font-size: 9pt">{{ r.title || r.position_name }}</div>
          </td>
          <td>{{ r.department_name || '' }}</td>
          <td v-for="q in [1, 2, 3, 4]" :key="q" class="ps-center">{{ qScore(r, q) }}</td>
          <td class="ps-center ps-bold">{{ fmtKpiScore(r.score) }}</td>
          <td class="ps-center">
            {{ shortRank(r.computed_rank) }}
            <div v-if="r.reasons?.length" style="font-size: 8.5pt; font-style: italic">có điều chỉnh</div>
          </td>
          <td class="ps-center">{{ shortRank(r.self_rank) }}</td>
          <td class="ps-center">{{ shortRank(r.leader_rank) }}</td>
          <td class="ps-center ps-bold">{{ r.final_rank ? shortRank(r.final_rank) : 'Chưa duyệt' }}</td>
        </tr>
        <tr v-if="!rows.length">
          <td colspan="12" class="ps-center">Chưa có phiếu đánh giá năm</td>
        </tr>
      </tbody>
    </table>

    <PrintSignatures :columns="signatures" :space-height="72" />
  </PrintSheet>
</template>

<script setup>
import { computed } from 'vue';
import { PrintSheet, PrintSignatures } from '@/components/print';
import { KPI_PRINT_RANK, KPI_ROMAN, fmtKpiScore } from './kpiPrintConstants';

defineProps({
  open: { type: Boolean, default: false },
  year: { type: [Number, String], default: '' },
  rows: { type: Array, default: () => [] }
});

defineEmits(['close']);

function qScore(row, q) {
  const it = (row.quarters || []).find((x) => x.quarter === q);
  return it && it.score !== null && it.score !== undefined ? fmtKpiScore(it.score) : '—';
}

function shortRank(rk) {
  return KPI_PRINT_RANK[rk]?.short || '';
}

const signatures = computed(() => [
  null,
  {
    date: 'Bình Quới, ngày …… tháng …… năm ……',
    title: 'GIÁM ĐỐC'
  }
]);
</script>
