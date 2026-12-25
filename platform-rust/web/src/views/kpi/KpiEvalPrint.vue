<template>
  <PrintSheet
    :open="open"
    :title="`In Mẫu ${form.mau || ''} — ${user.full_name || ''}`"
    :file-title="`kpi-mau-${form.mau || '1A'}-${ev.id || ''}`"
    :subtitle="`Báo cáo đánh giá kết quả công tác cá nhân (${period.name || ''}) · Khổ A4 dọc`"
    :form-code="`Mẫu ${form.mau || '1A'}`"
    doc-title="BÁO CÁO ĐÁNH GIÁ KẾT QUẢ CÔNG TÁC CỦA CÁ NHÂN"
    :doc-subtitle="formSubtitle"
    @close="$emit('close')"
  >
    <template v-if="data">
      <div style="margin-bottom: 8px; line-height: 1.5">
        <div>Họ và tên: <b>{{ user.full_name }}</b></div>
        <div v-if="!isB">Chức vụ: {{ ev.title || ev.position_name || user.position_name || '' }}</div>
        <div>Phòng công tác: {{ ev.department_name || user.department_name || '' }}</div>
        <div>Kỳ đánh giá: {{ period.name }}</div>
      </div>

      <table class="ps-table ps-compact">
        <thead>
          <tr>
            <th style="width: 6%">STT</th>
            <th>TIÊU CHÍ ĐÁNH GIÁ</th>
            <th style="width: 10%">THANG ĐIỂM TỐI ĐA</th>
            <th style="width: 10%">ĐIỂM TỰ CHẤM</th>
            <th style="width: 13%">ĐIỂM THỰC TẾ ĐẠT ĐƯỢC (do cấp có thẩm quyền đánh giá)</th>
            <th style="width: 14%">GHI CHÚ</th>
          </tr>
        </thead>
        <tbody>
          <template v-for="g in groupBlocks" :key="g.key">
            <tr>
              <td class="ps-bold ps-center">{{ g.key }}</td>
              <td class="ps-bold">
                {{ g.label.toUpperCase() }}
                <div v-if="g.key === 'III' && isB && form.position" style="font-weight: 400; font-style: italic">
                  {{ form.position }}
                </div>
              </td>
              <td class="ps-center ps-bold">{{ form.groupMax?.[g.key] }}</td>
              <td class="ps-center ps-bold">{{ selfCol ? fmtKpiScore(selfCol.groups?.[g.key]) : '' }}</td>
              <td class="ps-center ps-bold">{{ finalCol ? fmtKpiScore(finalCol.groups?.[g.key]) : '' }}</td>
              <td />
            </tr>

            <template v-for="c in g.criteria" :key="c.key">
              <template v-if="c.type === 'level'">
                <tr>
                  <td class="ps-center">{{ c.no }}</td>
                  <td>{{ c.label }} <i>(chỉ điền vào 01 dòng duy nhất)</i></td>
                  <td class="ps-center">{{ c.max }}</td>
                  <td />
                  <td />
                  <td>{{ (ev.self_notes || {})[c.key] || '' }}</td>
                </tr>
                <tr v-for="(lvl, li) in c.levels || []" :key="`${c.key}-${li}`">
                  <td />
                  <td style="padding-left: 16px">- {{ lvl.label }}</td>
                  <td class="ps-center">{{ lvl.value }}</td>
                  <td class="ps-center">{{ levelScore(selfCol, c.key, lvl.value) }}</td>
                  <td class="ps-center">{{ levelScore(finalCol, c.key, lvl.value) }}</td>
                  <td />
                </tr>
              </template>
              <tr v-else>
                <td class="ps-center">{{ c.no }}</td>
                <td>{{ c.label }}</td>
                <td class="ps-center">{{ c.max }}</td>
                <td class="ps-center">{{ effectiveScore(selfCol, c.key) }}</td>
                <td class="ps-center">{{ effectiveScore(finalCol, c.key) }}</td>
                <td>{{ (ev.self_notes || {})[c.key] || '' }}</td>
              </tr>
            </template>
          </template>

          <tr class="ps-bold">
            <td />
            <td>Tổng số điểm đạt được (I + II + III)</td>
            <td class="ps-center">{{ form.total }}</td>
            <td class="ps-center">{{ selfCol ? fmtKpiScore(selfCol.total) : '' }}</td>
            <td class="ps-center">{{ finalCol ? fmtKpiScore(finalCol.total) : '' }}</td>
            <td />
          </tr>
          <tr>
            <td />
            <td>Số điểm bị trừ bổ sung (nếu có)</td>
            <td />
            <td class="ps-center">{{ selfCol && selfCol.extra ? fmtKpiScore(selfCol.extra) : '' }}</td>
            <td class="ps-center">{{ finalCol && finalCol.extra ? fmtKpiScore(finalCol.extra) : '' }}</td>
            <td />
          </tr>
          <tr class="ps-bold">
            <td />
            <td>TỔNG SỐ ĐIỂM CHÍNH THỨC (*)</td>
            <td />
            <td class="ps-center">{{ selfCol ? fmtKpiScore(selfCol.official) : '' }}</td>
            <td class="ps-center">{{ finalCol ? fmtKpiScore(finalCol.official) : '' }}</td>
            <td />
          </tr>
        </tbody>
      </table>

      <div class="ps-note" style="margin-bottom: 10px">
        (*) Tổng số điểm chính thức = Tổng số điểm đạt được − Số điểm bị trừ bổ sung.
        <span v-if="form.warning"> Ghi chú: nhóm Năng lực và kỹ năng theo Mẫu 1B gồm 7 + 6 + 6 = 19 điểm.</span>
      </div>

      <div class="ps-center ps-bold" style="margin: 8px 0 6px; font-size: 12.5pt">KẾT QUẢ PHÂN LOẠI</div>
      <table class="ps-table ps-compact">
        <thead>
          <tr>
            <th rowspan="2">Phân loại mức độ hoàn thành nhiệm vụ</th>
            <th rowspan="2">Khung điểm</th>
            <th colspan="2">Tổng số điểm chính thức (*)</th>
            <th colspan="2">Kết quả phân loại (đánh dấu X)</th>
          </tr>
          <tr>
            <th>Cá nhân tự chấm</th>
            <th>Người có thẩm quyền chấm</th>
            <th>Cá nhân tự xếp loại</th>
            <th>Người có thẩm quyền xếp loại</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(rk, i) in KPI_RANK_KEYS" :key="rk">
            <td>{{ KPI_PRINT_RANK[rk].label }}</td>
            <td>{{ KPI_PRINT_RANK[rk].range }}</td>
            <td v-if="i === 0" rowspan="4" class="ps-center" style="vertical-align: middle">
              {{ selfCol ? fmtKpiScore(selfCol.official) : '' }}
            </td>
            <td v-if="i === 0" rowspan="4" class="ps-center" style="vertical-align: middle">
              {{ finalCol ? fmtKpiScore(finalCol.official) : '' }}
            </td>
            <td class="ps-center">{{ selfRank === rk ? 'X' : '' }}</td>
            <td class="ps-center">{{ finalRank === rk ? 'X' : '' }}</td>
          </tr>
        </tbody>
      </table>

      <div v-if="finalCol?.classification?.reasons?.length" class="ps-note">
        Căn cứ điều chỉnh xếp loại: {{ finalCol.classification.reasons.join('; ') }}.
      </div>

      <PrintSignatures :columns="signatures" :space-height="72" />

      <template v-if="ev.self_report">
        <div class="ps-page-break" />
        <div class="ps-center ps-bold" style="margin: 6px 0 10px; font-size: 13pt">
          BÁO CÁO TỰ ĐÁNH GIÁ KẾT QUẢ CÔNG TÁC — {{ String(period.name || '').toUpperCase() }}
        </div>
        <div class="ps-pre ps-justify">{{ ev.self_report }}</div>
      </template>
    </template>
  </PrintSheet>
