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
        <div v-if="data.cap" :class="[data.cap.exceeded ? 'error-banner' : 'info-banner', 'kpi-block']">
          Xếp loại xuất sắc: <b>{{ data.cap.htxs }}</b> / trần <b>{{ data.cap.cap }}</b> ({{ num(data.cap.percent) }}% trên {{ data.cap.base }}{{ data.cap.basis ? `; cơ sở tính: ${{ HTT: 'số hoàn thành tốt nhiệm vụ', HTT_UP: 'số hoàn thành tốt nhiệm vụ trở lên' }[data.cap.basis] || data.cap.basis}` : '' }}).
          {{ data.cap.exceeded ? 'Đã vượt tỷ lệ tối đa.' : `Còn ${Math.max(0, data.cap.cap - data.cap.htxs)} suất.` }}
        </div>
        <p v-if="!data.rows.length" class="faint">{{ data.generated ? 'Không có phiếu phù hợp.' : 'Chưa lập phiếu đánh giá năm.' }}</p>
        <DataTable v-else v-model:checked-keys="checked" :columns="cols" :rows="data.rows" :checkable="!!data.can.bulkApprove" :row-selectable="(r) => r.actions.approve && r.status === 'reviewed'" :scroll-x="1600" :page-size="50" @row-click="(r) => go({ tab: 'annual', id: r.id })">
          <template #cell-full_name="{ row }"><b>{{ row.full_name }}</b><div class="faint">{{ row.department_name }}</div></template>
          <template #cell-status="{ row }"><StatusChip :tone="ANNUAL_TONES[row.status]">{{ data.statuses[row.status] }}</StatusChip></template>
          <template #cell-stt="{ row }">{{ data.rows.indexOf(row) + 1 }}</template>
          <template v-for="n in 4" :key="n" #[`cell-q${n}`]="{ row }">{{ num(row.quarters?.find((x) => x.quarter === n)?.score) }}</template>
          <template #cell-score="{ row }">{{ num(row.score) }}</template>
          <template #cell-computed_rank="{ row }">{{ rankLabel(row.computed_rank) }}<div v-if="row.reasons?.length" class="faint">có điều chỉnh</div></template>
          <template #cell-self_rank="{ row }">{{ rankLabel(row.self_rank) }}</template>
          <template #cell-leader_rank="{ row }">{{ rankLabel(row.leader_rank) }}</template>
          <template #cell-final_rank="{ row }">{{ rankLabel(row.final_rank) }}</template>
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
import { useToastStore } from '@/stores/toast';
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
  { key: 'stt', label: 'STT', width: 60, sortable: false },
  { key: 'full_name', label: 'Họ và tên', minWidth: 190 },
  { key: 'status', label: 'Trạng thái', minWidth: 220 },
  ...['I', 'II', 'III', 'IV'].map((r, i) => ({ key: `q${i + 1}`, label: `Quý ${r}`, width: 75, align: 'right', sortable: false })),
  { key: 'score', label: 'Điểm năm', width: 100, align: 'right' },
  { key: 'computed_rank', label: 'Theo tính toán', width: 170 },
  { key: 'self_rank', label: 'Tự xếp loại', width: 160 },
  { key: 'leader_rank', label: 'Lãnh đạo đề xuất', width: 160 },
  { key: 'final_rank', label: 'Xếp loại năm', width: 160 }
];
const confirm = ref(null);
const printOpen = ref(false);
function apply() { checked.value = []; setQuery({ year: year.value }); load(); }
const toast = useToastStore();
async function bulk() {
  const res = await kpiApi.annualBulkApprove(year.value, checked.value);
  const skipped = Array.isArray(res?.skipped) ? res.skipped.length : Number(res?.skipped) || 0;
  if (skipped) toast.push(`${skipped} phiếu không phê duyệt được, đã bỏ qua.`, 'warning');
  checked.value = [];
}
function act(title, fn) {
  confirm.value.ask({ title, done: 'Đã thực hiện.', run: async () => { await fn(); await load({ silent: true }); } });
}
onMounted(load);
</script>
