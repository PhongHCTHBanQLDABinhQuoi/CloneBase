<template>
  <PrintSheet
    :open="open"
    :landscape="true"
    :title="`In bảng sản phẩm Quý ${KPI_ROMAN[s.quarter] || ''}/${s.year || ''}`"
    :file-title="`kpi-san-pham-Q${s.quarter || ''}-${s.year || ''}-${s.id || ''}`"
    :subtitle="`Bảng thống kê danh mục thực hiện nhiệm vụ chuẩn (Phụ lục 4) · Khổ A4 ngang`"
    form-code="Phụ lục 4"
    doc-title="BẢNG THỐNG KÊ DANH MỤC THỰC HIỆN NHIỆM VỤ CHUẨN"
    :doc-subtitle="`Quý ${KPI_ROMAN[s.quarter] || ''} năm ${s.year || ''}`"
    @close="$emit('close')"
  >
    <template v-if="data">
      <p style="margin-bottom: 8px">
        Họ và tên: <b>{{ s.full_name }}</b><span v-if="s.department_name">; đơn vị: {{ s.department_name }}</span>
      </p>

      <table class="ps-table ps-compact">
        <thead>
          <tr>
            <th style="width: 4%">(1)<br />Stt</th>
            <th>(2)<br />Tên công việc</th>
            <th style="width: 7%">(3)<br />Điểm chuẩn</th>
            <th style="width: 7%">(4)<br />Hệ số độ khó</th>
            <th style="width: 8%">(5)<br />Điểm quy đổi tối đa</th>
            <th style="width: 7%">(6)<br />Tiến độ %</th>
            <th style="width: 7%">(7)<br />Kết quả %</th>
            <th style="width: 7%">(8)<br />Điểm thực hiện</th>
            <th style="width: 8%">(9)<br />Điểm quy đổi thực tế</th>
            <th style="width: 7%">(10)<br />Vượt yêu cầu</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(it, i) in c.items || []" :key="it.id || i">
            <td class="ps-center">{{ i + 1 }}</td>
            <td>
              <div>{{ it.name }}</div>
              <div v-if="metaLine(it)" style="font-size: 8.5pt; color: #333">
                {{ metaLine(it) }}
              </div>
            </td>
            <td class="ps-right">{{ fmtKpiScore(it.std_points) }}</td>
            <td class="ps-right">{{ it.difficulty != null ? `${Math.round(Number(it.difficulty))}%` : '' }}</td>
            <td class="ps-right">{{ fmtKpiScore(it.calc?.maxPts) }}</td>
            <td class="ps-right">{{ it.calc?.progress == null ? '—' : `${Math.round(Number(it.calc.progress))}%` }}</td>
            <td class="ps-right">{{ it.result_pct == null ? 'Chưa đánh giá' : `${Math.round(Number(it.result_pct))}%` }}</td>
            <td class="ps-right">{{ fmtKpiScore(it.calc?.exec) }}</td>
            <td class="ps-right ps-bold">{{ fmtKpiScore(it.calc?.actual) }}</td>
            <td class="ps-center">{{ it.calc?.exceed ? 'X' : '' }}</td>
          </tr>
          <tr class="ps-bold">
            <td />
            <td>Tổng cộng</td>
            <td />
            <td />
            <td class="ps-right">A = {{ fmtKpiScore(c.A) }}</td>
            <td />
            <td />
            <td />
            <td class="ps-right">B = {{ fmtKpiScore(c.B) }}</td>
            <td class="ps-center">{{ c.exceedCount ?? 0 }}</td>
          </tr>
        </tbody>
      </table>

      <p style="margin-top: 8px">
        KPI = B/A × {{ cfg.kpiMax ?? 100 }} = <b>{{ fmtKpiScore(c.kpi) }}</b>;
        điểm thưởng: {{ fmtKpiScore(c.bonus) }};
        tiêu chuẩn chung: {{ c.general === null || c.general === undefined ? '……' : fmtKpiScore(c.general) }};
        tổng điểm: <b>{{ fmtKpiScore(c.total) }}</b>.
      </p>

      <PrintSignatures :columns="signatures" :space-height="72" />
    </template>
  </PrintSheet>
</template>

<script setup>
import { computed } from 'vue';
import { PrintSheet, PrintSignatures, fmtPrintDate } from '@/components/print';
import { KPI_ROMAN, fmtKpiScore } from './kpiPrintConstants';

const props = defineProps({
  open: { type: Boolean, default: false },
  data: { type: Object, default: null }
});

defineEmits(['close']);

const s = computed(() => props.data?.sheet || {});
const c = computed(() => props.data?.calc || {});
const cfg = computed(() => props.data?.calc?.config || {});

function metaLine(it) {
  return [
    it.output,
    it.due_date ? `hạn ${fmtPrintDate(it.due_date)}` : '',
    it.done_date ? `xong ${fmtPrintDate(it.done_date)}` : '',
    it.calc?.late ? `chậm ${it.calc.late} ngày làm việc` : '',
    it.outstanding ? `đề xuất thưởng ${fmtKpiScore(it.calc?.bonus)}` : '',
    it.task_id ? `công việc #${it.task_id}` : ''
  ]
    .filter(Boolean)
    .join(', ');
}

const signatures = computed(() => [
  {
    title: 'XÁC NHẬN CỦA LÃNH ĐẠO, ĐƠN VỊ',
    name: props.data?.confirmed_by_name || ''
  },
  {
    title: 'CÁ NHÂN LẬP DANH MỤC SẢN PHẨM CÔNG VIỆC',
    name: s.value.full_name || ''
  }
]);
</script>
