<template>
  <div>
    <div class="kpi-bar">
      <select v-model.number="year" aria-label="Năm" @change="apply"><option v-for="y in years" :key="y" :value="y">{{ y }}</option></select>
      <DeptSelect v-model="dept" class="kpi-select" @update:model-value="apply" />
      <select v-model="status" aria-label="Trạng thái" @change="apply"><option value="">Tất cả trạng thái</option><option v-for="(l, k) in data?.statuses || {}" :key="k" :value="k">{{ l }}</option></select>
      <span class="kpi-spacer" />
      <template v-if="data">
        <BaseButton v-if="data.mine" variant="secondary" size="sm" @click="go({ tab: 'annual', id: data.mine.id })">Phiếu năm của tôi</BaseButton>
        <BaseButton variant="secondary" size="sm" @click="printOpen = true">In danh sách</BaseButton>
        <BaseButton v-if="data.can.export" variant="secondary" size="sm" :loading="busy" @click="run(() => kpiApi.exportAnnual({ year, dept_id: dept, status }))">Xuất Excel</BaseButton>
        <BaseButton v-if="data.can.recompute && data.generated" variant="secondary" size="sm" @click="act('Tính lại điểm năm cho các phiếu chưa duyệt?', () => kpiApi.annualRecompute(year))">Tính lại</BaseButton>
        <BaseButton v-if="data.can.generate" size="sm" @click="act(`Lập phiếu đánh giá năm ${year}?`, () => kpiApi.annualGenerate(year))">Lập phiếu năm</BaseButton>
        <BaseButton v-if="data.can.bulkApprove && checked.length" variant="ok" size="sm" @click="act(`Phê duyệt ${checked.length} phiếu theo mức đề xuất?`, bulk)">Phê duyệt {{ checked.length }} phiếu</BaseButton>
      </template>
    </div>
    <StateView :state="view.state" :message="view.message" @retry="load">
      <template v-if="data">
        <div class="kpi-tiles">
          <StatTile v-for="o in rankOptions" :key="o.value" :label="o.label" :value="data.counts[o.value]" />
          <StatTile label="Chưa có xếp loại" :value="data.counts.none" />
        </div>
        <div v-if="data.cap?.exceeded" class="error-banner kpi-block">Số xếp loại xuất sắc ({{ data.cap.htxs }}) vượt tỷ lệ {{ num(data.cap.percent) }}% (tối đa {{ data.cap.cap }} trên {{ data.cap.base }}).</div>
        <p v-if="!data.rows.length" class="faint">{{ data.generated ? 'Không có phiếu phù hợp.' : 'Chưa lập phiếu đánh giá năm.' }}</p>
        <DataTable v-else v-model:checked-keys="checked" :columns="cols" :rows="data.rows" :checkable="!!data.can.bulkApprove" :row-selectable="(r) => r.actions.approve && r.status === 'reviewed'" :scroll-x="900" @row-click="(r) => go({ tab: 'annual', id: r.id })">
          <template #cell-full_name="{ row }"><b>{{ row.full_name }}</b><div class="faint">{{ row.department_name }}</div></template>
          <template #cell-status="{ row }"><StatusChip :tone="ANNUAL_TONES[row.status]">{{ data.statuses[row.status] }}</StatusChip></template>
          <template #cell-score="{ row }">{{ num(row.score) }}</template>
          <template #cell-proposed_rank="{ row }">{{ rankLabel(row.proposed_rank) }}</template>
        </DataTable>
      </template>
    </StateView>
    <KpiConfirm ref="confirm" />
    <KpiAnnualListPrint :open="printOpen" :year="year" :rows="data?.rows || []" @close="printOpen = false" />
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import DataTable from '@/components/ui/DataTable.vue';
import StatTile from '@/components/ui/StatTile.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import StateView from '@/components/shared/StateView.vue';
import DeptSelect from '@/components/shared/DeptSelect.vue';
import KpiConfirm from './KpiConfirm.vue';
import KpiAnnualListPrint from './KpiAnnualListPrint.vue';
import { kpiApi } from '@/api/kpi';
import { useUrlQuery } from '@/composables/useUrlQuery';
import { ANNUAL_TONES, num, rankLabel, rankOptions, thisYear, useKpiNav, useLoad, useRun } from './kpiShared';

const go = useKpiNav();
const { busy, run } = useRun();
const { getParam, setQuery } = useUrlQuery();
const year = ref(Number(getParam('year')) || thisYear());
const dept = ref(null);
const status = ref('');
const checked = ref([]);
const years = Array.from({ length: thisYear() - 2025 + 1 }, (_, i) => 2025 + i);
const { data, view, load } = useLoad(() => kpiApi.annual({ year: year.value, dept_id: dept.value, status: status.value }));
const cols = [
  { key: 'full_name', label: 'Họ và tên', minWidth: 190 },
  { key: 'status', label: 'Trạng thái', minWidth: 220 },
  { key: 'score', label: 'Điểm năm', width: 100, align: 'right' },
  { key: 'proposed_rank', label: 'Xếp loại đề xuất', width: 190 }
];
const confirm = ref(null);
const printOpen = ref(false);
function apply() { checked.value = []; setQuery({ year: year.value }); load(); }
async function bulk() { await kpiApi.annualBulkApprove(year.value, checked.value); checked.value = []; }
function act(title, fn) {
  confirm.value.ask({ title, done: 'Đã thực hiện.', run: async () => { await fn(); await load({ silent: true }); } });
}
onMounted(load);
</script>