</template>

<script setup>
import { computed } from 'vue';
import { PrintSheet, PrintSignatures } from '@/components/print';
import {
  KPI_PRINT_GROUPS,
  KPI_PRINT_RANK,
  KPI_RANK_KEYS,
  fmtKpiDateBlank,
  fmtKpiScore
} from './kpiPrintConstants';

const props = defineProps({
  open: { type: Boolean, default: false },
  data: { type: Object, default: null }
});

defineEmits(['close']);

const ev = computed(() => props.data?.evaluation || {});
const form = computed(() => props.data?.form || {});
const period = computed(() => props.data?.period || {});
const user = computed(() => props.data?.user || {});
const selfCol = computed(() => props.data?.calc?.columns?.self || null);
const finalCol = computed(() => props.data?.calc?.columns?.final || null);
const isB = computed(() => form.value.mau === '1B');

const formSubtitle = computed(() => {
  if (isB.value) return '(Dành cho người lao động thực hiện công tác hỗ trợ, phục vụ)';
  if (form.value.code === '1A_LD') return '(Dành cho viên chức, người lao động giữ chức vụ lãnh đạo, quản lý)';
  return '(Dành cho viên chức, người lao động theo vị trí việc làm chuyên môn, nghiệp vụ)';
});

const groupBlocks = computed(() =>
  ['I', 'II', 'III'].map((key) => ({
    key,
    label: KPI_PRINT_GROUPS[key],
    criteria: (form.value.criteria || []).filter((c) => c.group === key)
  }))
);

const selfRank = computed(() => selfCol.value?.classification?.rank || null);
const finalRank = computed(() => finalCol.value?.classification?.rank || ev.value.final_rank || null);

function effectiveScore(col, key) {
  const val = col?.items?.[key]?.effective;
  return val !== null && val !== undefined ? fmtKpiScore(val) : '';
}

function levelScore(col, key, lvlValue) {
  const entered = col?.items?.[key]?.entered;
  return entered === lvlValue ? effectiveScore(col, key) : '';
}

const signatures = computed(() => [
  {
    date: fmtKpiDateBlank(ev.value.approved_at),
    title: 'Ý KIẾN NHẬN XÉT CỦA NGƯỜI CÓ THẨM QUYỀN ĐÁNH GIÁ',
    comment: ev.value.director_comment || '',
    subTitle: ev.value.is_director ? 'CHỦ TỊCH UBND PHƯỜNG BÌNH QUỚI' : 'GIÁM ĐỐC',
    name: ev.value.is_director ? '' : (props.data?.directorName || '')
  },
  {
    date: fmtKpiDateBlank(ev.value.submitted_at),
    title: 'NGƯỜI TỰ ĐÁNH GIÁ',
    note: '(Ký tên và ghi rõ họ tên)',
    name: user.value.full_name || ''
  }
]);
</script>
