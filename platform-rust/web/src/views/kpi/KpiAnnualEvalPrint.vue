<template>
  <PrintSheet
    :open="open"
    :title="`In Phiếu đánh giá năm ${a.year || ''} — ${a.full_name || ''}`"
    :file-title="`kpi-phieu-danh-gia-nam-${a.year || ''}-${a.id || ''}`"
    :subtitle="`Phiếu đánh giá và phân loại viên chức, người lao động · Khổ A4 dọc`"
    :doc-title="`PHIẾU ĐÁNH GIÁ VÀ PHÂN LOẠI VIÊN CHỨC, NGƯỜI LAO ĐỘNG`"
    :doc-subtitle="`Năm ${a.year || ''}`"
    @close="$emit('close')"
  >
    <template v-if="data">
      <div style="margin: 8px 0 10px; line-height: 1.55">
        <div>Họ và tên: <b>{{ a.full_name }}</b></div>
        <div>Chức danh, chức vụ: {{ a.title || a.position_name || '' }}</div>
        <div>Đơn vị công tác: {{ a.department_name || '' }}</div>
      </div>

      <p class="ps-bold">I. KẾT QUẢ TỰ ĐÁNH GIÁ</p>
      <div class="ps-pre ps-justify" style="min-height: 44px; margin: 4px 0 8px">
        {{ a.self_report || '……………………………………………………………………………………………………………………' }}
      </div>
      <p>Tự xếp loại: <b>{{ rankText(a.self_rank) }}</b></p>
      <p>
        Kết quả đánh giá các quý: {{ quarterSummary }}.
        Điểm bình quân năm: <b>{{ fmtKpiScore(a.score) || '—' }}</b>.
      </p>
      <PrintSignatures :columns="selfSign" :space-height="68" />

      <template v-if="!a.is_director">
        <p class="ps-bold" style="margin-top: 12px">II. Ý KIẾN NHẬN XÉT, ĐÁNH GIÁ CỦA LÃNH ĐẠO TRỰC TIẾP</p>
        <div class="ps-pre ps-justify" style="min-height: 36px; margin: 4px 0 8px">
          {{ a.leader_comment || '……………………………………………………………………………………………………………………' }}
        </div>
        <p>Đề xuất mức xếp loại: <b>{{ rankText(a.leader_rank) }}</b></p>
        <PrintSignatures :columns="leaderSign" :space-height="68" />
      </template>

      <p class="ps-bold" style="margin-top: 12px">
        {{ a.is_director ? 'II' : 'III' }}. KẾT QUẢ ĐÁNH GIÁ, XẾP LOẠI CỦA CẤP CÓ THẨM QUYỀN
      </p>
      <p>Xếp loại chất lượng: <b>{{ rankText(a.final_rank) }}</b></p>
      <p v-if="a.approve_note" class="ps-pre">{{ a.approve_note }}</p>
      <PrintSignatures :columns="approverSign" :space-height="72" />
    </template>
  </PrintSheet>
</template>

<script setup>
import { computed } from 'vue';
import { PrintSheet, PrintSignatures } from '@/components/print';
import { KPI_PRINT_RANK, KPI_ROMAN, fmtKpiScore } from './kpiPrintConstants';

const props = defineProps({
  open: { type: Boolean, default: false },
  data: { type: Object, default: null }
});

defineEmits(['close']);

const a = computed(() => props.data?.annual || {});
const people = computed(() => props.data?.people || {});

const quarterSummary = computed(() =>
  [1, 2, 3, 4]
    .map((q) => {
      const it = (a.value.quarters || []).find((x) => x.quarter === q);
      const val = it && it.score !== null && it.score !== undefined ? fmtKpiScore(it.score) : '……';
      return `Quý ${KPI_ROMAN[q]}: ${val}`;
    })
    .join('; ')
);

function rankText(rk) {
  return KPI_PRINT_RANK[rk]?.label || '……………………';
}

const selfSign = computed(() => [
  null,
  {
    date: 'Bình Quới, ngày …… tháng …… năm ……',
    title: 'NGƯỜI TỰ ĐÁNH GIÁ',
    name: a.value.full_name || ''
  }
]);

const leaderSign = computed(() => [
  null,
  {
    date: 'Bình Quới, ngày …… tháng …… năm ……',
    title: 'LÃNH ĐẠO TRỰC TIẾP',
    name: people.value.leader || ''
  }
]);

const approverSign = computed(() => [
  null,
  {
    date: 'Bình Quới, ngày …… tháng …… năm ……',
    title: a.value.is_director ? 'CHỦ TỊCH UBND PHƯỜNG BÌNH QUỚI' : 'GIÁM ĐỐC',
    name: a.value.is_director ? '' : (props.data?.directorName || '')
  }
]);
</script>
