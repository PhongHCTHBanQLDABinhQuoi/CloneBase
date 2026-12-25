<template>
  <PrintSheet
    :open="open"
    :landscape="true"
    :title="`In Phụ lục I — ${data?.name || ''}`"
    :file-title="`kpi-phu-luc-I-Q${data?.quarter || ''}-${data?.year || ''}`"
    :subtitle="`Tổng hợp kết quả đánh giá, xếp loại ${data?.name || ''} · Khổ A4 ngang`"
    form-code="Phụ lục I"
    :doc-title="`DANH SÁCH TỔNG HỢP KẾT QUẢ ĐÁNH GIÁ, XẾP LOẠI CHẤT LƯỢNG VIÊN CHỨC, NGƯỜI LAO ĐỘNG ${String(data?.name || '').toUpperCase()}`"
    @close="$emit('close')"
  >
    <template v-if="data">
      <table class="ps-table ps-compact">
        <thead>
          <tr>
            <th style="width: 4%">STT</th>
            <th style="width: 16%">Họ và tên</th>
            <th style="width: 13%">Chức vụ, chức danh</th>
            <th v-for="m in data.months || []" :key="m" style="width: 7%">Tháng {{ m }}</th>
            <th style="width: 7%">Bình quân</th>
            <th style="width: 9%">Theo điểm</th>
            <th>Căn cứ điều chỉnh, ghi chú</th>
            <th style="width: 10%">Xếp loại quý</th>
            <th style="width: 6%">TNTT</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="g in groups" :key="String(g.id)">
            <tr>
              <td :colspan="8 + (data.months?.length || 0)" class="ps-bold" style="background: #f1f5f9">
                {{ g.name }} ({{ g.rows.length }})
              </td>
            </tr>
            <tr v-for="r in g.rows" :key="r.user_id">
              <td class="ps-center">{{ r._stt }}</td>
              <td>{{ r.full_name }}</td>
              <td>{{ r.title || r.position_name || '' }}</td>
              <td v-for="m in data.months || []" :key="m" class="ps-center">
                {{ monthCell(r, m) }}
              </td>
              <td class="ps-center ps-bold">{{ fmtKpiScore(r.average) }}</td>
              <td class="ps-center">{{ shortRank(r.baseRank) }}</td>
              <td>
                <div v-for="(txt, i) in [...(r.reasons || []), ...(r.notes || [])]" :key="i">• {{ txt }}</div>
                <div v-if="r.user_id === data.directorId">• Thẩm quyền đánh giá: Chủ tịch UBND phường</div>
              </td>
              <td class="ps-center ps-bold">{{ shortRank(r.rank) }}</td>
              <td class="ps-center">{{ r.rank ? `${r.tntt}%` : '' }}</td>
            </tr>
          </template>
          <tr v-if="!(data.rows || []).length">
            <td :colspan="8 + (data.months?.length || 0)" class="ps-center">Chưa có kết quả đánh giá trong quý</td>
          </tr>
        </tbody>
      </table>

      <p class="ps-note">
        Điểm tháng lấy từ phiếu đã được Giám đốc phê duyệt (↓: tháng bị hạ 01 bậc). Kết quả quý là căn cứ chi thu nhập tăng thêm,
        xét thi đua, khen thưởng và đánh giá năm.
      </p>

      <PrintSignatures :columns="signatures" :space-height="72" />
    </template>
  </PrintSheet>
</template>

<script setup>
import { computed } from 'vue';
import { PrintSheet, PrintSignatures } from '@/components/print';
import { KPI_PRINT_RANK, fmtKpiDateBlank, fmtKpiScore } from './kpiPrintConstants';

const props = defineProps({
  open: { type: Boolean, default: false },
  data: { type: Object, default: null }
});

defineEmits(['close']);

const groups = computed(() => {
  const rows = props.data?.rows || [];
  const map = [];
  for (const r of rows) {
    let g = map.find((x) => x.id === r.department_id);
    if (!g) {
      g = { id: r.department_id, name: r.department_name || 'Chưa phân phòng', rows: [] };
      map.push(g);
    }
    g.rows.push(r);
  }
  let stt = 0;
  for (const g of map) {
    for (const r of g.rows) {
      r._stt = ++stt;
    }
  }
  return map;
});

function monthCell(row, m) {
  const it = (row.months || []).find((x) => x.month === m);
  if (!it || it.score === null || it.score === undefined) return '';
  return `${fmtKpiScore(it.score)}${it.demoted ? ' ↓' : ''}`;
}

function shortRank(rk) {
  return KPI_PRINT_RANK[rk]?.short || '';
}

const signatures = computed(() => [
  {
    title: 'NGƯỜI LẬP BẢNG',
    note: '(Ký, ghi rõ họ tên)'
  },
  {
    date: fmtKpiDateBlank(props.data?.quarterPeriod?.approved_at),
    title: 'GIÁM ĐỐC',
    note: '(Ký tên, đóng dấu)'
  }
]);
</script>
